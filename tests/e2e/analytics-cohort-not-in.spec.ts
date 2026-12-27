import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Pulse: un insight filtrado a la gente que está fuera de una cohorte, como el
 * "not in" de los filtros de cohorte de PostHog. Cinco personas miran una página
 * y dos de ellas se registraron (la cohorte): en la cohorte son 2, fuera de ella 3.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.ANALYTICS_SHOTS_DIR;
const HOUR = 3_600_000;

test.describe.configure({ mode: 'serial' });

let projectId = '';
let publicKey = '';
let cohortId = '';

async function send(request: APIRequestContext, event: string, who: string) {
  const res = await request.post('/api/ingest/e', {
    headers: { origin: 'http://shop.test' },
    data: { api_key: publicKey, event, distinct_id: who, properties: { $pathname: '/' }, timestamp: new Date(Date.now() - HOUR).toISOString() },
  });
  expect(res.status()).toBe(200);
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

test.beforeAll(async ({ request }) => {
  const res = await request.post('/api/analytics/projects', { data: { name: `Cohort not in ${uid()}` } });
  const { project } = (await res.json()) as { project: { id: string; publicKey: string } };
  projectId = project.id;
  publicKey = project.publicKey;
  for (const who of ['ana', 'bob', 'carla', 'dan', 'eva']) await send(request, '$pageview', who);
  await send(request, 'signed_up', 'ana');
  await send(request, 'signed_up', 'bob');
  const c = await request.post('/api/analytics/cohorts', {
    data: { projectId, name: `Signed up ${uid()}`, definition: { properties: [], behavior: { event: 'signed_up', days: 30, minCount: 1 } } },
  });
  expect(c.ok()).toBe(true);
  cohortId = ((await c.json()) as { cohort: { id: string } }).cohort.id;
});

const totalCell = (page: Page) => page.getByTestId('an-result').locator('tbody tr').first().locator('td.num').first();

test('insight: en la cohorte, fuera de ella y sin cohorte', async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: 'zs_analytics_project', value: projectId, url: baseURL! }]);
  await page.goto('/en/app/pulse/insights/new', { waitUntil: 'networkidle' });
  await expect(totalCell(page)).toHaveText('5', { timeout: 60_000 });

  // Los filtros de todas las series están plegados: se abren desde su summary.
  const cohort = page.getByTestId('an-cohort');
  await page.locator('details', { has: cohort }).locator('summary').click();
  await expect(page.getByTestId('an-cohort-op')).toHaveCount(0);

  await cohort.selectOption(cohortId);
  const op = page.getByTestId('an-cohort-op');
  await expect(op).toHaveValue('in');
  await expect(totalCell(page)).toHaveText('2', { timeout: 30_000 });

  await op.selectOption('not_in');
  await expect(totalCell(page)).toHaveText('3', { timeout: 30_000 });
  await shot(page, 'cohort-not-in');

  // Quitar la cohorte vuelve a contar a todos y esconde la condición.
  await cohort.selectOption('');
  await expect(op).toHaveCount(0);
  await expect(totalCell(page)).toHaveText('5', { timeout: 30_000 });

  // Al volver a elegirla arranca otra vez en "en".
  await cohort.selectOption(cohortId);
  await expect(page.getByTestId('an-cohort-op')).toHaveValue('in');
  await expect(totalCell(page)).toHaveText('2', { timeout: 30_000 });
});

test('la API guarda y respeta el "fuera de"', async ({ request }) => {
  const query = { kind: 'trends', series: [{ event: '$pageview' }], dateRange: { from: '-7d' }, cohortId, cohortNegate: true };
  const res = await request.post('/api/analytics/insights', { data: { projectId, name: `Not in ${uid()}`, query } });
  expect(res.ok()).toBe(true);
  const { insight } = (await res.json()) as { insight: { id: string; query: { cohortNegate?: boolean } } };
  expect(insight.query.cohortNegate).toBe(true);
});
