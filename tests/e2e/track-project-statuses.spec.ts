import { expect, test, type APIRequestContext, type APIResponse } from '@playwright/test';

/**
 * Estados de project propios y team líder (como Linear): un admin crea un
 * estado en Ajustes › Estados de project, se lo pone a un project desde la
 * lista, elige el team líder en la página del project y la lista filtra por
 * team líder. Todo por rol, testid y lo que devuelve la API (nada de textos
 * fijos de la interfaz). Deja todo como estaba: archiva el estado y borra lo creado.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

async function team(request: APIRequestContext, label: string) {
  const name = `${label} ${uid()}`;
  const p = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name } }));
  return { id: p.id, name };
}

type Plan = { id: string; status: string; lead_team_id: string | null; status_def: { id: string; category: string } | null };
const getPlan = async (request: APIRequestContext, id: string) => (await ok<{ plan: Plan }>(request.get(`/api/track/plans/${id}`))).plan;

test('Estados de project: crear uno propio, ponérselo a un project y filtrar por team líder', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const statusName = `Ready ${uid()}`;
  const eng = await team(request, 'PS eng');
  const web = await team(request, 'PS web');
  const a = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `PS alpha ${uid()}`, status: 'backlog', teamIds: [eng.id] } }));
  const b = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `PS beta ${uid()}`, status: 'backlog', leadTeamId: web.id } }));
  // La ruta del project se compila una vez antes (en next dev la primera tarda).
  expect((await getPlan(request, a.id)).status).toBe('backlog');
  let statusId = '';
  try {
    // 1) Ajustes: crear el estado en la categoría Planned.
    await page.goto('/en/app/track/settings?tab=project-statuses', { waitUntil: 'networkidle' });
    const settings = page.getByTestId('tp-statuses-settings');
    await expect(settings.getByTestId('tp-statuses-cat-planned')).toBeVisible();
    await settings.getByTestId('tp-status-new-name').fill(statusName);
    await settings.getByTestId('tp-status-new-category').selectOption('planned');
    const created = page.waitForResponse((r) => r.url().endsWith('/api/track/plan-statuses') && r.request().method() === 'POST');
    await settings.getByTestId('tp-status-add-submit').click();
    const res = await created;
    expect(res.status()).toBe(201);
    statusId = ((await res.json()) as { id: string }).id;
    await expect(settings.getByTestId('tp-statuses-cat-planned').locator(`[data-status-id="${statusId}"]`)).toBeVisible();
    await expect(settings.getByTestId('tp-status-new-name')).toHaveValue('');

    // 2) Lista de projects: el estado nuevo desde la celda de estado de la fila.
    await page.goto('/en/app/track/projects', { waitUntil: 'networkidle' });
    const rowA = page.locator(`[data-testid="tp-plan-row"][data-plan-id="${a.id}"]`);
    const rowB = page.locator(`[data-testid="tp-plan-row"][data-plan-id="${b.id}"]`);
    await expect(rowA).toBeVisible();
    await rowA.getByTestId('tp-row-status').click();
    const statusMenu = page.getByTestId('tp-row-status-menu');
    await expect(statusMenu).toBeVisible();
    await page.keyboard.type(statusName);
    await expect(statusMenu.getByRole('option')).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await getPlan(request, a.id)).status_def?.id).toBe(statusId);
    expect((await getPlan(request, a.id)).status).toBe('planned');
    // Agrupada por estado, la fila queda en el grupo de ese estado sin recargar.
    await expect(page.locator(`[data-testid="tp-plan-group"][data-group-key="${statusId}"]`).locator(`[data-plan-id="${a.id}"]`)).toBeVisible();

    // 3) Página del project: team líder.
    await page.goto(`/en/app/track/projects/${a.id}`, { waitUntil: 'networkidle' });
    await page.getByTestId('tp-prop-lead-team').click();
    await expect(page.getByTestId('tp-prop-lead-team-menu')).toBeVisible();
    await page.keyboard.type(eng.name);
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await getPlan(request, a.id)).lead_team_id).toBe(eng.id);
    // Sigue con el estado elegido: Eng usa los del workspace.
    expect((await getPlan(request, a.id)).status_def?.id).toBe(statusId);

    // 4) Lista: filtro por team líder (en la URL) y agrupar por team líder.
    await page.goto('/en/app/track/projects', { waitUntil: 'networkidle' });
    await expect(rowA).toBeVisible();
    await expect(rowB).toBeVisible();
    await page.getByTestId('tp-filter-lead-team').click();
    await expect(page.getByTestId('tp-filter-lead-team-menu')).toBeVisible();
    await page.keyboard.type(eng.name);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`leadTeam=${eng.id}`));
    await expect(rowA).toBeVisible();
    await expect(rowB).toHaveCount(0);
    await page.goto('/en/app/track/projects?group=leadTeam', { waitUntil: 'networkidle' });
    await expect(page.locator(`[data-testid="tp-plan-group"][data-group-key="${eng.id}"]`).locator(`[data-plan-id="${a.id}"]`)).toBeVisible();
    await expect(page.locator(`[data-testid="tp-plan-group"][data-group-key="${web.id}"]`).locator(`[data-plan-id="${b.id}"]`)).toBeVisible();
    // Sin scroll lateral a 390.
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  } finally {
    if (statusId) await request.patch(`/api/track/plan-statuses/${statusId}`, { data: { archived: true } });
    await request.delete(`/api/track/plans/${a.id}`);
    await request.delete(`/api/track/plans/${b.id}`);
  }
});
