import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * My issues › Assigned abre en orden de foco (como Linear): lo urgente, lo que frena a otros, lo del cycle en
 * curso, el resto de lo activo y el backlog. Y en el teléfono la fila muestra prioridad e ID además del
 * estado y el título.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR;
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

type Status = { id: string; category: string };
type Issue = { id: string; identifier: string };

async function seed(request: APIRequestContext) {
  const tag = `foco${uid()}`;
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Focus ${uid()}` } }));
  const statuses = ((await (await request.get(`/api/track/projects/${team.id}/statuses`)).json()) as { rows: Status[] }).rows;
  const status = (c: string) => statuses.find((s) => s.category === c)!.id;
  const me = (await ok<{ me: string }>(request.get('/api/track/plans?meta=only'))).me;
  const cycle = await ok<{ id: string }>(request.post(`/api/track/projects/${team.id}/cycles`, { data: { name: 'Sprint foco', startAt: day(-3), endAt: day(10) } }));
  const issue = (title: string, extra: Record<string, unknown> = {}) =>
    ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `${title} ${tag}`, assigneeId: me, statusId: status('todo'), ...extra } }));
  const backlog = await issue('En backlog', { statusId: status('backlog') });
  const active = await issue('Activo sin apuro', { priority: 'low' });
  const inCycle = await issue('Del cycle en curso', { cycleId: cycle.id, priority: 'medium' });
  const blocking = await issue('Frena a otro', { priority: 'high' });
  const urgent = await issue('Urgente de verdad', { priority: 'urgent' });
  // El frenado no es mío: no sale en la lista, pero pone a "Frena a otro" en su grupo.
  const blocked = await ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Frenado ${tag}`, statusId: status('todo') } }));
  await ok(request.post(`/api/track/issues/${blocking.id}/relations`, { data: { relatedIssueId: blocked.id, type: 'blocks' } }));
  return { tag, team, status, backlog, active, inCycle, blocking, urgent, blocked };
}

/** Deja en la lista solo los issues de esta prueba (el usuario de las pruebas tiene muchos asignados). */
async function onlyMine(page: Page, tag: string, count: number) {
  // Primero la lista cargada (y la página hidratada): lo tipeado antes en la búsqueda se perdía y quedaban las 100
  // filas sin filtrar (falló así en CI).
  await expect(page.locator('tr[data-issue-row]').first()).toBeVisible();
  await page.getByTestId('track-search').fill(tag);
  await expect(page.getByTestId('track-search')).toHaveValue(tag);
  // La consulta de la búsqueda ya respondió (la lista saca aria-busy).
  await expect(page.locator('[data-track-sort]').first()).not.toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('tr[data-issue-row]')).toHaveCount(count);
}

const groupKeys = (page: Page) => page.getByTestId('track-group').evaluateAll((els) => els.map((el) => el.getAttribute('data-group-key')));
const groupOf = (page: Page, issueId: string) =>
  page.getByTestId('track-group').filter({ has: page.locator(`[data-issue-key="${issueId}"]`) });

test.describe('Track: My issues en orden de foco', () => {
  test('Assigned agrupa por foco, en orden, y sigue a los cambios', async ({ page, request }) => {
    const s = await seed(request);
    await page.goto('/en/app/track/my-tasks');
    await expect(page.getByTestId('track-my-tabs')).toBeVisible();
    await onlyMine(page, s.tag, 5);

    expect(await groupKeys(page)).toEqual(['urgent', 'blocking', 'cycle', 'active', 'backlog']);
    await expect(groupOf(page, s.urgent.id)).toContainText('Urgent');
    await expect(groupOf(page, s.blocking.id)).toContainText('Blocking other issues');
    await expect(groupOf(page, s.inCycle.id)).toContainText('Current cycle');
    await expect(groupOf(page, s.active.id)).toContainText('Other active issues');
    await expect(groupOf(page, s.backlog.id)).toContainText('Backlog');
    await shot(page, 'my-focus-1280');

    // Display dice Focus y deja pasar a otro agrupado; al volver a entrar se recuerda.
    await page.getByTestId('track-display').click();
    await expect(page.getByTestId('track-group-by')).toContainText('Focus');
    await page.getByTestId('track-group-by').click();
    await page.getByTestId('track-group-by-priority').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('track-display-panel')).toHaveCount(0);
    await expect.poll(() => groupKeys(page)).toEqual(['urgent', 'high', 'medium', 'low', 'none']);
    await page.getByTestId('track-display').click();
    await page.getByTestId('track-group-by').click();
    await page.getByTestId('track-group-by-focus').click();
    await page.keyboard.press('Escape');
    await expect.poll(() => groupKeys(page)).toEqual(['urgent', 'blocking', 'cycle', 'active', 'backlog']);

    // Cuando el frenado se termina, "Frena a otro" vuelve con el resto de lo activo.
    await ok(request.patch(`/api/track/issues/${s.blocked.id}`, { data: { statusId: s.status('done') } }));
    await page.reload();
    await onlyMine(page, s.tag, 5);
    expect(await groupKeys(page)).toEqual(['urgent', 'cycle', 'active', 'backlog']);
    await expect(groupOf(page, s.blocking.id)).toHaveAttribute('data-group-key', 'active');
  });

  test('las otras pestañas siguen agrupando por estado, sin Focus', async ({ page, request }) => {
    const s = await seed(request);
    await page.goto('/en/app/track/my-tasks?tab=created');
    await onlyMine(page, s.tag, 6);
    await expect(page.locator('[data-testid="track-group"][data-group-key="urgent"]')).toHaveCount(0);
    await page.getByTestId('track-display').click();
    await page.getByTestId('track-group-by').click();
    await expect(page.getByTestId('track-group-by-status')).toBeVisible();
    await expect(page.getByTestId('track-group-by-focus')).toHaveCount(0);
    await page.keyboard.press('Escape');
  });

  test('a 390 px en oscuro: la fila muestra prioridad e ID, sin scroll lateral', async ({ browser, request, baseURL }) => {
    const s = await seed(request);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: 'dark', baseURL });
    const page = await context.newPage();
    await page.goto('/en/app/track/my-tasks');
    await expect(page.getByTestId('track-my-tabs')).toBeAttached();
    await onlyMine(page, s.tag, 5);
    expect(await groupKeys(page)).toEqual(['urgent', 'blocking', 'cycle', 'active', 'backlog']);
    const row = page.locator(`tr[data-issue-key="${s.urgent.id}"]`);
    await expect(row.locator('.track-col-priority')).toBeVisible();
    await expect(row.locator('.track-col-id')).toBeVisible();
    await expect(row.locator('.track-col-id')).toContainText(s.urgent.identifier);
    await expect(row.locator('.track-col-title')).toBeVisible();
    // El título conserva la mayor parte de la fila.
    const title = await row.locator('.track-col-title').boundingBox();
    expect(title!.width).toBeGreaterThan(180);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await shot(page, 'my-focus-390-dark');
    await context.close();
  });
});
