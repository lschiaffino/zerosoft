import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * CRM C8: Ajustes › Datos abierto en una pestaña toma en vivo, sin recargar, lo
 * que otra sesión cambia: el nombre propio de una propiedad, el nombre de una
 * opción y una propiedad propia nueva. Un workspace propio. A 1280 y a 390,
 * sin scroll lateral. Datos inventados.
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
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `c8-settings-${uid()}@crm-c8-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'C8', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return ctx;
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

for (const width of [1280, 390]) {
  test(`Ajustes › Datos abierto toma lo que cambia otra sesión (${width})`, async ({ browser }) => {
    test.setTimeout(180_000);
    const ctx = await ownWorkspace(browser);
    try {
      const page = await ctx.newPage();
      await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
      await page.goto('/en/app/crm/settings?tab=data', { waitUntil: 'networkidle' });
      const label = page.getByTestId('label-deals-priority').locator('input');
      await expect(label).toHaveValue('');
      const high = page.getByTestId('option-priority-high').locator('input');
      await expect(high).toHaveValue('High');
      await expect(page.locator('[data-testid="cf-item"][data-field="plan_tier"]')).toHaveCount(0);

      // Otra sesión: renombra la prioridad, una opción y crea una propiedad.
      await ok(ctx.request.post('/api/crm/property-labels', { data: { entity: 'deals', property: 'priority', label: 'Urgency' } }));
      await ok(ctx.request.post('/api/crm/property-options', { data: { action: 'update', property: 'priority', value: 'high', label: 'Hot' } }));
      await ok(ctx.request.post('/api/crm/custom-fields', { data: { entity: 'contacts', name: 'plan_tier', label: 'Plan tier', type: 'text' } }));

      // La pestaña abierta los toma sola (sondeo de ajustes del layout, cada 15 s).
      await expect(label).toHaveValue('Urgency', { timeout: 40_000 });
      await expect(high).toHaveValue('Hot', { timeout: 40_000 });
      const field = page.locator('[data-testid="cf-item"][data-field="plan_tier"]');
      await expect(field).toHaveCount(1, { timeout: 40_000 });
      await expect(field.locator('input').first()).toHaveValue('Plan tier');
      await noSideScroll(page);
    } finally {
      await ctx.close();
    }
  });
}
