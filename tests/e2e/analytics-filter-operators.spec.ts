import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Operadores de filtro de Pulse: empieza con, termina con, mayor o igual,
 * menor o igual, entre y no entre. En un insight (consulta SQL) y en un
 * feature flag (evaluación en memoria). Los números salen de los eventos de abajo.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.ANALYTICS_SHOTS_DIR;
const HOUR = 3_600_000;

test.describe.configure({ mode: 'serial' });

let projectId = '';
let publicKey = '';

async function send(request: APIRequestContext, event: string, who: string, properties: Record<string, unknown> = {}) {
  const res = await request.post('/api/ingest/e', {
    headers: { origin: 'http://shop.test' },
    data: { api_key: publicKey, event, distinct_id: who, properties, timestamp: new Date(Date.now() - HOUR).toISOString() },
  });
  expect(res.status()).toBe(200);
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

test.beforeAll(async ({ request }) => {
  const res = await request.post('/api/analytics/projects', { data: { name: `Operators ${uid()}` } });
  const { project } = (await res.json()) as { project: { id: string; publicKey: string } };
  projectId = project.id;
  publicKey = project.publicKey;
  await send(request, 'purchase', 'ana', { amount: 5, sku: 'pro-monthly' });
  await send(request, 'purchase', 'bob', { amount: 10, sku: 'pro-yearly' });
  await send(request, 'purchase', 'carla', { amount: 25, sku: 'team-monthly' });
  await send(request, 'purchase', 'dan', { amount: 40, sku: 'team-yearly' });
  await send(request, 'purchase', 'eva', { sku: 'gift' });
  await send(request, '$identify', 'ana', { $set: { seats: 3 } });
  await send(request, '$identify', 'bob', { $set: { seats: 12 } });
  await send(request, '$identify', 'carla', { $set: { seats: 80 } });
});

const result = (page: Page) => page.getByTestId('an-result');
const totalCell = (page: Page) => result(page).locator('tbody tr').first().locator('td.num').first();

test('insight: entre, no entre, mayor o igual y empieza con cambian el total', async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: 'zs_analytics_project', value: projectId, url: baseURL! }]);
  await page.goto('/en/app/pulse/insights/new', { waitUntil: 'networkidle' });
  // El editor puede hidratarse después del primer fill: se repite hasta ver el resultado de "purchase".
  await expect(async () => {
    await page.getByLabel('Event', { exact: true }).first().fill('purchase');
    await expect(totalCell(page)).toHaveText('5', { timeout: 5_000 });
  }).toPass({ timeout: 60_000 });

  const filter = page.getByRole('group', { name: 'Filter 1' }).first();
  await page.getByRole('button', { name: '+ Filter' }).first().click();
  await filter.getByLabel('Property', { exact: true }).fill('amount');

  // Entre 10 y 30: bob y carla. Los extremos al revés dan lo mismo.
  await filter.getByLabel('Operator').selectOption('between');
  await expect(filter.getByLabel('Value')).toHaveCount(0);
  await filter.getByLabel('Minimum').fill('30');
  await filter.getByLabel('Maximum').fill('10');
  await expect(totalCell(page)).toHaveText('2', { timeout: 30_000 });
  await shot(page, 'insight-between');

  // No entre: ana y dan (eva no tiene amount y no cuenta).
  await filter.getByLabel('Operator').selectOption('not_between');
  await expect(filter.getByLabel('Minimum')).toHaveValue('30');
  await expect(totalCell(page)).toHaveText('2', { timeout: 15_000 });
  await filter.getByLabel('Minimum').fill('6');
  await expect(totalCell(page)).toHaveText('2', { timeout: 15_000 });
  await filter.getByLabel('Maximum').fill('50');
  await expect(totalCell(page)).toHaveText('1', { timeout: 15_000 });

  // Un mínimo que no es número se marca y el filtro no deja pasar nada.
  await filter.getByLabel('Minimum').fill('abc');
  await expect(filter.getByLabel('Minimum')).toHaveAttribute('aria-invalid', 'true');

  // Mayor o igual a 10: bob, carla y dan. Al volver a un operador de un valor, el campo arranca vacío.
  await filter.getByLabel('Operator').selectOption('gte');
  await expect(filter.getByLabel('Value')).toHaveValue('');
  await filter.getByLabel('Value').fill('10');
  await expect(totalCell(page)).toHaveText('3', { timeout: 15_000 });

  // Empieza con y termina con, sobre otra propiedad.
  await filter.getByLabel('Property', { exact: true }).fill('sku');
  await filter.getByLabel('Operator').selectOption('starts_with');
  await filter.getByLabel('Value').fill('PRO-');
  await expect(totalCell(page)).toHaveText('2', { timeout: 15_000 });
  await filter.getByLabel('Operator').selectOption('ends_with');
  await filter.getByLabel('Value').fill('-yearly');
  await expect(totalCell(page)).toHaveText('2', { timeout: 15_000 });
});

test('flag: entre sobre una propiedad de la persona, guardado y probado', async ({ page, request, baseURL }) => {
  await page.context().addCookies([{ name: 'zs_analytics_project', value: projectId, url: baseURL! }]);
  const key = `seats-${uid()}`;
  const { flag } = await (await request.post('/api/analytics/flags', { data: { projectId, key } })).json();
  await page.goto(`/en/app/pulse/flags/${flag.id}`, { waitUntil: 'networkidle' });
  const group = page.getByTestId('an-flag-group');
  await group.getByRole('button', { name: '+ Filter' }).click();
  await group.getByLabel('Property', { exact: true }).fill('seats');
  await group.getByLabel('Operator').selectOption('between');
  await group.getByLabel('Minimum').fill('10');
  await group.getByLabel('Maximum').fill('50');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status').first()).toContainText('Flag saved');

  // Después de recargar sigue el rango guardado.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(group.getByLabel('Operator')).toHaveValue('between');
  await expect(group.getByLabel('Minimum')).toHaveValue('10');
  await expect(group.getByLabel('Maximum')).toHaveValue('50');
  await shot(page, 'flag-between');

  const testFlag = async (who: string) => {
    await page.getByLabel('Distinct ID to test').fill(who);
    await page.getByRole('button', { name: 'Test', exact: true }).click();
    return page.getByTestId('an-flag-test');
  };
  await expect(await testFlag('bob')).toContainText('true');
  await expect(await testFlag('carla')).toContainText('false');
  await expect(await testFlag('ana')).toContainText('false');
  await request.delete(`/api/analytics/flags/${flag.id}`);
});
