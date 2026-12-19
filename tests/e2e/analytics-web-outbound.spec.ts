import { expect, test, type Page } from '@playwright/test';

/**
 * Tablero web de Pulse: la pestaña de clics salientes en el bloque de rutas. Cada fila es un
 * link al sitio de afuera (se abre en otra pestaña) y sigue los filtros de la página.
 * ANALYTICS_SHOTS_DIR guarda capturas.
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
      await page.getByTestId('an-paths-tab-outbound').click();
      await expect(page.getByTestId('an-top-outbound')).toBeVisible();
      if (SHOTS) {
        await page.getByTestId('an-web-paths').scrollIntoViewIfNeeded();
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

test('web: outbound clicks tab lists links to other sites and follows the filters', async ({ page, request, baseURL }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });

  const res = await request.post('/api/analytics/projects', { data: { name: `Outbound ${uid()}` } });
  expect(res.status()).toBe(201);
  const { project } = (await res.json()) as { project: { id: string; publicKey: string } };
  await page.context().addCookies([{ name: 'zs_analytics_project', value: project.id, url: baseURL! }]);

  const now = Date.now();
  const visit = async (who: string, path: string, hrefs: string[]) => {
    const base = { $session_id: `s-${who}`, $host: 'shop.test', $pathname: path };
    const r = await request.post('/api/ingest/e', {
      headers: { 'content-type': 'text/plain', origin: 'http://shop.test' },
      data: JSON.stringify({
        api_key: project.publicKey,
        batch: [
          { event: '$pageview', distinct_id: who, timestamp: new Date(now - 60_000).toISOString(), properties: base },
          ...hrefs.map((href, i) => ({
            event: '$autocapture',
            distinct_id: who,
            timestamp: new Date(now - 50_000 + i * 1000).toISOString(),
            properties: { ...base, $event_type: 'click', $el_tag: 'a', $el_href: href },
          })),
        ],
      }),
    });
    expect(r.status()).toBe(200);
  };
  await visit('o1', '/blog', ['https://github.com/acme', 'https://shop.test/pricing']);
  await visit('o2', '/docs', ['https://github.com/acme', 'https://twitter.com/acme']);

  await page.goto('/en/app/pulse', { waitUntil: 'networkidle' });
  await page.getByTestId('an-paths-tab-outbound').click();
  await expect(page.getByTestId('an-paths-tab-outbound')).toHaveAttribute('aria-selected', 'true');
  const outbound = page.getByTestId('an-top-outbound');
  await expect(outbound.locator('tbody tr')).toHaveCount(2);
  const github = outbound.getByRole('link', { name: 'github.com/acme', exact: true });
  await expect(github).toHaveAttribute('href', 'https://github.com/acme');
  await expect(github).toHaveAttribute('target', '_blank');
  await expect(outbound.getByRole('link', { name: 'twitter.com/acme', exact: true })).toBeVisible();
  await shots(page, 'web-outbound');

  // Un filtro de página (desde Páginas principales) deja solo los clics de esa página.
  await page.getByTestId('an-top-pages').getByRole('button', { name: '/blog', exact: true }).click();
  await expect(page).toHaveURL(/[?&]path=%2Fblog/);
  await page.getByTestId('an-paths-tab-outbound').click();
  await expect(outbound.locator('tbody tr')).toHaveCount(1);
  await expect(outbound.getByRole('link', { name: 'github.com/acme', exact: true })).toBeVisible();
  expect(errors, errors.join('\n')).toEqual([]);
});
