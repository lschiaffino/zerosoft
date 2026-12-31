import { expect, test, type APIRequestContext } from '@playwright/test';

/**
 * Pulse: una cohorte armada con otras ("está en" / "no está en"), como las
 * cohortes anidadas de PostHog. Tres personas se registran y una compra: la
 * cohorte "se registró y no compró" tiene 2. Una cohorte no puede incluirse a
 * sí misma a través de otra: el editor lo avisa y no guarda.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const HOUR = 3_600_000;

test.describe.configure({ mode: 'serial' });

let projectId = '';
let publicKey = '';
const ids: Record<'signups' | 'buyers' | 'nested', string> = { signups: '', buyers: '', nested: '' };

async function send(request: APIRequestContext, event: string, who: string) {
  const res = await request.post('/api/ingest/e', {
    headers: { origin: 'http://shop.test' },
    data: { api_key: publicKey, event, distinct_id: who, properties: { $pathname: '/' }, timestamp: new Date(Date.now() - HOUR).toISOString() },
  });
  expect(res.status()).toBe(200);
}

async function cohort(request: APIRequestContext, name: string, definition: unknown): Promise<string> {
  const res = await request.post('/api/analytics/cohorts', { data: { projectId, name: `${name} ${uid()}`, definition } });
  expect(res.status()).toBe(201);
  return ((await res.json()) as { cohort: { id: string } }).cohort.id;
}

async function count(request: APIRequestContext, id: string): Promise<number> {
  const res = await request.get(`/api/analytics/cohorts/${id}`);
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { count: number }).count;
}

test.beforeAll(async ({ request }) => {
  const res = await request.post('/api/analytics/projects', { data: { name: `Cohort nesting ${uid()}` } });
  const { project } = (await res.json()) as { project: { id: string; publicKey: string } };
  projectId = project.id;
  publicKey = project.publicKey;
  for (const who of ['ana', 'bob', 'carla']) await send(request, 'signed_up', who);
  await send(request, 'purchased', 'ana');
  ids.signups = await cohort(request, 'Signed up', { behavior: { event: 'signed_up', days: 30, minCount: 1 } });
  ids.buyers = await cohort(request, 'Bought', { behavior: { event: 'purchased', days: 30, minCount: 1 } });
  ids.nested = await cohort(request, 'Signed up, no purchase', { type: 'dynamic', groups: [{ properties: [], behaviors: [] }] });
});

test('el editor arma una cohorte con "está en" y "no está en" otras', async ({ page, baseURL, request }) => {
  await page.context().addCookies([{ name: 'zs_analytics_project', value: projectId, url: baseURL! }]);
  await page.goto(`/en/app/pulse/cohorts?open=${ids.nested}`);
  const editor = page.getByTestId('an-cohort-editor');
  await expect(editor).toBeVisible({ timeout: 60_000 });

  const add = editor.getByTestId('an-cohort-ref-add');
  await add.click();
  await add.click();
  const refs = editor.getByTestId('an-cohort-ref');
  await expect(refs).toHaveCount(2);
  // Cada fila nueva arranca con una cohorte que el grupo todavía no usa.
  await refs.nth(0).getByTestId('an-cohort-ref-pick').selectOption(ids.signups);
  await refs.nth(1).getByTestId('an-cohort-ref-pick').selectOption(ids.buyers);
  await refs.nth(1).getByTestId('an-cohort-ref-op').selectOption('no');

  const saved = page.waitForResponse((r) => r.url().includes(`/api/analytics/cohorts/${ids.nested}`) && r.request().method() === 'PATCH');
  await editor.getByTestId('an-cohort-save').click();
  expect((await saved).status()).toBe(200);
  await expect(editor.getByRole('status').first()).toBeVisible();
  expect(await count(request, ids.nested)).toBe(2);

  // Al recargar, las dos condiciones siguen ahí.
  await page.reload();
  await expect(page.getByTestId('an-cohort-ref')).toHaveCount(2);
  await expect(page.getByTestId('an-cohort-ref').nth(1).getByTestId('an-cohort-ref-op')).toHaveValue('no');
});

test('una cohorte no puede incluirse a sí misma a través de otra', async ({ page, baseURL, request }) => {
  await page.context().addCookies([{ name: 'zs_analytics_project', value: projectId, url: baseURL! }]);
  await page.goto(`/en/app/pulse/cohorts?open=${ids.signups}`);
  const editor = page.getByTestId('an-cohort-editor');
  await expect(editor).toBeVisible({ timeout: 60_000 });
  await editor.getByTestId('an-cohort-ref-add').click();
  await editor.getByTestId('an-cohort-ref-pick').selectOption(ids.nested);
  const saved = page.waitForResponse((r) => r.url().includes(`/api/analytics/cohorts/${ids.signups}`) && r.request().method() === 'PATCH');
  await editor.getByTestId('an-cohort-save').click();
  const res = await saved;
  expect(res.status()).toBe(400);
  expect(((await res.json()) as { error: string }).error).toBe('cohort_cycle');
  await expect(editor.getByRole('alert')).toBeVisible();
  // No se guardó: sigue contando a las tres personas que se registraron.
  expect(await count(request, ids.signups)).toBe(3);
});

test('la API rechaza una cohorte de adentro que no es del proyecto', async ({ request }) => {
  const res = await request.post('/api/analytics/cohorts', {
    data: { projectId, name: `Bad ${uid()}`, definition: { groups: [{ cohorts: [{ cohortId: 'ac_doesnotexist' }] }] } },
  });
  expect(res.status()).toBe(400);
  expect(((await res.json()) as { error: string }).error).toBe('cohort_not_found');
});
