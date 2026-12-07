import { expect, test, type Page } from '@playwright/test';
import { setTheme } from './responsive-audit';

/**
 * Ajustes › Workspace › SCIM (ee/scim, con la licencia de prueba de
 * playwright.config.ts): el owner crea un token, lo ve una sola vez, el IdP
 * entra con él a /api/scim/v2, y revocarlo lo corta. En 390 y oscuro, sin
 * scroll lateral.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const overflow = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('SCIM: crear un token, usarlo como un IdP y revocarlo', async ({ page, request }) => {
  await page.goto('/en/app/settings/workspace', { waitUntil: 'networkidle' });
  const panel = page.getByTestId('scim-panel');
  await expect(panel).toHaveAttribute('data-state', 'ready');
  await expect(page.getByTestId('scim-base-url')).toHaveValue(/\/api\/scim\/v2$/);

  const name = `Okta ${uid()}`;
  await page.getByTestId('scim-token-name').fill(name);
  await page.getByTestId('scim-create').click();
  const reveal = page.getByTestId('scim-new-token');
  await expect(reveal).toBeVisible();
  const token = ((await reveal.locator('code').textContent()) ?? '').trim();
  expect(token).toMatch(/^zscim_/);
  await expect(page.getByTestId('scim-token-row').filter({ hasText: name })).toHaveCount(1);

  const auth = { authorization: `Bearer ${token}` };
  const spc = await request.get('/api/scim/v2/ServiceProviderConfig', { headers: auth });
  expect(spc.status()).toBe(200);
  const users = await request.get(`/api/scim/v2/Users?filter=${encodeURIComponent('userName eq "nobody@example.com"')}`, { headers: auth });
  expect(users.status()).toBe(200);
  expect(((await users.json()) as { totalResults: number }).totalResults).toBe(0);

  // Al volver, el token ya no se ve: solo su nombre y el comienzo.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('scim-panel')).toHaveAttribute('data-state', 'ready');
  await expect(page.getByTestId('scim-new-token')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(token);

  const row = page.getByRole('row').filter({ has: page.getByTestId('scim-token-row').filter({ hasText: name }) });
  page.once('dialog', (d) => void d.accept());
  await row.getByTestId('scim-revoke').click();
  await expect(page.getByTestId('scim-token-row').filter({ hasText: name })).toHaveCount(0);
  expect((await request.get('/api/scim/v2/Users', { headers: auth })).status()).toBe(401);
});

test('SCIM en 390 y oscuro: sin scroll lateral', async ({ browser }) => {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: 'session-demo', url: baseURL }]);
  await setTheme(ctx, baseURL, 'dark');
  const page = await ctx.newPage();
  try {
    await page.goto('/en/app/settings/workspace', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('scim-panel')).toHaveAttribute('data-state', 'ready');
    await page.getByTestId('scim-panel').scrollIntoViewIfNeeded();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  } finally {
    await ctx.close();
  }
});
