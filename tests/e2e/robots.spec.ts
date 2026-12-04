import { expect, test, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * Editor de Robots: pestañas con teclado y en la URL, menú "⋯" de cada paso,
 * presets de horario con un solo Guardar y nombres de entradas derivados.
 */
async function createRobot(page: Page, template = 'priceCheck'): Promise<string> {
  await page.goto('/es/app/robots', { waitUntil: 'networkidle' });
  const res = await page.request.post('/api/robots', { data: { name: `E2E ${template}`, template } });
  expect(res.ok()).toBe(true);
  const { id } = (await res.json()) as { id: string };
  return id;
}

test('robots: la lista carga con su cabecera y las plantillas', async ({ page }) => {
  await page.goto('/es/app/robots', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1, name: 'Robots' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Crear robot' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Plantillas' })).toBeVisible();
});

test('robots: el primario es una placa de tinta, no gris como uno deshabilitado (claro y oscuro)', async ({ page }) => {
  const id = await createRobot(page);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(`/es/app/robots/${id}`, { waitUntil: 'networkidle' });
    const primary = page.locator('.ui-page-header .btn-primary:not(:disabled)').first();
    await expect(primary).toBeVisible();
    const { bg, ink } = await primary.evaluate((el) => {
      // --ink resuelto a rgb() con un elemento de prueba, para comparar con el fondo del botón.
      const probe = document.createElement('span');
      probe.style.color = 'var(--ink)';
      el.parentElement!.appendChild(probe);
      const ink = getComputedStyle(probe).color;
      probe.remove();
      return { bg: getComputedStyle(el).backgroundColor, ink };
    });
    // Antes tomaba el gris de Robots (#6b7280) y se confundía con "Guardar cambios" deshabilitado.
    expect(bg, scheme).toBe(ink);
  }
});

test('robots: pestañas con flechas y ?tab= en la URL', async ({ page }) => {
  const id = await createRobot(page);
  await page.goto(`/es/app/robots/${id}`, { waitUntil: 'networkidle' });
  const steps = page.getByRole('tab', { name: /Pasos/ });
  await expect(steps).toHaveAttribute('aria-selected', 'true');
  await steps.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: /Entradas/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: /Entradas/ })).toBeFocused();
  await expect(page).toHaveURL(/tab=inputs/);
  await page.keyboard.press('End');
  await expect(page.getByRole('tab', { name: 'Avanzado' })).toHaveAttribute('aria-selected', 'true');

  await page.goto(`/es/app/robots/${id}?tab=schedule`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('tab', { name: 'Horario' })).toHaveAttribute('aria-selected', 'true');
});

test('robots: reintentos detrás del menú ⋯ del paso, que cierra con Esc', async ({ page }) => {
  const id = await createRobot(page);
  await page.goto(`/es/app/robots/${id}`, { waitUntil: 'networkidle' });
  await expect(page.getByLabel('Reintentos')).toHaveCount(0);
  const menuButton = page.getByRole('button', { name: 'Opciones del paso 1' });
  await menuButton.click();
  await expect(page.getByRole('menu')).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Subir' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(menuButton).toBeFocused();

  await menuButton.click();
  await page.getByRole('menuitem', { name: 'Agregar reintentos' }).click();
  await expect(page.getByLabel('Reintentos')).toBeFocused();
  await page.getByLabel('Reintentos').fill('2');
  await expect(page.getByText('2 reintentos')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled();
});

test('robots: preset "Días hábiles" se guarda con un solo Guardar', async ({ page }) => {
  const id = await createRobot(page);
  await page.goto(`/es/app/robots/${id}?tab=schedule`, { waitUntil: 'networkidle' });
  const save = page.getByRole('button', { name: 'Guardar cambios' });
  await expect(save).toBeDisabled();
  await page.getByRole('radio', { name: /Días hábiles/ }).check();
  await page.getByLabel('Hora', { exact: true }).fill('07:30');
  await save.click();
  await expect(page.getByText('Guardado', { exact: true })).toBeVisible();
  await expect(save).toBeDisabled();

  const res = await page.request.get(`/api/robots/${id}`);
  const { robot } = (await res.json()) as { robot: { schedule: { mode: string; cron: string } } };
  expect(robot.schedule.mode).toBe('cron');
  expect(robot.schedule.cron).toBe('30 7 * * 1-5');

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByRole('radio', { name: /Días hábiles/ })).toBeChecked();
});

test('robots: el nombre de una entrada sale de la etiqueta', async ({ page }) => {
  const id = await createRobot(page);
  await page.goto(`/es/app/robots/${id}?tab=inputs`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Agregar entrada' }).click();
  const rows = page.locator('.robots-input-table tbody tr');
  const last = rows.last();
  await expect(last.getByLabel(/^Etiqueta/)).toBeFocused();
  await last.getByLabel(/^Etiqueta/).fill('Email del cliente');
  await expect(last.getByLabel(/^Nombre en los pasos/)).toHaveValue('email_del_cliente');
});

test('robots: el paso Marcar o desmarcar puede cambiar el estado con un clic, y se guarda', async ({ page }) => {
  await page.goto('/es/app/robots', { waitUntil: 'networkidle' });
  const res = await page.request.post('/api/robots', {
    data: { name: 'E2E toggle', steps: [{ type: 'goto', url: 'https://example.com' }, { type: 'check', selector: '#terms' }] },
  });
  expect(res.ok()).toBe(true);
  const { id } = (await res.json()) as { id: string };
  await page.goto(`/es/app/robots/${id}`, { waitUntil: 'networkidle' });
  const state = page.getByRole('combobox', { name: 'Estado final' });
  await expect(state).toHaveValue('checked');
  await expect(state.locator('option')).toHaveCount(3);
  await state.selectOption('toggle');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect
    .poll(async () => {
      const r = await page.request.get(`/api/robots/${id}`);
      const { robot } = (await r.json()) as { robot: { steps: Array<{ type: string; state?: string }> } };
      return robot.steps.find((s) => s.type === 'check')?.state;
    })
    .toBe('toggle');
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByRole('combobox', { name: 'Estado final' })).toHaveValue('toggle');
});

test('robots: una corrida que se cortó antes del primer paso lo dice en vez de mostrar una tabla vacía', async ({ page }) => {
  const id = await createRobot(page);
  const db = e2eDb();
  const now = new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO robot_runs (id, robot_id, user_id, status, trigger, error, logs, created_at, started_at, finished_at, duration_ms)
          VALUES (?, ?, 'demo', 'failed', 'manual', 'browser_error: launch failed', '[]', ?, ?, ?, 300)`,
    args: [crypto.randomUUID(), id, now, now, now],
  });
  db.close();

  await page.goto(`/es/app/robots/${id}?tab=runs`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('robots-run-no-steps')).toBeVisible();
  await expect(page.locator('.robots-log')).toHaveCount(0);
});
