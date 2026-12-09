import { expect, test, type APIResponse } from '@playwright/test';

/**
 * People › saldo futuro: desde Licencias y desde la ficha se abre el
 * calculador, se elige una fecha y muestra lo disponible ese día por política,
 * con lo devengado hasta entonces. Una fecha fuera de rango la rechaza la API.
 * Esc cierra; 1280 y 390, sin scroll lateral.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const isoIn = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

const days = (text: string | null) => Number((text ?? '').replace(/,/g, ''));

test('saldo futuro: elegir una fecha muestra lo que se va a tener ese día', async ({ page, request }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('response', (r) => {
    if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
  });
  await ok(request.post('/api/people/me'));
  const { employees } = await ok<{ employees: Array<{ id: string; userId: string | null }> }>(request.get('/api/people/employees'));
  const me = employees.find((e) => e.userId === 'demo')!.id;
  await ok(request.patch(`/api/people/employees/${me}`, { data: { startDate: '2024-01-01' } }));
  // Mensual de 12 por año, sin tope: en 70 días suma al menos 2.
  const name = `Forecast ${uid()}`;
  await ok(request.post('/api/people/policies', { data: { name, kind: 'vacation', accrual: 'monthly', daysPerYear: 12 } }));

  // La API rechaza hoy y más de dos años adelante.
  for (const bad of [isoIn(0), isoIn(800), 'soon']) {
    const r = await request.get(`/api/people/employees/${me}/balances?asOf=${bad}`);
    expect(r.status()).toBe(400);
    expect((await r.json()).error).toBe('invalid_forecast_date');
  }

  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/en/app/people/time-off?tab=mine', { waitUntil: 'networkidle' });
  const card = page.getByTestId('people-balances').locator(`[data-policy="${name}"]`);
  const now = days(await card.getByTestId('people-available').textContent());

  // Esc cierra el calculador.
  const open = page.getByTestId('people-forecast-open');
  await open.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('people-forecast-date')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await open.click();
  await dialog.getByTestId('people-forecast-date').fill(isoIn(70));
  await dialog.getByTestId('people-forecast-date').press('Enter');
  const future = dialog.getByTestId('people-forecast').locator(`[data-policy="${name}"]`).getByTestId('people-available');
  await expect(future).toBeVisible();
  expect(days(await future.textContent())).toBeGreaterThanOrEqual(now + 2);

  // Cambiar la fecha limpia el resultado anterior.
  await dialog.getByTestId('people-forecast-date').fill(isoIn(100));
  await expect(dialog.getByTestId('people-forecast')).toHaveCount(0);
  await dialog.getByTestId('people-forecast-submit').click();
  await expect(future).toBeVisible();

  // 390: el diálogo entra sin scroll lateral.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(future).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // También desde la ficha, en la pestaña de licencias.
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`/en/app/people/${me}?tab=timeoff`, { waitUntil: 'networkidle' });
  await page.getByTestId('people-forecast-open').click();
  await dialog.getByTestId('people-forecast-date').fill(isoIn(70));
  await dialog.getByTestId('people-forecast-submit').click();
  await expect(dialog.getByTestId('people-forecast').locator(`[data-policy="${name}"]`)).toBeVisible();

  expect(errors).toEqual([]);
});
