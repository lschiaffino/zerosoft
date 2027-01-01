import { expect, test, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { e2eDb } from './helpers/db';

/**
 * CRM: SLAs de tickets (como los del help desk de HubSpot). En Ajustes › Ventas
 * el admin pone, por prioridad, el plazo de la primera respuesta y del cierre
 * (Enter guarda; un plazo inválido avisa). Cada ticket muestra sus metas con la
 * fecha límite y una marca si vencieron o están por vencer; la tabla tiene la
 * columna SLA y el filtro "SLA vencido / por vencer". Cinco aspectos, claro y
 * oscuro, a 390 y 1280, sin scroll lateral. Workspace propio: la política es
 * del workspace y no debe tocar a los demás specs de tickets.
 */
ownWorkspace('crm-ticket-sla');

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const NAV = { timeout: 30_000 };

test.describe.configure({ mode: 'serial', timeout: 300_000 });

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('response', (r) => {
    if (r.url().includes('/api/') && r.status() >= 400) errors.push(`${r.status()} ${r.request().method()} ${r.url()}`);
  });
  return errors;
}

async function sideScroll(page: Page): Promise<number> {
  return page.evaluate(() => document.scrollingElement!.scrollWidth - window.innerWidth);
}

/** Corre la fecha de alta del ticket `minutes` minutos para atrás (la interfaz no deja armar un ticket viejo). */
async function backdate(id: string, minutes: number) {
  const db = e2eDb();
  try {
    await db.execute({ sql: `UPDATE crm_tickets SET created_at = datetime('now', ?) WHERE id = ?`, args: [`-${minutes} minutes`, id] });
  } finally {
    db.close();
  }
}

const ids: Record<'late' | 'soon' | 'answered', string> = { late: '', soon: '', answered: '' };

