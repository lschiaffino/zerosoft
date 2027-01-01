import { expect as baseExpect, test, type APIRequestContext, type Page } from '@playwright/test';
import { switchLook } from './helpers/look';

/**
 * CRM: reportes propios sobre tickets (como los reportes de help desk de HubSpot). En el constructor,
 * la fuente Tickets trae sus propiedades (pipeline, etapa, prioridad, fuente, abierto y las horas hasta
 * la primera respuesta y hasta el cierre); un reporte guardado agrupa por prioridad, el clic en una
 * barra lista los tickets de esa barra y cada uno abre su ficha. Cada test filtra por una marca propia
 * en el nombre de sus tickets, así no depende de lo que dejaron otros specs. Cinco aspectos, claro y
 * oscuro, a 390 y 1280, sin scroll lateral.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const expect = baseExpect.configure({ timeout: 20_000 });

test.describe.configure({ timeout: 300_000 });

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

async function ticket(request: APIRequestContext, name: string, priority: string) {
  const res = await request.post('/api/crm/tickets', { data: { name, priority } });
  expect(res.status(), await res.text()).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

/** Tres tickets con la marca: dos urgentes y uno bajo; y un reporte de barras por prioridad filtrado por la marca. */
async function seed(request: APIRequestContext, tag: string) {
  const ids = {
    a: await ticket(request, `Outage ${tag}`, 'urgent'),
    b: await ticket(request, `Login ${tag}`, 'urgent'),
    c: await ticket(request, `Question ${tag}`, 'low'),
  };
  const rep = await request.post('/api/crm/custom-reports', {
    data: {
      name: `Tickets by priority ${tag}`,
      config: {
        source: 'tickets',
        dimensions: [{ field: 'ticket.priority' }],
        metric: { agg: 'count' },
        viz: 'bar',
        filters: [{ f: 'ticket.name', o: 'contains', v: tag }],
      },
    },
  });
  expect(rep.ok(), await rep.text()).toBe(true);
  return { ids, report: ((await rep.json()) as { id: string }).id };
}

test('constructor: la fuente Tickets lista los tickets con sus propiedades y se guarda', async ({ page, request }) => {
  const errors = watchErrors(page);
  const tag = uid();
  const { ids } = await seed(request, tag);

  await page.goto('/en/app/crm/reports/custom/new', { waitUntil: 'networkidle' });
  const ran = page.waitForResponse((r) => r.url().includes('/api/crm/custom-reports/run') && r.request().postData()?.includes('"tickets"') === true);
  await page.getByTestId('rb-source').selectOption('tickets');
  expect((await ran).ok()).toBe(true);
  const table = page.locator('.rb-result').getByTestId('rb-table');
  await expect(table).toBeVisible();
  // Los tickets recién creados están (la tabla va de los más nuevos a los más viejos) y abren su ficha.
  await expect(table.locator(`a[href$="/tickets/${ids.a}"]`)).toBeVisible();

  // Guardar con Enter en el nombre: pasa a la URL del reporte y, al recargar, la fuente sigue en Tickets.
  await page.getByRole('textbox', { name: 'Name' }).fill(`Ticket list ${tag}`);
  await page.getByRole('textbox', { name: 'Name' }).press('Enter');
  await page.waitForURL(/\/reports\/custom\/[0-9a-f-]{36}$/);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('rb-source')).toHaveValue('tickets');
  await expect(page.locator('.rb-result').getByTestId('rb-table').locator(`a[href$="/tickets/${ids.a}"]`)).toBeVisible();

  expect(errors, errors.join('\n')).toEqual([]);
});

test('reporte guardado: barras por prioridad, el detalle de una barra y la ficha del ticket', async ({ page, request }) => {
  const errors = watchErrors(page);
  const tag = uid();
  const { ids, report } = await seed(request, tag);

  await page.goto(`/en/app/crm/reports/custom/${report}`, { waitUntil: 'networkidle' });
  const bars = page.locator('.rb-result').getByTestId('rb-bars');
  await expect(bars).toBeVisible();
  // Dos barras (urgente y baja); la más alta primero.
  const rows = bars.locator('[data-testid="rb-drill"]');
  await expect(rows).toHaveCount(2);

  const drilled = page.waitForResponse((r) => r.url().includes('/api/crm/custom-reports/drill'));
  await rows.first().click();
  expect((await drilled).ok()).toBe(true);
  const drill = page.getByTestId('cdb-drill');
  await expect(drill.getByTestId('cdb-record')).toHaveCount(2);
  await expect(drill.locator(`a[href$="/tickets/${ids.a}"]`)).toBeVisible();
  await expect(drill.locator(`a[href$="/tickets/${ids.b}"]`)).toBeVisible();
  await expect(drill.locator(`a[href$="/tickets/${ids.c}"]`)).toHaveCount(0);
  // Esc cierra el detalle.
  await page.keyboard.press('Escape');
  await expect(drill).toBeHidden();

  // Desde el detalle, el ticket abre su ficha.
  await rows.first().click();
  await drill.locator(`a[href$="/tickets/${ids.a}"]`).click();
  await page.waitForURL(new RegExp(`/tickets/${ids.a}`));

  expect(errors, errors.join('\n')).toEqual([]);
});

test('reporte de tickets en los cinco aspectos, claro y oscuro, a 390 y 1280, sin scroll lateral', async ({ page, request }) => {
  const tag = uid();
  const { report } = await seed(request, tag);
  try {
    for (const look of LOOKS) {
      await switchLook(page, look);
      for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
        await page.setViewportSize(size);
        await page.goto(`/en/app/crm/reports/custom/${report}`, { waitUntil: 'networkidle' });
        const bars = page.locator('.rb-result').getByTestId('rb-bars');
        await expect(bars).toBeVisible();
        for (const scheme of ['light', 'dark'] as const) {
          await page.emulateMedia({ colorScheme: scheme });
          const where = `${look} ${scheme} ${size.width}`;
          expect(await sideScroll(page), `${where}: scroll lateral`).toBeLessThanOrEqual(1);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/crm-ticket-reports-${look}-${scheme}-${size.width}.png`, fullPage: true });
        }
        // El detalle abierto, en claro, también entra sin scroll lateral.
        await page.emulateMedia({ colorScheme: 'light' });
        await bars.locator('[data-testid="rb-drill"]').first().click();
        const drill = page.getByTestId('cdb-drill');
        await expect(drill.getByTestId('cdb-record').first()).toBeVisible();
        expect(await sideScroll(page), `${look} drill ${size.width}: scroll lateral`).toBeLessThanOrEqual(1);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/crm-ticket-reports-drill-${look}-${size.width}.png` });
        await page.keyboard.press('Escape');
        await expect(drill).toBeHidden();
      }
    }
  } finally {
    await switchLook(page, 'current');
  }
});
