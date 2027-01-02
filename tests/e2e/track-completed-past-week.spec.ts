import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * Display › Completed issues › Past week, como en Linear: muestra los terminados en la última semana, contando
 * desde que se terminaron. Antes contaba desde la última edición: un issue cerrado hace un mes al que hoy le
 * cambian la prioridad (o le reordenan los sub-issues) volvía a la lista.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR;

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function sql(statement: string, args: Array<string | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Un team con un issue abierto, uno terminado hoy y uno terminado hace 40 días que se editó hoy. */
async function seed(request: APIRequestContext) {
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Done window ${tag}` } }));
  const mk = (title: string) => ok<{ id: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `${title} ${tag}`, priority: 'medium' } }));
  await mk('Still open');
  const recent = await mk('Finished today');
  const old = await mk('Finished last month');
  const [done] = await sql("SELECT id FROM track_statuses WHERE project_id = ? AND category = 'done' ORDER BY position LIMIT 1", [team.id]);
  await ok(request.patch(`/api/track/issues/${recent.id}`, { data: { statusId: done.id } }));
  await ok(request.patch(`/api/track/issues/${old.id}`, { data: { statusId: done.id } }));
  // Terminado hace 40 días; la edición de hoy (prioridad) deja updated_at en hoy.
  const longAgo = new Date(Date.now() - 40 * 86_400_000).toISOString();
  const created = new Date(Date.now() - 60 * 86_400_000).toISOString();
  await sql('UPDATE track_issues SET status_changed_at = ?, created_at = ? WHERE id = ?', [longAgo, created, old.id]);
  await ok(request.patch(`/api/track/issues/${old.id}`, { data: { priority: 'high' } }));
  const [row] = await sql('SELECT status_changed_at, updated_at FROM track_issues WHERE id = ?', [old.id]);
  expect(String(row.status_changed_at)).toBe(longAgo);
  expect(String(row.updated_at).slice(0, 10)).toBe(new Date().toISOString().slice(0, 10));
  return { teamId: team.id, tag };
}

async function noSideways(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(0);
}

for (const vp of [
  { name: 'desktop-light', width: 1280, height: 800, scheme: 'light' as const },
  { name: 'mobile-dark', width: 390, height: 844, scheme: 'dark' as const },
]) {
  test(`Completed issues › Past week cuenta desde que se terminó, no desde la última edición (${vp.name})`, async ({ page, request }) => {
    const { teamId, tag } = await seed(request);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.emulateMedia({ colorScheme: vp.scheme });
    const rows = page.locator('[data-issue-row]');
    await page.goto(`/en/app/track/team/${teamId}`);
    await expect(rows).toHaveCount(3);

    await page.getByTestId('track-display').click();
    await page.getByTestId('track-completed-window').click();
    await page.getByTestId('track-completed-window-week').click();
    await expect(page.getByTestId('track-completed-window')).toContainText('Past week');
    await page.keyboard.press('Escape');

    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: `Finished last month ${tag}` })).toHaveCount(0);
    await expect(rows.filter({ hasText: `Finished today ${tag}` })).toHaveCount(1);
    await expect(rows.filter({ hasText: `Still open ${tag}` })).toHaveCount(1);
    await noSideways(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/completed-past-week-${vp.name}.png` });

    // Al recargar (lo que trae el servidor) sigue igual.
    await page.reload();
    await expect(rows.filter({ hasText: `Finished today ${tag}` })).toHaveCount(1);
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: `Finished last month ${tag}` })).toHaveCount(0);
  });
}
