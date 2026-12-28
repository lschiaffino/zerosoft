import { expect, test, type Page } from '@playwright/test';
import { recordHydration, withHydrationReport } from './helpers/hydration';

/**
 * Tablero web de Pulse: horas activas (día de la semana × hora), con visitantes
 * o pageviews. ANALYTICS_SHOTS_DIR guarda capturas en claro, oscuro, 1280 y 390.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.ANALYTICS_SHOTS_DIR;

async function shots(page: Page, name: string) {
  const url = page.url();
  const ctx = page.context();
  const host = new URL(url).origin;
  for (const theme of ['light', 'dark'] as const) {
    await ctx.addCookies([{ name: 'zs_theme', value: theme, url: host }]);
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(url, { waitUntil: 'networkidle' });
      const panel = page.getByTestId('an-active-hours');
      await expect(panel).toBeVisible();
      if (SHOTS) {
        await page.screenshot({ path: `${SHOTS}/${name}-${theme}-${width}.png`, fullPage: true });
        await panel.screenshot({ path: `${SHOTS}/${name}-panel-${theme}-${width}.png` });
      }
      const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
      expect(scroll, `${name} ${theme} ${width}: scrollWidth ${scroll} > ${inner}`).toBeLessThanOrEqual(inner + 1);
    }
  }
  await ctx.addCookies([{ name: 'zs_theme', value: 'light', url: host }]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(url, { waitUntil: 'networkidle' });
}

/** Suma de los valores de las celdas de la grilla. */
async function gridTotal(page: Page): Promise<number> {
  const values = await page.getByTestId('an-hours-grid').getByRole('cell').evaluateAll((cells) => cells.map((c) => Number(c.getAttribute('data-value') ?? 0)));
  return values.reduce((a, b) => a + b, 0);
}

test('web: active hours by day and hour, with visitors or pageviews', async ({ page, request, baseURL }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  // Un #418 suelto en Pulse (CI, 2026-12-10): con lo que React rehízo, para saber dónde.
  await recordHydration(page);
  page.on('pageerror', (err) => errors.push(withHydrationReport(page, errors, `${page.url()} pageerror ${err.message}`)));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });

  const res = await request.post('/api/analytics/projects', { data: { name: `Hours ${uid()}` } });
  expect(res.status()).toBe(201);
  const { project } = (await res.json()) as { project: { id: string; publicKey: string } };
  await page.context().addCookies([{ name: 'zs_analytics_project', value: project.id, url: baseURL! }]);

  // Proyecto nuevo, sin visitas: la grilla explica que no hay datos.
  await page.goto('/en/app/pulse?range=-30d', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('an-hours-empty')).toBeVisible();

  // Tres pageviews de dos personas en el mismo instante: una celda, 2 visitantes y 3 pageviews.
  const at = new Date(Date.now() - 2 * 3600_000).toISOString();
  const ingest = await request.post('/api/ingest/e', {
    headers: { 'content-type': 'text/plain', origin: 'http://shop.test' },
    data: JSON.stringify({
      api_key: project.publicKey,
      batch: [
        { event: '$pageview', distinct_id: 'h1', timestamp: at, properties: { $session_id: 's-h1', $host: 'shop.test', $pathname: '/' } },
        { event: '$pageview', distinct_id: 'h1', timestamp: at, properties: { $session_id: 's-h1', $host: 'shop.test', $pathname: '/pricing' } },
        { event: '$pageview', distinct_id: 'h2', timestamp: at, properties: { $session_id: 's-h2', $host: 'shop.test', $pathname: '/' } },
      ],
    }),
  });
  expect(ingest.status()).toBe(200);

  await page.goto('/en/app/pulse', { waitUntil: 'networkidle' });
  const panel = page.getByTestId('an-active-hours');
  await expect(page.getByTestId('an-hours-visitors')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('an-hours-grid').getByRole('row')).toHaveCount(8);
  await expect(page.getByTestId('an-hours-grid').getByRole('cell')).toHaveCount(7 * 24);
  expect(await gridTotal(page)).toBe(2);

  await page.getByTestId('an-hours-pageviews').click();
  await expect(page.getByTestId('an-hours-pageviews')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('an-hours-visitors')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => gridTotal(page)).toBe(3);
  await expect(panel.getByRole('heading')).toBeVisible();
  await shots(page, 'web-active-hours');

  // De teclado: Tab llega al selector y Enter cambia la métrica.
  await page.getByTestId('an-hours-pageviews').focus();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByTestId('an-hours-visitors')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('an-hours-visitors')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => gridTotal(page)).toBe(2);
  expect(errors, errors.join('\n')).toEqual([]);
});
