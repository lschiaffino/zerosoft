import { e2eDb } from './helpers/db';
import { expect, test, type Page } from '@playwright/test';

/**
 * La página del navegador (app de Mac, Próximamente): se ve en claro y en oscuro,
 * no tiene scroll lateral a 390 px, ofrece la lista de espera y el código en
 * GitHub, y no ofrece descargas ni páginas /compare (hablan de servidor propio).
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SOURCE = 'https://github.com/lschiaffino/zerosoft-browser';
const overflow = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const scheme of ['light', 'dark'] as const) {
  for (const width of [1280, 390]) {
    test(`/en/products/browser en ${scheme} a ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: scheme });
      const res = await page.goto('/en/products/browser', { waitUntil: 'networkidle' });
      expect(res?.status()).toBe(200);
      await expect(page.locator('#pd-title')).toBeVisible();
      await expect(page.locator('.pd-building')).toBeVisible();
      await expect(page.locator('#waitlist').getByTestId('waitlist-join')).toBeVisible();
      // El fondo sigue al tema elegido.
      const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      const [r, g, b] = (bg.match(/\d+/g) ?? []).map(Number);
      if (scheme === 'dark') expect(r + g + b).toBeLessThan(200);
      else expect(r + g + b).toBeGreaterThan(600);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      await page.screenshot({ path: test.info().outputPath(`browser-${scheme}-${width}.png`), fullPage: true });
    });
  }
}

test('el código lleva al repositorio del navegador y no hay descarga ni páginas /compare', async ({ page, request }) => {
  await page.goto('/en/products/browser', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('product-source')).toHaveAttribute('href', SOURCE);
  await expect(page.locator('main.pd-page a[href*="/download"]')).toHaveCount(0);
  await expect(page.locator('#parity a[href*="/compare/"]')).toHaveCount(0);
  expect((await request.get('/en/compare/zerosoft-vs-chrome')).status()).toBe(404);
});

test('la lista de espera del navegador anota el email desde el sitio', async ({ browser }) => {
  // Sin sesión de verdad: con DEMO_MODE todo visitante sin cookie es el usuario demo y la API guardaría su email.
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: 'session', url: baseURL }]);
  const page = await ctx.newPage();
  await page.goto('/en/products/browser', { waitUntil: 'networkidle' });
  const form = page.locator('#waitlist');
  // Sin email avisa (y así esperamos a que el formulario esté hidratado antes de escribir).
  await form.getByTestId('waitlist-join').click();
  await expect(form.getByRole('alert')).toHaveText('Check the email.');
  const email = `browser-${uid()}@soon-e2e.io`;
  await form.getByLabel('Your email').fill(email);
  await form.getByTestId('waitlist-join').click();
  await expect(form.getByTestId('waitlist-joined')).toBeVisible();
  const db = e2eDb();
  try {
    const rows = (await db.execute({ sql: 'SELECT source FROM app_waitlist WHERE app = ? AND email = ?', args: ['browser', email] })).rows;
    expect(rows.map((r) => r.source)).toEqual(['site']);
  } finally {
    db.close();
    await ctx.close();
  }
});
