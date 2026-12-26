import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * CRM C6: una propiedad de fábrica se renombra en Ajustes › Datos (Lifecycle
 * stage de contactos → Customer stage) y el nombre nuevo se ve en la ficha y en
 * la columna de la tabla; vacío vuelve al de siempre. Un workspace propio. A
 * 1280 y a 390, sin scroll lateral. Datos inventados.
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
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `c6-labels-${uid()}@crm-c6-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'C6', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return ctx;
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

test('renombrar una propiedad de fábrica: ficha y tabla con el nombre nuevo, vacío vuelve', async ({ browser }) => {
  test.setTimeout(180_000);
  const ctx = await ownWorkspace(browser);
  try {
    const page = await ctx.newPage();
    const contact = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Lab', lastName: uid() } }));

    await page.goto('/en/app/crm/settings?tab=data', { waitUntil: 'networkidle' });
    const row = page.getByTestId('label-contacts-lifecycleStage');
    // El nombre de siempre, leído de la fila (no del texto de la UI).
    const fallback = ((await row.locator('.prop-labels-default').textContent()) ?? '').trim();
    expect(fallback.length).toBeGreaterThan(0);
    const input = row.locator('input');
    const saved = page.waitForResponse((r) => r.url().endsWith('/api/crm/property-labels') && r.request().method() === 'POST');
    await input.fill('Customer stage');
    await input.press('Enter');
    expect((await saved).status()).toBe(200);

    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
      await page.goto('/en/app/crm/settings?tab=data', { waitUntil: 'networkidle' });
      await expect(page.getByTestId('label-contacts-lifecycleStage').locator('input')).toHaveValue('Customer stage');
      await noSideScroll(page);

      await page.goto(`/en/app/crm/contacts/${contact.id}?tab=properties`, { waitUntil: 'networkidle' });
      await expect(page.locator('[data-prop="lifecycleStage"] .prop-label')).toHaveText('Customer stage');
      await noSideScroll(page);
    }

    // La columna de la tabla también.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/en/app/crm/contacts?cols=name,lifecycle', { waitUntil: 'networkidle' });
    await expect(page.locator('th[data-col="lifecycle"]')).toContainText('Customer stage');

    // Vacío: vuelve al nombre de siempre.
    await ok(ctx.request.post('/api/crm/property-labels', { data: { entity: 'contacts', property: 'lifecycleStage', label: '' } }));
    await page.goto(`/en/app/crm/contacts/${contact.id}?tab=properties`, { waitUntil: 'networkidle' });
    await expect(page.locator('[data-prop="lifecycleStage"] .prop-label')).toHaveText(fallback);
    await page.goto('/en/app/crm/contacts?cols=name,lifecycle', { waitUntil: 'networkidle' });
    await expect(page.locator('th[data-col="lifecycle"]')).not.toContainText('Customer stage');
  } finally {
    await ctx.close();
  }
});
