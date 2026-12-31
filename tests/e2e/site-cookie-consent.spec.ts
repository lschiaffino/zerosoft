import { expect, test, type Page } from '@playwright/test';

/**
 * Las cookies de analítica del sitio (components/site/CookieConsent.tsx, lib/signup-source.ts): el banner pregunta una
 * vez; aceptar guarda de dónde llegó la persona (zs_src) y rechazar no guarda nada. A 1280 y 390, claro y oscuro: sin
 * scroll de costado, botones de al menos 40 px, y no vuelve a aparecer después de contestar. En la app no aparece.
 */

const cookie = async (page: Page, name: string) => (await page.context().cookies()).find((c) => c.name === name)?.value;

for (const theme of ['light', 'dark'] as const) {
  for (const width of [1280, 390]) {
    test(`banner de cookies: ${theme}, ${width} px`, async ({ page, context, baseURL }) => {
      await page.setViewportSize({ width, height: 800 });
      await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      await page.goto('/es/products/inbox?utm_source=prueba&utm_campaign=e2e&gclid=NOSEGUARDA', { waitUntil: 'domcontentloaded' });
      const banner = page.getByTestId('cookie-consent');
      await expect(banner).toBeVisible();
      await expect(banner.getByRole('link', { name: 'Más info' })).toHaveAttribute('href', /\/es\/privacy#s05$/);
      // Sin scroll de costado y botones grandes.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      for (const id of ['cookie-consent-accept', 'cookie-consent-reject']) {
        const box = (await page.getByTestId(id).boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(40);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }
      await page.screenshot({ path: `test-results/cookie-consent-${theme}-${width}.png` });

      // Antes de contestar no hay nada guardado.
      expect(await cookie(page, 'zs_src')).toBeUndefined();
      if (width === 1280) {
        await page.getByTestId('cookie-consent-accept').click();
        await expect(banner).toBeHidden();
        expect(await cookie(page, 'zs_consent')).toBe('yes');
        const src = JSON.parse(decodeURIComponent((await cookie(page, 'zs_src'))!)) as Record<string, string>;
        expect(src).toMatchObject({ source: 'prueba', campaign: 'e2e', c: 'gclid', l: '/es/products/inbox' });
        expect(JSON.stringify(src)).not.toContain('NOSEGUARDA');
      } else {
        await page.getByTestId('cookie-consent-reject').click();
        await expect(banner).toBeHidden();
        expect(await cookie(page, 'zs_consent')).toBe('no');
        expect(await cookie(page, 'zs_src')).toBeUndefined();
      }
      // Contestado: no vuelve a preguntar.
      await page.goto('/es/blog', { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(500);
      await expect(page.getByTestId('cookie-consent')).toHaveCount(0);
    });
  }
}

test('en la app no aparece', async ({ page }) => {
  await page.goto('/es/app', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(800);
  await expect(page.getByTestId('cookie-consent')).toHaveCount(0);
});
