import { expect, test, type Page } from '@playwright/test';

/**
 * Tablero web de Pulse: pestañas de páginas de entrada y de salida. Una fila de
 * salida filtra la página por esa ruta. ANALYTICS_SHOTS_DIR guarda capturas.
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
      await expect(page.getByTestId('an-web-paths')).toBeVisible();
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${theme}-${width}.png`, fullPage: true });
      const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
      expect(scroll, `${name} ${theme} ${width}: scrollWidth ${scroll} > ${inner}`).toBeLessThanOrEqual(inner + 1);
    }
  }
  await ctx.addCookies([{ name: 'zs_theme', value: 'light', url: host }]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(url, { waitUntil: 'networkidle' });
}

test('web: entry and end pages, and filtering by an end page', async ({ page, request, baseURL }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });

  const res = await request.post('/api/analytics/projects', { data: { name: `End ${uid()}` } });
  expect(res.status()).toBe(201);
  const { project } = (await res.json()) as { project: { id: string; publicKey: string } };
  await page.context().addCookies([{ name: 'zs_analytics_project', value: project.id, url: baseURL! }]);

  // Cada visita en su lote, con los tiempos en orden: la primera página es la entrada, la última la salida.
  const now = Date.now();
  const visit = async (who: string, paths: string[]) => {
    const r = await request.post('/api/ingest/e', {
      headers: { 'content-type': 'text/plain', origin: 'http://shop.test' },
      data: JSON.stringify({
        api_key: project.publicKey,
        batch: paths.map((path, i) => ({
          event: '$pageview',
          distinct_id: who,
          timestamp: new Date(now - 60_000 + i * 1000).toISOString(),
          properties: { $session_id: `s-${who}`, $host: 'shop.test', $pathname: path },
        })),
      }),
    });
    expect(r.status()).toBe(200);
  };
  await visit('e1', ['/home', '/pricing', '/signup']);
  await visit('e2', ['/home', '/docs']);

  await page.goto('/en/app/pulse', { waitUntil: 'networkidle' });
  const paths = page.getByTestId('an-web-paths');
  await expect(page.getByTestId('an-paths-tab-entries')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('an-top-entries').locator('tbody tr')).toHaveCount(1);
  await expect(page.getByTestId('an-top-entries').getByRole('button', { name: '/home', exact: true })).toBeVisible();

  await page.getByTestId('an-paths-tab-exits').click();
  await expect(page.getByTestId('an-paths-tab-exits')).toHaveAttribute('aria-selected', 'true');
  const exits = page.getByTestId('an-top-exits');
  await expect(exits.locator('tbody tr')).toHaveCount(2);
  await expect(exits.getByRole('button', { name: '/signup', exact: true })).toBeVisible();
  await expect(exits.getByRole('button', { name: '/docs', exact: true })).toBeVisible();
  await shots(page, 'web-end-pages');

  // Una fila de salida filtra por esa ruta: solo queda la visita que pasó por /signup.
  await page.getByTestId('an-paths-tab-exits').click();
  await exits.getByRole('button', { name: '/signup', exact: true }).click();
  await expect(page).toHaveURL(/[?&]path=%2Fsignup/);
  await expect(page.getByTestId('an-web-chips').getByRole('button')).toHaveCount(1);
  await expect(exits.locator('tbody tr')).toHaveCount(1);
  await expect(paths.getByRole('button', { name: '/signup', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(errors, errors.join('\n')).toEqual([]);
});
