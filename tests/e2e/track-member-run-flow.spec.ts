import { expect, test, type APIRequestContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, setTheme } from './responsive-audit';

/**
 * Track › ⌘K › Run flow… para miembros que no son admins: solo aparecen los
 * flows que un admin marcó "Los miembros lo pueden correr desde Track", y
 * correr uno arranca la corrida. El checkbox se ve bien en los ajustes del
 * flow en claro y oscuro, a 1280 y 390, sin scroll lateral.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

const manualGraph = { nodes: [{ id: 't', type: 'trigger.manual', position: { x: 0, y: 0 }, config: { sample: '{}' } }], edges: [] };

async function makeFlow(request: APIRequestContext, name: string): Promise<string> {
  const flow = await ok<{ id: string }>(request.post('/api/flow/flows', { data: { name, graph: manualGraph } }));
  await ok(request.patch(`/api/flow/flows/${flow.id}`, { data: { enabled: true } }));
  return flow.id;
}

test('un miembro corre desde Track solo los flows marcados para miembros', async ({ request, browser, baseURL }) => {
  test.setTimeout(240_000);
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Members ${tag}` } }));
  const issue = await ok<{ id: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Summarize ${tag}` } }));
  const open = await makeFlow(request, `For everyone ${tag}`);
  const closed = await makeFlow(request, `Admins only ${tag}`);
  await ok(request.patch(`/api/flow/flows/${open}`, { data: { memberRunnable: true } }));

  const leo = `leo-flows-${tag}@darwin-e2e.io`;
  const invite = await request.post('/api/teams/invites', { data: { emails: [leo], role: 'member' } });
  expect(invite.ok(), await invite.text()).toBe(true);
  const token = String((await sql("SELECT token FROM team_invites WHERE email = ? AND status = 'pending'", [leo]))[0]?.token);
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 860 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: leo, url: baseURL! }]);
  try {
    expect((await ctx.request.post('/api/teams/accept', { data: { token } })).ok()).toBe(true);
    await sql("UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", [leo]);
    const page = await ctx.newPage();
    await page.goto(`/en/app/track/issues/${issue.id}`, { waitUntil: 'networkidle' });
    const palette = page.locator('.cmdk');
    await expect(async () => {
      await page.keyboard.press('ControlOrMeta+k');
      await expect(palette).toBeVisible({ timeout: 1000 });
      await page.locator('.cmdk-input').fill('flow');
      await expect(palette.locator('[data-action="run-flow"]')).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 30_000 });
    await palette.locator('[data-action="run-flow"]').click();
    const option = palette.locator(`[data-action="run-flow:${open}"]`);
    await expect(option).toBeVisible();
    await expect(palette.locator(`[data-action="run-flow:${closed}"]`)).toHaveCount(0);
    await option.click();
    await expect
      .poll(async () => ((await (await request.get(`/api/flow/runs?flow=${open}`)).json()) as { runs: unknown[] }).runs.length, { timeout: 30_000 })
      .toBe(1);
    // El otro flow no se puede correr ni por la API.
    expect((await ctx.request.post('/api/track/flows', { data: { flowId: closed, issueIds: [issue.id] } })).status()).toBe(404);
  } finally {
    await ctx.close();
    await sql("DELETE FROM team_members WHERE team_id IN (SELECT id FROM teams WHERE owner_id = 'demo') AND user_id = (SELECT id FROM users WHERE email = ?)", [leo]);
    await sql("UPDATE team_invites SET status = 'revoked' WHERE email = ?", [leo]);
  }
});

test('el checkbox en los ajustes del flow, claro y oscuro, a 1280 y 390', async ({ page, context, baseURL }) => {
  const id = await makeFlow(page.request, `Settings ${uid()}`);
  for (const theme of ['light', 'dark'] as const) {
    await setTheme(context, baseURL ?? '', theme);
    for (const size of [{ width: 1280, height: 860 }, PHONE]) {
      await page.setViewportSize(size);
      await page.goto(`/en/app/flow/${id}`);
      const box = page.getByTestId('flow-member-runnable');
      await box.scrollIntoViewIfNeeded();
      await expect(box).toBeVisible();
      await expect(box).not.toBeChecked();
      const scroll = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(scroll).toBeLessThanOrEqual(1);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-member-run-flow-${theme}-${size.width}.png` });
    }
  }
  // Marcarlo se guarda.
  await page.getByTestId('flow-member-runnable').check();
  await expect.poll(async () => ((await (await page.request.get(`/api/flow/flows/${id}`)).json()) as { memberRunnable?: boolean; flow?: { memberRunnable?: boolean } }).flow?.memberRunnable, { timeout: 15_000 }).toBe(true);
  await page.request.delete(`/api/flow/flows/${id}`);
});
