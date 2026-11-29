import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * CRM C6: las opciones del origen (source) se editan en Ajustes › Datos y la
 * ficha del contacto las ofrece; una propia archivada sigue en el contacto que
 * la tiene, marcada, y otro no la toma. Un workspace propio. A 1280 y a 390,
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
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `c6-src-${uid()}@crm-c6-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'C6', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return ctx;
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

test('origen: opción propia en Ajustes, elegida en la ficha y archivada', async ({ browser }) => {
  test.setTimeout(180_000);
  const ctx = await ownWorkspace(browser);
  try {
    const page = await ctx.newPage();
    await page.goto('/en/app/crm/settings?tab=data', { waitUntil: 'networkidle' });
    const section = page.getByTestId('property-options-source');
    await expect(section).toBeVisible();
    await page.getByTestId('property-options-input-source').fill('Partner');
    await page.getByTestId('property-options-input-source').press('Enter');
    await expect(section.locator('li', { has: page.locator('input[value="Partner"]') })).toHaveCount(1);

    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
      await page.goto('/en/app/crm/settings?tab=data', { waitUntil: 'networkidle' });
      await expect(page.getByTestId('property-options-source')).toBeVisible();
      await noSideScroll(page);

      const contact = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Src', lastName: uid(), source: 'organic' } }));
      await page.goto(`/en/app/crm/contacts/${contact.id}?tab=properties`, { waitUntil: 'networkidle' });
      const row = page.locator('[data-prop="source"]');
      await row.getByRole('button', { name: 'Edit' }).click();
      const select = row.locator('select');
      expect(await select.locator('option').allTextContents()).toEqual(expect.arrayContaining(['Organic', 'Referral', 'Partner']));
      const saved = page.waitForResponse((r) => r.url().endsWith(`/api/crm/contacts/${contact.id}`) && r.request().method() === 'PATCH');
      await select.selectOption({ label: 'Partner' });
      expect((await saved).status()).toBe(200);
      await expect(row.locator('.prop-btn')).toHaveText('Partner');
      await noSideScroll(page);
    }

    // Archivada: el contacto la sigue mostrando, marcada, y otro no la toma.
    const sets = await ok<{ source: Array<{ value: string; label: string | null }> }>(ctx.request.get('/api/crm/property-options'));
    const partner = sets.source.find((o) => o.label === 'Partner')!;
    await ok(ctx.request.post('/api/crm/property-options', { data: { action: 'update', property: 'source', value: partner.value, archived: true } }));
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('[data-prop="source"] .prop-btn')).toHaveText('Partner (archived)');
    const other = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Other', lastName: uid() } }));
    const res = await ctx.request.patch(`/api/crm/contacts/${other.id}`, { data: { source: partner.value } });
    expect(res.status()).toBe(400);
  } finally {
    await ctx.close();
  }
});
