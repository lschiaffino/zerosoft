import { expect, test, type APIRequestContext } from '@playwright/test';
import { switchLook } from './helpers/look';

/**
 * Con issues seleccionados, la barra de acciones pone `track-bulk-open` en <html> (antes eran reglas con
 * `:has(.track-bulk-bar)` ancladas en body y en .track-page, que el navegador volvía a evaluar con cada cambio del
 * DOM). La página deja lugar abajo y el botón de feedback se va; al soltar la selección todo vuelve.
 * También el marco de la app: `has-app-frame` deja libre el alto de la banda al hacer scroll a un ancla.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

test.afterEach(async ({ request }) => {
  await request.put('/api/profile/look', { data: { look: 'current' } });
});

test('barra de selección: lugar abajo, sin botón de feedback y todo vuelve al soltar, en los cinco aspectos', async ({ page, request }) => {
  test.slow();
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Bulk ${tag}` } }));
  await ok(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `One ${tag}` } }));
  await ok(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Two ${tag}` } }));
  await page.setViewportSize({ width: 1440, height: 900 });

  const html = page.locator('html');
  const trackPage = page.locator('.track-page').first();
  const launcher = page.locator('.fl-root');
  let restingPadding = '';

  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      const at = `${look} ${scheme}`;
      await switchLook(page, look, request);
      await page.goto(`/en/app/track/team/${team.id}`, { waitUntil: 'networkidle' });
      await expect(page.locator('tr[data-issue-row]'), at).toHaveCount(2);

      // Sin selección: sin la clase, con el botón de feedback y sin el lugar extra.
      await expect(html, at).not.toHaveClass(/track-bulk-open/);
      await expect(html, at).toHaveClass(/(^|\s)has-app-frame(\s|$)/);
      await expect(html, at).toHaveCSS('scroll-padding-top', '56px');
      await expect(launcher, at).toBeVisible();
      restingPadding ||= await trackPage.evaluate((el) => getComputedStyle(el).paddingBottom);
      expect(restingPadding, at).not.toBe('120px');
      await expect(trackPage, at).toHaveCSS('padding-bottom', restingPadding);

      await page.getByTestId('track-select-row').first().click();
      await expect(page.getByTestId('track-bulk-bar'), at).toBeVisible();
      await expect(html, at).toHaveClass(/(^|\s)track-bulk-open(\s|$)/);
      await expect(trackPage, at).toHaveCSS('padding-bottom', '120px');
      await expect(launcher, at).toBeHidden();

      // Esc suelta la selección: la barra se va y con ella la clase.
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('track-bulk-bar'), at).toHaveCount(0);
      await expect(html, at).not.toHaveClass(/track-bulk-open/);
      await expect(trackPage, at).toHaveCSS('padding-bottom', restingPadding);
      await expect(launcher, at).toBeVisible();
    }
  }
  await page.emulateMedia({ colorScheme: 'light' });
});

test('la clase de la barra se va al navegar con issues seleccionados, y el sitio no lleva la del marco', async ({ page, request }) => {
  test.slow();
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Bulk nav ${tag}` } }));
  await ok(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `One ${tag}` } }));
  const html = page.locator('html');

  // 390 px: con la barra abierta no hay scroll al costado.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/en/app/track/team/${team.id}`, { waitUntil: 'networkidle' });
  await expect(page.locator('tr[data-issue-row]')).toHaveCount(1);
  await page.locator('tr[data-issue-row]').first().hover();
  await page.keyboard.press('x');
  await expect(page.getByTestId('track-bulk-bar')).toBeVisible();
  await expect(html).toHaveClass(/(^|\s)track-bulk-open(\s|$)/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  // Navegación del cliente a otra pantalla de Track con la selección hecha: la barra se desmonta y saca su clase.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/en/app/track/team/${team.id}`, { waitUntil: 'networkidle' });
  await page.getByTestId('track-select-row').first().click();
  await expect(html).toHaveClass(/(^|\s)track-bulk-open(\s|$)/);
  await page.locator('#app-side a[href="/en/app/track/initiatives"]').first().click();
  await page.waitForURL(/\/en\/app\/track\/initiatives$/);
  await expect(page.getByTestId('track-bulk-bar')).toHaveCount(0);
  await expect(html).not.toHaveClass(/track-bulk-open/);
  await expect(html).toHaveClass(/(^|\s)has-app-frame(\s|$)/);
  await expect(page.locator('.fl-root')).toBeVisible();

  // Fuera de la app no hay marco: <html> no reserva el alto de la banda.
  await page.goto('/en', { waitUntil: 'domcontentloaded' });
  await expect(html).not.toHaveClass(/has-app-frame/);
  await expect(html).toHaveCSS('scroll-padding-top', 'auto');
});
