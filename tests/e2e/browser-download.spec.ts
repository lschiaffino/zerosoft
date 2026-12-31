import { e2eDb } from './helpers/db';
import { switchLook } from './helpers/look';
import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * /app/browser: el staff baja la vista previa del navegador de Mac (botón al zip
 * del último release, nota de la primera apertura); el resto sigue yendo a la
 * lista de espera. Con BROWSER_RELEASES_FAKE el release es fijo.
 * - staff: el usuario demo (ADMIN_EMAILS) y una cuenta propia que cuenta como
 *   staff en los e2e (E2E_COMING_SOON_OPEN), para cambiarle el aspecto sin tocar
 *   a las demás suites: los cinco aspectos, en claro y en oscuro, a 390 y 1280 px;
 * - no staff: una cuenta @soon-e2e.io, que no abre las apps "Próximamente".
 * Emails inventados.
 */

test.describe.configure({ timeout: 240_000 });

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const ZIP = /^https:\/\/github\.com\/lschiaffino\/zerosoft-browser\/releases\/download\/v[^/]+\/ZeroBrowser-mac\.zip$/;
const overflow = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function person(browser: Browser, email: string, opts: { width: number; dark: boolean }) {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width: opts.width, height: 900 }, colorScheme: opts.dark ? 'dark' : 'light' });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const page = await ctx.newPage();
  await page.goto('/en/app', { waitUntil: 'networkidle' });
  const db = e2eDb();
  try {
    await db.execute({ sql: "UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", args: [email] });
  } finally {
    db.close();
  }
  return { ctx, page };
}

test('staff (demo): /app/browser ofrece la descarga para Mac y la nota de la primera apertura', async ({ page }) => {
  const res = await page.goto('/en/app/browser', { waitUntil: 'networkidle' });
  expect(res?.status()).toBe(200);
  await expect(page).toHaveURL(/\/en\/app\/browser$/);
  const button = page.getByTestId('browser-download');
  await expect(button).toBeVisible();
  expect(await button.getAttribute('href')).toMatch(ZIP);
  // Con el release encontrado no sale el aviso de "no se encontró", y Todas las versiones va a la lista.
  await expect(page.getByTestId('browser-download-unavailable')).toHaveCount(0);
  expect(await page.getByTestId('browser-releases').getAttribute('href')).toBe('https://github.com/lschiaffino/zerosoft-browser/releases');
  await expect(page.getByTestId('browser-download-note').locator('code')).toContainText('xattr -dr com.apple.quarantine');
  // Una subruta (la sección de Ajustes › Apps) lleva a la misma página.
  await page.goto('/en/app/browser/settings', { waitUntil: 'networkidle' });
  await expect(page).toHaveURL(/\/en\/app\/browser$/);
  // En español, con voseo.
  await page.goto('/es/app/browser', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('browser-download')).toHaveText('Descargar para Mac');
  await expect(page.getByTestId('browser-download-note')).toContainText('hacé clic derecho');
});

test('staff: cinco aspectos, claro y oscuro, sin scroll lateral a 390 px y botones de 40 px', async ({ browser }) => {
  const email = `browser-staff-${uid()}@browser-e2e.io`;
  for (const [i, look] of LOOKS.entries()) {
    for (const width of [390, 1280]) {
      // Cada aspecto se ve en claro a un ancho y en oscuro al otro.
      const dark = (i + (width === 390 ? 0 : 1)) % 2 === 1;
      const { ctx, page } = await person(browser, email, { width, dark });
      try {
        await switchLook(page, look);
        await page.goto('/en/app/browser', { waitUntil: 'networkidle' });
        const button = page.getByTestId('browser-download');
        await expect(button, `${look} ${width}`).toBeVisible();
        expect(await button.getAttribute('href')).toMatch(ZIP);
        await expect(page.getByTestId('browser-download-note')).toBeVisible();
        for (const link of await page.locator('.wait-actions a').all()) {
          const box = await link.boundingBox();
          expect(box?.height ?? 0, `${look} ${width}: alto del botón`).toBeGreaterThanOrEqual(40);
        }
        expect(await overflow(page), `${look} ${width}: scroll lateral`).toBeLessThanOrEqual(0);
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        // El texto sigue al tema elegido: oscuro en claro, claro en oscuro.
        const ink = await page.locator('.wait-title').evaluate((el) => getComputedStyle(el).color);
        const [r, g, b] = (ink.match(/\d+/g) ?? []).map(Number);
        if (dark) expect(r + g + b, `${look} ${width} oscuro`).toBeGreaterThan(450);
        else expect(r + g + b, `${look} ${width} claro`).toBeLessThan(300);
        await page.screenshot({ path: test.info().outputPath(`browser-download-${look}-${dark ? 'dark' : 'light'}-${width}.png`), fullPage: true });
      } finally {
        await ctx.close();
      }
    }
  }
});

test('no staff: /app/browser sigue llevando a la lista de espera, sin descarga', async ({ browser }) => {
  const email = `browser-${uid()}@soon-e2e.io`;
  const { ctx, page } = await person(browser, email, { width: 1280, dark: false });
  try {
    await page.goto('/en/app/browser', { waitUntil: 'networkidle' });
    await page.waitForURL(/\/en\/app\/soon\/browser/);
    await expect(page.getByTestId('coming-soon-page')).toBeVisible();
    await expect(page.getByTestId('browser-download')).toHaveCount(0);
    await expect(page.locator('a[href*="ZeroBrowser-mac.zip"]')).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});
