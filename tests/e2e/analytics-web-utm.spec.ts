import { expect, test, type Page } from '@playwright/test';

/**
 * Tablero web de Pulse: el tile UTM con source, medium, campaign, content y term.
 * Una fila filtra toda la página por visita, con chip y en la URL.
 * ANALYTICS_SHOTS_DIR guarda capturas en claro, oscuro, 1280 y 390 para mirarlas.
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
      await expect(page.getByTestId('an-web-utm')).toBeVisible();
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${theme}-${width}.png`, fullPage: true });
      const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
      expect(scroll, `${name} ${theme} ${width}: scrollWidth ${scroll} > ${inner}`).toBeLessThanOrEqual(inner + 1);
    }
  }
  await ctx.addCookies([{ name: 'zs_theme', value: 'light', url: host }]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(url, { waitUntil: 'networkidle' });
}

test('web: UTM tile with medium, campaign, content and term, and its filters', async ({ page, request, baseURL }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });

  const res = await request.post('/api/analytics/projects', { data: { name: `UTM ${uid()}` } });
  expect(res.status()).toBe(201);
  const { project } = (await res.json()) as { project: { id: string; publicKey: string } };
  await page.context().addCookies([{ name: 'zs_analytics_project', value: project.id, url: baseURL! }]);

  const pv = (who: string, props: Record<string, unknown>) => ({ event: '$pageview', distinct_id: who, properties: { $session_id: `s-${who}`, $host: 'shop.test', ...props } });
  const ingest = await request.post('/api/ingest/e', {
    headers: { 'content-type': 'text/plain', origin: 'http://shop.test' },
    data: JSON.stringify({
      api_key: project.publicKey,
      batch: [
        pv('u1', { $pathname: '/winter', utm_source: 'news', utm_medium: 'email', utm_campaign: 'winter-sale', utm_content: 'hero', utm_term: 'boots' }),
        pv('u2', { $pathname: '/ads', utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'winter-sale', utm_content: 'banner' }),
        pv('u3', { $pathname: '/', $referrer: '$direct', $referring_domain: '$direct' }),
      ],
    }),
  });
  expect(ingest.status()).toBe(200);

  await page.goto('/en/app/pulse', { waitUntil: 'networkidle' });
  const tile = page.getByTestId('an-web-utm');
  await expect(tile.getByRole('tab', { selected: true })).toHaveAttribute('data-testid', 'an-utm-tab-utmSources');
  await expect(tile.getByRole('button', { name: 'news', exact: true })).toBeVisible();

  // Cada pestaña muestra su parámetro.
  await page.getByTestId('an-utm-tab-utmMediums').click();
  await expect(page.getByTestId('an-utm-tab-utmMediums')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('an-top-utmMediums').getByRole('button', { name: 'cpc', exact: true })).toBeVisible();
  await page.getByTestId('an-utm-tab-utmCampaigns').click();
  await expect(page.getByTestId('an-top-utmCampaigns').locator('tbody tr')).toHaveCount(1);
  await page.getByTestId('an-utm-tab-utmTerms').click();
  await expect(page.getByTestId('an-top-utmTerms').getByRole('button', { name: 'boots', exact: true })).toBeVisible();
  await page.getByTestId('an-utm-tab-utmContents').click();
  const contents = page.getByTestId('an-top-utmContents');
  await expect(contents.locator('tbody tr')).toHaveCount(2);
  await shots(page, 'web-utm');

  // Una fila filtra la página: chip, URL y las demás tablas.
  await page.getByTestId('an-utm-tab-utmContents').click();
  await contents.getByRole('button', { name: 'hero', exact: true }).click();
  await expect(page).toHaveURL(/[?&]utm_content=hero/);
  await expect(page.getByTestId('an-web-chips').getByRole('button')).toHaveCount(1);
  await expect(page.getByTestId('an-top-pages').locator('tbody tr')).toHaveCount(1);
  await expect(page.getByTestId('an-top-pages').getByRole('button', { name: '/winter', exact: true })).toBeVisible();
  await expect(contents.getByRole('button', { name: 'hero', exact: true })).toHaveAttribute('aria-pressed', 'true');

  // Se recarga y sigue filtrado; quitar el chip vuelve todo.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('an-top-pages').locator('tbody tr')).toHaveCount(1);
  await page.getByTestId('an-web-chips').getByRole('button').first().click();
  await expect(page).not.toHaveURL(/utm_content=/);
  await expect(page.getByTestId('an-top-pages').locator('tbody tr')).toHaveCount(3);
  expect(errors, errors.join('\n')).toEqual([]);
});
