import { expect, test } from '@playwright/test';

/**
 * Caminos de Pulse: la cantidad de cada paso y cada camino de la tabla abren la
 * lista de las personas que lo hicieron (como en retención y tendencias).
 */
const uid = () => Math.random().toString(36).slice(2, 8);

test('caminos: un paso o un camino entero abre las personas que lo hicieron', async ({ page, request, baseURL }) => {
  const { project } = (await (await request.post('/api/analytics/projects', { data: { name: `Paths drill ${uid()}` } })).json()) as { project: { id: string; publicKey: string } };
  const t0 = Date.now() - 3_600_000;
  const a = `ana-${uid()}`;
  const b = `beto-${uid()}`;
  const visits: Array<[string, string, string[]]> = [
    [`s1-${uid()}`, a, ['/', '/pricing', '/signup']],
    [`s2-${uid()}`, b, ['/', '/pricing']],
  ];
  const batch = visits.flatMap(([session, distinct, pages]) =>
    pages.map((p, i) => ({ event: '$pageview', distinct_id: distinct, timestamp: new Date(t0 + i * 1000).toISOString(), properties: { $session_id: session, $current_url: `http://shop.test${p}`, $pathname: p } })),
  );
  expect((await request.post('/api/ingest/batch', { headers: { origin: 'http://shop.test' }, data: { api_key: project.publicKey, batch } })).status()).toBeLessThan(300);

  // '-24h' y no '-1d': la ventana tiene que valer a cualquier hora (ver analytics-paths-cleaning.spec.ts).
  await page.context().addCookies([{ name: 'zs_analytics_project', value: project.id, url: baseURL! }]);
  await page.goto(`/en/app/pulse/insights/new?query=${encodeURIComponent(JSON.stringify({ kind: 'paths', dateRange: { from: '-24h' } }))}`, { waitUntil: 'networkidle' });
  const result = page.getByTestId('an-result');
  const drills = result.getByTestId('an-path-drill');
  await expect(drills.first()).toBeVisible({ timeout: 15_000 });

  // Paso 2 → 3: /pricing → /signup, solo la primera persona. Es el único enlace del segundo paso.
  const step2 = result.getByTestId('an-paths-step').nth(1);
  await step2.getByTestId('an-path-drill').click();
  await expect(page).toHaveURL(/\/app\/pulse\/persons\?ids=[^&]+&from=paths/, { timeout: 15_000 });
  const ids = new URL(page.url()).searchParams.get('ids')!.split(',');
  expect(ids).toHaveLength(1);

  // Paso 1 → 2: / → /pricing, las dos personas.
  await page.goBack();
  await expect(drills.first()).toBeVisible({ timeout: 15_000 });
  await result.getByTestId('an-paths-step').first().getByTestId('an-path-drill').first().focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/from=paths/, { timeout: 15_000 });
  expect(new URL(page.url()).searchParams.get('ids')!.split(',')).toHaveLength(2);

  // Un camino entero de la tabla: / → /pricing → /signup es de una sola persona.
  await page.goBack();
  const rows = result.getByRole('table').getByRole('row');
  await expect(rows.filter({ has: page.getByTestId('an-top-path-drill') })).toHaveCount(2, { timeout: 15_000 });
  const ones = rows.filter({ hasText: '/signup' });
  await ones.getByTestId('an-top-path-drill').click();
  await expect(page).toHaveURL(/from=path(&|$)/, { timeout: 15_000 });
  expect(new URL(page.url()).searchParams.get('ids')!.split(',')).toEqual(ids);
});
