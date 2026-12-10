import { readFileSync } from 'fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * Pulse: "Exportar PNG" en el editor de un insight. Baja un PNG de verdad (firma
 * y cabecera IHDR) con el nombre del insight, al doble del ancho del resultado,
 * para una tendencia y para un embudo (HTML, no SVG).
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.ANALYTICS_SHOTS_DIR;
const HOUR = 3_600_000;

test.describe.configure({ mode: 'serial' });

let projectId = '';

test.beforeAll(async ({ request }) => {
  const res = await request.post('/api/analytics/projects', { data: { name: `Png ${uid()}` } });
  const { project } = (await res.json()) as { project: { id: string; publicKey: string } };
  projectId = project.id;
  for (const [event, who] of [['signup', 'ana'], ['signup', 'bob'], ['paid', 'ana']]) {
    const r = await request.post('/api/ingest/e', {
      headers: { origin: 'http://shop.test' },
      data: { api_key: project.publicKey, event, distinct_id: who, properties: {}, timestamp: new Date(Date.now() - HOUR).toISOString() },
    });
    expect(r.status()).toBe(200);
  }
});

async function exportAndRead(page: Page) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('an-export-png').click()]);
  const buf = readFileSync((await download.path())!);
  // Firma PNG y ancho/alto de la cabecera IHDR.
  expect(buf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { name: download.suggestedFilename(), width, height, size: buf.length };
}

test('exporta como PNG una tendencia guardada y un embudo nuevo', async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: 'zs_analytics_project', value: projectId, url: baseURL! }]);
  const result = page.getByTestId('an-result');

  // Tendencia: se guarda con nombre y se exporta.
  const res = await page.request.post('/api/analytics/insights', {
    data: { projectId, name: 'Signups png', query: { kind: 'trends', series: [{ event: 'signup', math: 'total', filters: [] }], interval: 'day', dateRange: { from: '-7d' }, breakdown: null, compare: false, filters: [], cohortId: null, display: 'line', formula: null } },
  });
  expect(res.ok()).toBe(true);
  const { insight } = (await res.json()) as { insight: { id: string } };
  await page.goto(`/en/app/pulse/insights/${insight.id}`, { waitUntil: 'networkidle' });
  await expect(result.getByRole('img').first()).toBeVisible({ timeout: 60_000 });
  const box = (await result.boundingBox())!;
  const trend = await exportAndRead(page);
  expect(trend.name).toBe('Signups-png.png');
  // Al doble, con el margen del título: más ancha que el resultado.
  expect(trend.width).toBeGreaterThanOrEqual(Math.floor(box.width) * 2);
  expect(trend.height).toBeGreaterThan(200);
  expect(trend.size).toBeGreaterThan(5_000);
  await expect(page.getByTestId('an-export-png')).toBeEnabled();
  await expect(result.getByRole('alert')).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/insight-png-trend.png`, fullPage: true });

  // Embudo nuevo, sin guardar: también exporta.
  await page.goto('/en/app/pulse/insights/new?kind=funnel', { waitUntil: 'networkidle' });
  await expect(result.locator('*').first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('an-export-png')).toBeVisible({ timeout: 60_000 });
  const funnel = await exportAndRead(page);
  expect(funnel.name).toMatch(/\.png$/);
  expect(funnel.width).toBeGreaterThan(100);
  expect(funnel.height).toBeGreaterThan(50);
  await expect(result.getByRole('alert')).toHaveCount(0);
});