test('el admin pone los SLAs por prioridad y cada ticket muestra sus metas', async ({ page }) => {
  const errors = watchErrors(page);
  const tag = uid();

  // Ajustes › Ventas › SLAs de tickets.
  await page.goto('/en/app/crm/settings?tab=sales#ticket-slas', { waitUntil: 'networkidle' });
  const form = page.getByTestId('ticket-sla-settings');
  await expect(form).toBeVisible(NAV);
  // Un plazo inválido no se guarda y avisa.
  await form.getByTestId('ticket-sla-urgent-response').fill('-3');
  await form.getByTestId('ticket-sla-save').click();
  await expect(form.getByTestId('ticket-sla-status')).toHaveClass(/ui-error/);
  // Urgente: 1 hora para responder, 1 día para cerrar. Alta: 4 horas para responder. Enter guarda.
  await form.getByTestId('ticket-sla-urgent-response').fill('1');
  await form.getByTestId('ticket-sla-urgent-response-unit').selectOption('hours');
  await form.getByTestId('ticket-sla-urgent-close').fill('1');
  await form.getByTestId('ticket-sla-urgent-close-unit').selectOption('days');
  await form.getByTestId('ticket-sla-high-response').fill('4');
  await form.getByTestId('ticket-sla-high-response-unit').selectOption('hours');
  await form.getByTestId('ticket-sla-high-response').press('Enter');
  await expect(form.getByTestId('ticket-sla-status')).not.toHaveClass(/ui-error/);
  await expect(form.getByTestId('ticket-sla-status')).not.toBeEmpty();
  // Vuelve igual después de recargar (2 días se muestra como 2 días, no 2880 minutos).
  await page.reload({ waitUntil: 'networkidle' });
  await expect(form.getByTestId('ticket-sla-urgent-response')).toHaveValue('1');
  await expect(form.getByTestId('ticket-sla-urgent-response-unit')).toHaveValue('hours');
  await expect(form.getByTestId('ticket-sla-urgent-close-unit')).toHaveValue('days');
  await expect(form.getByTestId('ticket-sla-high-response')).toHaveValue('4');
  await expect(form.getByTestId('ticket-sla-low-response')).toHaveValue('');

  // Tres tickets: urgente sin respuesta hace 2 h (vencido), alto creado hace 3 h 30 sin respuesta (le queda
  // media hora de 4: por vencer) y urgente de hace 30 min con una llamada saliente ahora (respondido dentro
  // de la hora: cumplida).
  const make = async (name: string, priority: string) => {
    const res = await page.request.post('/api/crm/tickets', { data: { name, priority } });
    expect(res.status(), await res.text()).toBe(201);
    return ((await res.json()) as { id: string }).id;
  };
  ids.late = await make(`Late ${tag}`, 'urgent');
  ids.soon = await make(`Soon ${tag}`, 'high');
  ids.answered = await make(`Answered ${tag}`, 'urgent');
  await backdate(ids.late, 120);
  await backdate(ids.soon, 210);
  await backdate(ids.answered, 30);
  const call = await page.request.post('/api/crm/activities', { data: { type: 'call', direction: 'outbound', subject: `Called back ${tag}`, ticketId: ids.answered } });
  expect(call.ok(), await call.text()).toBe(true);

  await page.goto(`/en/app/crm/tickets/${ids.late}?tab=overview`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('ticket-sla-response')).toHaveAttribute('data-sla', 'overdue');
  await expect(page.getByTestId('ticket-sla-close')).toHaveAttribute('data-sla', 'on_track');
  await expect(page.getByTestId('ticket-sla-flag')).toHaveAttribute('data-sla', 'overdue');

  await page.goto(`/en/app/crm/tickets/${ids.soon}?tab=overview`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('ticket-sla-response')).toHaveAttribute('data-sla', 'due_soon');
  // Alta no tiene meta de cierre.
  await expect(page.getByTestId('ticket-sla-close')).toHaveCount(0);
  await expect(page.getByTestId('ticket-sla-flag')).toHaveAttribute('data-sla', 'due_soon');

  await page.goto(`/en/app/crm/tickets/${ids.answered}?tab=overview`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('ticket-sla-response')).toHaveAttribute('data-sla', 'met');
  await expect(page.getByTestId('ticket-sla-flag')).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('la tabla filtra por SLA vencido o por vencer y muestra la columna SLA', async ({ page }) => {
  test.skip(!ids.late, 'depende del test anterior');
  const errors = watchErrors(page);
  const row = (id: string) => page.getByTestId('ticket-row').filter({ has: page.locator(`a[href*="/tickets/${id}"]`) });

  await page.goto('/en/app/crm/tickets?cols=name,priority,sla,owner', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('ticket-row')).toHaveCount(3, NAV);
  await expect(row(ids.late).getByTestId('ticket-row-sla')).toHaveAttribute('data-sla', 'overdue');
  await expect(row(ids.soon).getByTestId('ticket-row-sla')).toHaveAttribute('data-sla', 'due_soon');
  // Con la respuesta hecha, la columna muestra la meta abierta que sigue: el cierre, en curso.
  await expect(row(ids.answered).getByTestId('ticket-row-sla')).toHaveAttribute('data-sla', 'on_track');

  const filter = page.getByTestId('tickets-filter-sla');
  await filter.selectOption('overdue');
  await expect(page).toHaveURL(/sla=overdue/);
  await expect(page.getByTestId('ticket-row')).toHaveCount(1);
  await expect(row(ids.late)).toHaveCount(1);
  await filter.selectOption('due_soon');
  await expect(page).toHaveURL(/sla=due_soon/);
  await expect(page.getByTestId('ticket-row')).toHaveCount(1);
  await expect(row(ids.soon)).toHaveCount(1);
  await filter.selectOption('');
  await expect(page.getByTestId('ticket-row')).toHaveCount(3);

  expect(errors).toEqual([]);
});

test('en horario laboral el tiempo no corre en días cerrados ni feriados', async ({ page }) => {
  test.skip(!ids.late, 'depende del primer test');
  const errors = watchErrors(page);
  // Todos los días abiertos las 24 horas en UTC, y feriados desde hace 3 días hasta dentro de 3: el ticket
  // vencido (urgente, sin respuesta hace 2 h) no sumó tiempo laboral y vuelve a estar en curso. Así no
  // depende de la hora a la que corre.
  const dates = Array.from({ length: 7 }, (_, i) => new Date(Date.now() + (i - 3) * 86_400_000).toISOString().slice(0, 10));

  await page.goto('/en/app/crm/settings?tab=sales#ticket-slas', { waitUntil: 'networkidle' });
  const form = page.getByTestId('ticket-sla-settings');
  await expect(form).toBeVisible(NAV);
  await expect(form.getByTestId('ticket-sla-clock-always')).toBeChecked();
  await expect(form.getByTestId('ticket-sla-hours')).toHaveCount(0);
  await form.getByTestId('ticket-sla-clock-business').check();
  const hours = form.getByTestId('ticket-sla-hours');
  await expect(hours).toBeVisible();
  // Lunes a viernes vienen abiertos por defecto; el fin de semana, cerrado.
  await expect(hours.getByTestId('ticket-sla-day-1-open')).toBeChecked();
  await expect(hours.getByTestId('ticket-sla-day-0-open')).not.toBeChecked();
  await expect(hours.getByTestId('ticket-sla-day-0-start')).toBeDisabled();
  await hours.getByTestId('ticket-sla-timezone').selectOption('UTC');

  // Un día que cierra antes de abrir no se guarda.
  await hours.getByTestId('ticket-sla-day-1-start').fill('18:00');
  await hours.getByTestId('ticket-sla-day-1-end').fill('09:00');
  await form.getByTestId('ticket-sla-save').click();
  await expect(form.getByTestId('ticket-sla-status')).toHaveClass(/ui-error/);

  for (let d = 0; d < 7; d++) {
    const open = hours.getByTestId(`ticket-sla-day-${d}-open`);
    if (!(await open.isChecked())) await open.check();
    await hours.getByTestId(`ticket-sla-day-${d}-start`).fill('00:00');
    await hours.getByTestId(`ticket-sla-day-${d}-end`).fill('00:00');
  }
  // Feriados: Enter en la fecha los agrega (sin guardar el formulario); uno repetido no se suma.
  const input = hours.getByTestId('ticket-sla-holiday-input');
  for (const d of dates) {
    await input.fill(d);
    await input.press('Enter');
  }
  await input.fill(dates[0]);
  await hours.getByTestId('ticket-sla-holiday-add').click();
  await expect(hours.getByTestId('ticket-sla-holiday')).toHaveCount(7);
  await expect(form.getByTestId('ticket-sla-status')).toHaveClass(/ui-error/);
  // Quitar uno y volver a ponerlo.
  await hours.locator(`[data-testid="ticket-sla-holiday"][data-date="${dates[6]}"]`).getByTestId('ticket-sla-holiday-remove').click();
  await expect(hours.getByTestId('ticket-sla-holiday')).toHaveCount(6);
  await input.fill(dates[6]);
  await input.press('Enter');
  await expect(hours.getByTestId('ticket-sla-holiday')).toHaveCount(7);

  await form.getByTestId('ticket-sla-save').click();
  await expect(form.getByTestId('ticket-sla-status')).not.toHaveClass(/ui-error/);
  await expect(form.getByTestId('ticket-sla-status')).not.toBeEmpty();

  // Vuelve igual después de recargar.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(form.getByTestId('ticket-sla-clock-business')).toBeChecked();
  await expect(hours.getByTestId('ticket-sla-timezone')).toHaveValue('UTC');
  await expect(hours.getByTestId('ticket-sla-day-0-open')).toBeChecked();
  await expect(hours.getByTestId('ticket-sla-day-1-start')).toHaveValue('00:00');
  await expect(hours.getByTestId('ticket-sla-holiday')).toHaveCount(7);

  // El ticket vencido ya no lo está: su plazo empieza a correr después de los feriados.
  await page.goto(`/en/app/crm/tickets/${ids.late}?tab=overview`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('ticket-sla-response')).toHaveAttribute('data-sla', 'on_track');
  await expect(page.getByTestId('ticket-sla-flag')).toHaveCount(0);
  // Y el filtro de la tabla dice lo mismo.
  await page.goto('/en/app/crm/tickets?sla=overdue', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('tickets-filter-sla')).toHaveValue('overdue', NAV);
  await expect(page.getByTestId('ticket-row').filter({ has: page.locator(`a[href*="/tickets/${ids.late}"]`) })).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('SLAs en los cinco aspectos, claro y oscuro, a 390 y 1280, sin scroll lateral', async ({ page }) => {
  test.skip(!ids.late, 'depende del primer test');
  const pages = [
    { name: 'settings', url: '/en/app/crm/settings?tab=sales#ticket-slas', ready: 'ticket-sla-settings' },
    { name: 'ticket', url: `/en/app/crm/tickets/${ids.late}?tab=overview`, ready: 'ticket-sla-response' },
    { name: 'table', url: '/en/app/crm/tickets?cols=name,priority,sla,owner', ready: 'ticket-row-sla' },
  ];
  for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(size);
    for (const p of pages) {
      await page.goto(p.url, { waitUntil: 'networkidle' });
      const ready = page.getByTestId(p.ready).first();
      await expect(ready).toBeAttached(NAV);
      if (p.name === 'settings') await ready.scrollIntoViewIfNeeded();
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        for (const look of LOOKS) {
          const where = `${p.name} ${look} ${scheme} ${size.width}`;
          await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
          await expect(ready, where).toBeAttached();
          expect(await sideScroll(page), `${where}: scroll lateral`).toBeLessThanOrEqual(1);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/crm-ticket-sla-${p.name}-${look}-${scheme}-${size.width}.png` });
        }
      }
      await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
      await page.emulateMedia({ colorScheme: 'light' });
    }
  }
});
