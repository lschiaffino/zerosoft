import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Pulse: "Prenderlo en los insights nuevos" en Ajustes > gente interna. Con el
 * ajuste, un insight nuevo arranca excluyendo a la gente interna (y el total
 * ya no la cuenta); sin el ajuste arranca apagado. Los insights guardados no cambian.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.ANALYTICS_SHOTS_DIR;
const HOUR = 3_600_000;

test.describe.configure({ mode: 'serial' });

let projectId = '';
let publicKey = '';

async function send(request: APIRequestContext, event: string, who: string) {
  const res = await request.post('/api/ingest/e', {
    headers: { origin: 'http://shop.test' },
    data: { api_key: publicKey, event, distinct_id: who, properties: {}, timestamp: new Date(Date.now() - HOUR).toISOString() },
  });
  expect(res.status()).toBe(200);
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

test.beforeAll(async ({ request }) => {
  const res = await request.post('/api/analytics/projects', { data: { name: `Internal ${uid()}` } });
  const { project } = (await res.json()) as { project: { id: string; publicKey: string } };
  projectId = project.id;
  publicKey = project.publicKey;
  const patch = await request.patch(`/api/analytics/projects/${projectId}`, {
    data: { testFilters: [{ key: 'distinct_id', op: 'neq', value: 'staff', type: 'event' }] },
  });
  expect(patch.status()).toBe(200);
  await send(request, 'checkout', 'staff');
  await send(request, 'checkout', 'customer');
});

const totalCell = (page: Page) => page.getByTestId('an-result').locator('tbody tr').first().locator('td.num').first();

async function openNewInsight(page: Page) {
  await page.goto('/en/app/pulse/insights/new', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('an-exclude-internal')).toBeEnabled();
}

test('el ajuste del proyecto prende la exclusión en los insights nuevos', async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: 'zs_analytics_project', value: projectId, url: baseURL! }]);

  // Sin el ajuste: arranca apagado y cuenta a todos.
  await openNewInsight(page);
  await expect(page.getByTestId('an-exclude-internal')).not.toBeChecked();

  // Se prende en Ajustes y se guarda.
  await page.goto('/en/app/pulse/settings#an-internal', { waitUntil: 'networkidle' });
  const section = page.locator('#an-internal');
  const box = section.getByTestId('an-internal-default');
  await expect(box).not.toBeChecked();
  await box.check();
  const saved = page.waitForResponse((r) => r.url().includes(`/api/analytics/projects/${projectId}`) && r.request().method() === 'PATCH');
  await section.getByRole('button').last().click();
  expect((await saved).status()).toBe(200);
  await expect(section.getByRole('status')).toBeVisible();
  await shot(page, 'internal-default-settings');

  // Tras recargar, sigue prendido.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('#an-internal').getByTestId('an-internal-default')).toBeChecked();

  // Un insight nuevo arranca excluyendo a la gente interna: el total no cuenta a "staff".
  await openNewInsight(page);
  await expect(page.getByTestId('an-exclude-internal')).toBeChecked();
  await expect(async () => {
    await page.getByLabel('Event', { exact: true }).first().fill('checkout');
    await expect(totalCell(page)).toHaveText('1', { timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
  await shot(page, 'internal-default-insight');

  // Se puede apagar en el insight y vuelve a contar a todos.
  await page.getByTestId('an-exclude-internal').uncheck();
  await expect(totalCell(page)).toHaveText('2', { timeout: 30_000 });

  // También en las otras clases de insight (embudo).
  await page.getByRole('tab').nth(1).click();
  await expect(page.getByTestId('an-exclude-internal')).toBeChecked();
});
