import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * CRM C6: en Ajustes › Datos, una opción propia que se llama como una de
 * fábrica (en cualquier idioma, sin importar acentos) se rechaza con un aviso
 * y no se agrega. Un workspace propio. A 1280 y a 390. Datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

async function ownWorkspace(browser: Browser, width: number) {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `c6-names-${uid()}@crm-c6-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'C6', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return ctx;
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

for (const width of [1280, 390]) {
  test(`una opción propia con el nombre de una de fábrica se rechaza (${width}px)`, async ({ browser }) => {
    const ctx = await ownWorkspace(browser, width);
    try {
      const page = await ctx.newPage();
      await page.goto('/en/app/crm/settings?tab=data', { waitUntil: 'networkidle' });
      const section = page.getByTestId('property-options-lifecycle');
      const input = page.getByTestId('property-options-input-lifecycle');
      const rows = section.locator('li');
      const before = await rows.count();

      await input.fill('Clienté');
      await input.press('Enter');
      await expect(page.getByTestId('property-options').getByRole('alert')).toBeVisible();
      await expect(rows).toHaveCount(before);
      await noSideScroll(page);

      await input.fill('Partner');
      await input.press('Enter');
      await expect(section.locator('li', { has: page.locator('input[value="Partner"]') })).toHaveCount(1);
    } finally {
      await ctx.close();
    }
  });
}
