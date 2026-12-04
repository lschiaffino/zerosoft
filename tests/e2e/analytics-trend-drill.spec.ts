import fs from 'node:fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Quiénes están detrás de una tendencia en Pulse: el total de una serie y un
 * punto del gráfico abren la lista de personas, que se puede guardar como
 * cohorte. Con varias series, el punto ofrece elegir cuál.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.ANALYTICS_SHOTS_DIR;

test.describe.configure({ mode: 'serial' });

let projectId = '';
let publicKey = '';

async function send(request: APIRequestContext, event: string, who: string, properties: Record<string, unknown> = {}) {
  // Hace un instante: cae siempre en la última cubeta del gráfico.
  const res = await request.post('/api/ingest/e', {
    headers: { origin: 'http://shop.test' },
    data: { api_key: publicKey, event, distinct_id: who, properties, timestamp: new Date(Date.now() - 5_000).toISOString() },
  });
  expect(res.status()).toBe(200);
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

test.beforeAll(async ({ request }) => {
  const res = await request.post('/api/analytics/projects', { data: { name: `Drill ${uid()}` } });
  const { project } = (await res.json()) as { project: { id: string; publicKey: string } };
  projectId = project.id;
  publicKey = project.publicKey;
  await send(request, 'signup', 'ana', { plan: 'pro' });
  await send(request, 'signup', 'ana', { plan: 'pro' });
  await send(request, 'signup', 'bob', { plan: 'free' });
  await send(request, 'pageview', 'carla');
});

const rows = (page: Page) => page.locator('table tbody tr');

test('el total de una serie abre sus personas y se guardan como cohorte', async ({ page, request, baseURL }) => {
  const { insight } = await (
    await request.post('/api/analytics/insights', { data: { projectId, name: `Signups ${uid()}`, query: { kind: 'trends', series: [{ event: 'signup' }], dateRange: { from: '-7d' } } } })
  ).json();
  await page.context().addCookies([{ name: 'zs_analytics_project', value: projectId, url: baseURL! }]);
  await page.goto(`/en/app/pulse/insights/${insight.id}`, { waitUntil: 'networkidle' });

  const total = page.getByTestId('an-trend-total-drill');
  await expect(total).toHaveText('3', { timeout: 30_000 });
  await total.click();
  await expect(page).toHaveURL(/\/app\/pulse\/persons\?ids=.+&from=trends/, { timeout: 30_000 });
  await expect(rows(page)).toHaveCount(2);
  // Primero quien tiene más eventos.
  await expect(rows(page).first()).toContainText('ana');
  await shot(page, 'trend-drill-persons');

  // La lista entera baja como CSV, en el mismo orden.
  const download = page.waitForEvent('download');
  await page.getByTestId('an-persons-csv').click();
  const file = await (await download).path();
  const lines = fs.readFileSync(file, 'utf8').trim().split('\r\n');
  expect(lines).toHaveLength(3);
  expect(lines[1]).toContain('ana');

  const name = `Signed up ${uid()}`;
  await page.getByRole('button', { name: 'Save as cohort' }).click();
  await page.getByRole('dialog').getByLabel('Cohort name').fill(name);
  await page.getByRole('dialog').getByLabel('Cohort name').press('Enter');
  await expect(page).toHaveURL(/\/app\/pulse\/cohorts\?open=/, { timeout: 30_000 });
  const { cohorts } = await (await request.get(`/api/analytics/cohorts?project=${projectId}`)).json();
  expect((cohorts as Array<{ name: string }>).some((c) => c.name === name)).toBe(true);
});

test('un punto con dos series: se elige la serie, Esc cierra y abre sus personas', async ({ page, request, baseURL }) => {
  const { insight } = await (
    await request.post('/api/analytics/insights', {
      data: { projectId, name: `Two ${uid()}`, query: { kind: 'trends', series: [{ event: 'signup' }, { event: 'pageview' }], dateRange: { from: '-7d' }, display: 'bar' } },
    })
  ).json();
  await page.context().addCookies([{ name: 'zs_analytics_project', value: projectId, url: baseURL! }]);
  await page.goto(`/en/app/pulse/insights/${insight.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('an-trend-total-drill')).toHaveCount(2, { timeout: 30_000 });

  const lastPoint = page.getByTestId('an-chart-pick').last();
  await lastPoint.click();
  const panel = page.getByTestId('an-trend-drill');
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId('an-trend-drill-series')).toHaveCount(2);
  await expect(panel.getByTestId('an-trend-drill-series').first()).toBeFocused();
  await shot(page, 'trend-drill-panel');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);

  await lastPoint.click();
  await panel.getByTestId('an-trend-drill-series').nth(1).click();
  await expect(page).toHaveURL(/\/app\/pulse\/persons\?ids=.+&from=trends/, { timeout: 30_000 });
  await expect(rows(page)).toHaveCount(1);
});
