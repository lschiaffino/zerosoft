import { expect, test, type APIRequestContext, type APIResponse } from '@playwright/test';

/**
 * Labels de project por team (como Linear): en un project se ofrecen los
 * labels del workspace y los de su team líder; los de otro team no. La lista
 * de projects filtra y agrupa por label. Todo por rol, testid y lo que
 * devuelve la API. Borra lo que crea.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

type Plan = { id: string; labels: Array<{ id: string }> };
const planLabels = async (request: APIRequestContext, id: string) =>
  (await ok<{ plan: Plan }>(request.get(`/api/track/plans/${id}`))).plan.labels.map((l) => l.id).sort();

test('Labels de project por team: el selector ofrece los del workspace y los del team líder; la lista filtra y agrupa', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const eng = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `PL eng ${uid()}` } }));
  const web = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `PL web ${uid()}` } }));
  const wsLabel = await ok<{ id: string; name: string }>(request.post('/api/track/labels', { data: { name: `PL growth ${uid()}` } }));
  const engLabel = await ok<{ id: string; name: string }>(request.post('/api/track/labels', { data: { name: `PL backend ${uid()}`, projectId: eng.id } }));
  const webLabel = await ok<{ id: string; name: string }>(request.post('/api/track/labels', { data: { name: `PL site ${uid()}`, projectId: web.id } }));
  const a = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `PL alpha ${uid()}`, leadTeamId: eng.id } }));
  const b = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `PL beta ${uid()}`, labelIds: [wsLabel.id] } }));
  try {
    // 1) Página del project: el selector de labels tiene los del workspace y los de Eng, no los de Web.
    await page.goto(`/en/app/track/projects/${a.id}`, { waitUntil: 'networkidle' });
    await page.getByTestId('tp-prop-labels').click();
    const menu = page.getByTestId('tp-prop-labels-menu');
    await expect(menu).toBeVisible();
    await page.keyboard.type(engLabel.name);
    await expect(menu.getByRole('option')).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect.poll(() => planLabels(request, a.id)).toEqual([engLabel.id]);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await page.getByTestId('tp-prop-labels').click();
    await expect(menu).toBeVisible();
    await page.keyboard.type(webLabel.name);
    // El de Web no está: lo único que queda es la fila de crear.
    await expect(menu.locator('[role="option"].track-keypicker-create')).toHaveCount(1);
    await expect(menu.locator('[role="option"]:not(.track-keypicker-create)')).toHaveCount(0);
    await page.keyboard.press('Escape');
    // Por la API tampoco entra.
    await ok(request.patch(`/api/track/plans/${a.id}`, { data: { labelIds: [engLabel.id, webLabel.id, wsLabel.id] } }));
    expect(await planLabels(request, a.id)).toEqual([engLabel.id, wsLabel.id].sort());

    // 2) Lista: filtro por label (en la URL) y agrupar por label.
    await page.goto('/en/app/track/projects', { waitUntil: 'networkidle' });
    const rowA = page.locator(`[data-testid="tp-plan-row"][data-plan-id="${a.id}"]`);
    const rowB = page.locator(`[data-testid="tp-plan-row"][data-plan-id="${b.id}"]`);
    await expect(rowA).toBeVisible();
    await expect(rowB).toBeVisible();
    await page.getByTestId('tp-filter-label').click();
    await expect(page.getByTestId('tp-filter-label-menu')).toBeVisible();
    await page.keyboard.type(engLabel.name);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`label=${engLabel.id}`));
    await expect(rowA).toBeVisible();
    await expect(rowB).toHaveCount(0);
    await page.goto('/en/app/track/projects?group=label', { waitUntil: 'networkidle' });
    const group = (key: string) => page.locator(`[data-testid="tp-plan-group"][data-group-key="${key}"]`);
    await expect(group(engLabel.id).locator(`[data-plan-id="${a.id}"]`)).toBeVisible();
    await expect(group(wsLabel.id).locator(`[data-plan-id="${a.id}"]`)).toBeVisible();
    await expect(group(wsLabel.id).locator(`[data-plan-id="${b.id}"]`)).toBeVisible();
    await expect(group(engLabel.id).locator(`[data-plan-id="${b.id}"]`)).toHaveCount(0);

    // 3) Otro team líder: el label de Eng se va, el del workspace queda.
    await ok(request.patch(`/api/track/plans/${a.id}`, { data: { leadTeamId: web.id } }));
    expect(await planLabels(request, a.id)).toEqual([wsLabel.id]);

    // Sin scroll lateral a 390.
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  } finally {
    await request.delete(`/api/track/plans/${a.id}`);
    await request.delete(`/api/track/plans/${b.id}`);
    for (const l of [wsLabel, engLabel, webLabel]) await request.delete(`/api/track/labels/${l.id}`);
  }
});
