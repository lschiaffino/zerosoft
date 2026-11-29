import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * CRM C7: con propiedades de fábrica renombradas (lifecycle de contactos →
 * Customer stage, de empresas → Account tier, prioridad de deals → Urgency),
 * el filtro de lifecycle de la barra de contactos y de empresas y los campos
 * del constructor de reportes usan el nombre nuevo. Un workspace propio. A 1280 y a 390, sin scroll lateral. Datos
 * inventados.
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
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `c7-labels-${uid()}@crm-c7-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'C7', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return ctx;
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

test('nombres propios en el filtro de lifecycle y en los campos de reportes', async ({ browser }) => {
  test.setTimeout(180_000);
  const ctx = await ownWorkspace(browser);
  try {
    const page = await ctx.newPage();
    await ok(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Cov', lastName: uid() } }));
    await ok(ctx.request.post('/api/crm/property-labels', { data: { entity: 'contacts', property: 'lifecycleStage', label: 'Customer stage' } }));
    await ok(ctx.request.post('/api/crm/property-labels', { data: { entity: 'companies', property: 'lifecycleStage', label: 'Account tier' } }));
    await ok(ctx.request.post('/api/crm/property-labels', { data: { entity: 'deals', property: 'priority', label: 'Urgency' } }));

    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
      await page.goto('/en/app/crm/contacts', { waitUntil: 'networkidle' });
      await expect(page.locator('select[aria-label="Customer stage"]').first()).toBeAttached();
      await noSideScroll(page);

      // Empresas: su propio nombre, no el de contactos.
      await page.goto('/en/app/crm/companies', { waitUntil: 'networkidle' });
      await expect(page.locator('select[aria-label="Account tier"]').first()).toBeAttached();
      await expect(page.locator('select[aria-label="Customer stage"]')).toHaveCount(0);

      await page.goto('/en/app/crm/reports/custom/new', { waitUntil: 'networkidle' });
      await expect(page.locator('select option', { hasText: /^Urgency$/ }).first()).toBeAttached();
      await noSideScroll(page);
    }

    // Vacío: vuelve al nombre de siempre.
    await ok(ctx.request.post('/api/crm/property-labels', { data: { entity: 'deals', property: 'priority', label: '' } }));
    await page.goto('/en/app/crm/reports/custom/new', { waitUntil: 'networkidle' });
    await expect(page.locator('select option', { hasText: /^Urgency$/ })).toHaveCount(0);
    await expect(page.locator('select option', { hasText: /^Priority$/ }).first()).toBeAttached();
  } finally {
    await ctx.close();
  }
});
