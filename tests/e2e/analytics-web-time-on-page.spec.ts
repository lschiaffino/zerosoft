import { expect, test, type Page } from '@playwright/test';

/**
 * Tablero web de Pulse: la columna de tiempo promedio en Páginas principales (de un pageview al
 * siguiente de la misma visita; la última página no tiene dato). ANALYTICS_SHOTS_DIR guarda capturas.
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
      await expect(page.getByTestId('an-top-pages')).toBeVisible();
      if (SHOTS) {
        await page.getByTestId('an-top-pages').scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${SHOTS}/${name}-${theme}-${width}.png` });
      }
      const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
      expect(scroll, `${name} ${theme} ${width}: scrollWidth ${scroll} > ${inner}`).toBeLessThanOrEqual(inner + 1);
    }
  }
  await ctx.addCookies([{ name: 'zs_theme', value: 'light', url: host }]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(url, { waitUntil: 'networkidle' });
}

test('web: average time on page in top pages', async ({ page, request, baseURL }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });

  const res = await request.post('/api/analytics/projects', { data: { name: `Time ${uid()}` } });
  expect(res.status()).toBe(201);
  const { project } = (await res.json()) as { project: { id: string; publicKey: string } };
  await page.context().addCookies([{ name: 'zs_analytics_project', value: project.id, url: baseURL! }]);

  // Una visita: /home 90 s, /pricing 20 s y /signup es la última.
  const start = Date.now() - 10 * 60_000;
  const r = await request.post('/api/ingest/e', {
    headers: { 'content-type': 'text/plain', origin: 'http://shop.test' },
    data: JSON.stringify({
      api_key: project.publicKey,
      batch: [
        ['/home', 0],
        ['/pricing', 90_000],
        ['/signup', 110_000],
      ].map(([path, at]) => ({
        event: '$pageview',
        distinct_id: 't1',
        timestamp: new Date(start + Number(at)).toISOString(),
        properties: { $session_id: 's-t1', $host: 'shop.test', $pathname: path },
      })),
    }),
  });
  expect(r.status()).toBe(200);

  await page.goto('/en/app/pulse', { waitUntil: 'networkidle' });
  const pages = page.getByTestId('an-top-pages');
  await expect(pages.locator('tbody tr')).toHaveCount(3);
  const timeOf = (path: string) => pages.locator('tbody tr').filter({ has: page.getByRole('button', { name: path, exact: true }) }).getByTestId('an-time-on-page');
  await expect(timeOf('/home')).toHaveText('1m 30s');
  await expect(timeOf('/pricing')).toHaveText('20s');
  await expect(timeOf('/signup')).not.toHaveText(/\d/);
  await shots(page, 'web-time-on-page');
  expect(errors, errors.join('\n')).toEqual([]);
});
