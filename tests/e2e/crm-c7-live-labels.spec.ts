import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * CRM C7: una pestaña abierta toma en vivo, sin recargar, una propiedad que se
 * renombró en otra sesión: la tabla de contactos (por su sondeo, sin el de
 * solo ajustes) y los filtros de reportes (por el sondeo de solo ajustes del
 * layout), también una opción renombrada. Un
 * workspace propio. A 1280 y a 390, sin scroll lateral. Datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

async function ownWorkspace(browser: Browser) {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `c7-live-${uid()}@crm-c7-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'C7 live', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return ctx;
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

test('un nombre nuevo llega en vivo a la tabla y a los reportes', async ({ browser }) => {
  test.setTimeout(180_000);
  const ctx = await ownWorkspace(browser);
  try {
    const page = await ctx.newPage();
    await ok(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Live', lastName: uid() } }));

    // Tabla de contactos a 1280: su sondeo trae la firma de los nombres (sin el sondeo de solo ajustes).
    const settingsPolls: string[] = [];
    page.on('request', (r) => {
      if (r.url().endsWith('/api/crm/live') && (r.postData() ?? '').includes('"settings"')) settingsPolls.push(r.url());
    });
    await page.goto('/en/app/crm/contacts?cols=name,lifecycle', { waitUntil: 'networkidle' });
    const head = page.locator('th[data-col="lifecycle"]');
    await expect(head).not.toContainText('Customer stage');
    await ok(ctx.request.post('/api/crm/property-labels', { data: { entity: 'contacts', property: 'lifecycleStage', label: 'Customer stage' } }));
    await expect(head).toContainText('Customer stage', { timeout: 20_000 });
    await noSideScroll(page);
    // Con la tabla en pantalla, el de solo ajustes espera (a lo sumo uno al montar, antes que la tabla).
    expect(settingsPolls.length).toBeLessThanOrEqual(1);

    // Reportes a 390 (sin tabla en vivo): el sondeo de solo ajustes del layout cambia el filtro de prioridad.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/en/app/crm/reports', { waitUntil: 'networkidle' });
    const filter = page.locator('label.report-filter > span', { hasText: /^Urgency$/ });
    await expect(filter).toHaveCount(0);
    await ok(ctx.request.post('/api/crm/property-labels', { data: { entity: 'deals', property: 'priority', label: 'Urgency' } }));
    await expect(filter.first()).toBeAttached({ timeout: 40_000 });
    await noSideScroll(page);

    // Una opción renombrada (llega por las opciones del layout, no por los textos) también.
    const hot = page.locator('select option', { hasText: /^Hot$/ });
    await expect(hot).toHaveCount(0);
    await ok(ctx.request.post('/api/crm/property-options', { data: { action: 'update', property: 'priority', value: 'high', label: 'Hot' } }));
    await expect(hot.first()).toBeAttached({ timeout: 40_000 });
  } finally {
    await ctx.close();
  }
});
