import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Varios valores por filtro en Pulse: "es igual a" cualquiera de una lista y
 * "no es igual a" ninguno. Enter suma el valor como ficha, la ficha se quita
 * con su botón o con Backspace, y la lista se guarda en un feature flag.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.ANALYTICS_SHOTS_DIR;

test.describe.configure({ mode: 'serial' });

let projectId = '';
let publicKey = '';

async function send(request: APIRequestContext, event: string, who: string, properties: Record<string, unknown> = {}) {
  const res = await request.post('/api/ingest/e', {
    headers: { origin: 'http://shop.test' },
    data: { api_key: publicKey, event, distinct_id: who, properties, timestamp: new Date(Date.now() - 3_600_000).toISOString() },
  });
  expect(res.status()).toBe(200);
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

test.beforeAll(async ({ request }) => {
  const res = await request.post('/api/analytics/projects', { data: { name: `Multi ${uid()}` } });
  const { project } = (await res.json()) as { project: { id: string; publicKey: string } };
  projectId = project.id;
  publicKey = project.publicKey;
  await send(request, 'signup', 'ana', { plan: 'free' });
  await send(request, 'signup', 'bob', { plan: 'pro' });
  await send(request, 'signup', 'carla', { plan: 'team' });
  await send(request, 'signup', 'dan', { plan: 'enterprise' });
  await send(request, '$identify', 'bob', { $set: { plan: 'pro' } });
  await send(request, '$identify', 'carla', { $set: { plan: 'team' } });
  await send(request, '$identify', 'dan', { $set: { plan: 'enterprise' } });
});

const totalCell = (page: Page) => page.getByTestId('an-result').locator('tbody tr').first().locator('td.num').first();

test('insight: igual a cualquiera de varios valores y distinto de todos', async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: 'zs_analytics_project', value: projectId, url: baseURL! }]);
  await page.goto('/en/app/pulse/insights/new', { waitUntil: 'networkidle' });
  // El editor puede hidratarse después del primer fill: se repite hasta ver el resultado de "signup".
  await expect(async () => {
    await page.getByLabel('Event', { exact: true }).first().fill('signup');
    await expect(totalCell(page)).toHaveText('4', { timeout: 5_000 });
  }).toPass({ timeout: 60_000 });

  await page.getByRole('button', { name: '+ Filter' }).first().click();
  const filter = page.getByRole('group', { name: 'Filter 1' }).first();
  await filter.getByLabel('Property', { exact: true }).fill('plan');

  // Lo que se escribe ya filtra; Enter lo deja como ficha y el campo queda para otro.
  await filter.getByLabel('Value', { exact: true }).fill('pro');
  await expect(totalCell(page)).toHaveText('1', { timeout: 30_000 });
  await filter.getByLabel('Value', { exact: true }).press('Enter');
  await expect(filter.getByRole('button', { name: 'Remove value pro' })).toBeVisible();
  await filter.getByLabel('Another value').fill('TEAM');
  await filter.getByLabel('Another value').press('Enter');
  await expect(totalCell(page)).toHaveText('2', { timeout: 15_000 });
  await shot(page, 'insight-multi');

  // Distinto de todos: ana y dan.
  await filter.getByLabel('Operator').selectOption('neq');
  await expect(filter.getByRole('group', { name: 'Values' }).getByRole('button')).toHaveCount(2);
  await expect(totalCell(page)).toHaveText('2', { timeout: 15_000 });

  // Backspace con el campo vacío quita la última; el botón de la ficha, esa.
  await filter.getByLabel('Another value').press('Backspace');
  await expect(filter.getByRole('button', { name: 'Remove value TEAM' })).toHaveCount(0);
  await expect(totalCell(page)).toHaveText('3', { timeout: 15_000 });
  await filter.getByRole('button', { name: 'Remove value pro' }).click();
  await expect(filter.getByLabel('Value', { exact: true })).toBeFocused();
  await expect(totalCell(page)).toHaveText('4', { timeout: 15_000 });

  // Pegar una lista con un valor por línea suma una ficha por línea: distinto de free y enterprise deja a bob y carla.
  await filter.getByLabel('Value', { exact: true }).evaluate((el) => {
    const data = new DataTransfer();
    data.setData('text', 'free\nenterprise\n');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(filter.getByRole('group', { name: 'Values' }).getByRole('button')).toHaveCount(2);
  await expect(totalCell(page)).toHaveText('2', { timeout: 15_000 });
});

test('flag: la lista de valores se guarda, vuelve al recargar y decide', async ({ page, request, baseURL }) => {
  await page.context().addCookies([{ name: 'zs_analytics_project', value: projectId, url: baseURL! }]);
  const { flag } = await (await request.post('/api/analytics/flags', { data: { projectId, key: `paid-${uid()}` } })).json();
  await page.goto(`/en/app/pulse/flags/${flag.id}`, { waitUntil: 'networkidle' });
  const group = page.getByTestId('an-flag-group');
  await group.getByRole('button', { name: '+ Filter' }).click();
  await group.getByLabel('Property', { exact: true }).fill('plan');
  await group.getByLabel('Value', { exact: true }).fill('pro');
  await group.getByLabel('Value', { exact: true }).press('Enter');
  await group.getByLabel('Another value').fill('enterprise');
  await group.getByLabel('Another value').press('Enter');
  // Enter con el campo de valor lleno suma la ficha y no guarda el formulario.
  await expect(page.getByRole('status')).toHaveCount(0);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status').first()).toContainText('Flag saved');

  await page.reload({ waitUntil: 'networkidle' });
  await expect(group.getByRole('group', { name: 'Values' }).getByRole('button')).toHaveCount(2);
  await expect(group.getByRole('button', { name: 'Remove value enterprise' })).toBeVisible();
  await shot(page, 'flag-multi');

  const testFlag = async (who: string) => {
    await page.getByLabel('Distinct ID to test').fill(who);
    await page.getByRole('button', { name: 'Test', exact: true }).click();
    return page.getByTestId('an-flag-test');
  };
  await expect(await testFlag('bob')).toContainText('true');
  await expect(await testFlag('carla')).toContainText('false');
  await expect(await testFlag('dan')).toContainText('true');
  await request.delete(`/api/analytics/flags/${flag.id}`);
});
