import { e2eDb } from './helpers/db';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { auditView, setTheme } from './responsive-audit';

/**
 * Quien gestiona Lines sin ser admin: ve el pedido de acceso de otro member en
 * "Quién usa Lines", lo rechaza o le da Lines; ve sus invitaciones pendientes,
 * las reenvía y las revoca (con confirmación que Esc cierra). En 1280 y 390 y
 * en los cinco aspectos, sin scroll lateral y con botones de al menos 40px.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function as(browser: Browser, email: string, opts: { width?: number; theme?: 'light' | 'dark' } = {}): Promise<BrowserContext> {
  const baseURL = test.info().project.use.baseURL as string;
  const phone = (opts.width ?? 1280) < 600;
  const ctx = await browser.newContext({ baseURL, viewport: { width: opts.width ?? 1280, height: 900 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  if (opts.theme) await setTheme(ctx, baseURL, opts.theme);
  return ctx;
}

async function member(browser: Browser, name: string, apps: string, caps = '[]') {
  const email = `member-${uid()}@req-e2e.io`;
  const demo = await as(browser, 'session-demo');
  await demo.request.get('/api/teams/members');
  await demo.close();
  const ctx = await as(browser, email);
  await ctx.request.get('/api/teams/members');
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  const team = String((await sql("SELECT id FROM teams WHERE owner_id = 'demo' ORDER BY created_at, id LIMIT 1"))[0].id);
  await sql("UPDATE users SET name = ?, onboarded_at = datetime('now'), active_team_id = ? WHERE id = ?", [name, team, id]);
  await sql("INSERT OR REPLACE INTO team_members (team_id, user_id, role, apps, capabilities) VALUES (?, ?, 'member', ?, ?)", [team, id, apps, caps]);
  return { ctx, email, id, team, name };
}

const overflow = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const appsOf = async (team: string, id: string) => String((await sql('SELECT apps FROM team_members WHERE team_id = ? AND user_id = ?', [team, id]))[0]?.apps);
const pending = async (team: string, id: string) =>
  (await sql("SELECT app FROM workspace_access_requests WHERE team_id = ? AND person_id = ? AND status = 'pending'", [team, id])).map((r) => String(r.app));

test('quien gestiona Lines responde pedidos de acceso y maneja sus invitaciones', async ({ browser }) => {
  test.setTimeout(300_000);
  const lea = await member(browser, `Lea ${uid()}`, '*', '["lines.people"]');
  const max = await member(browser, `Max ${uid()}`, '["crm"]');
  try {
    // Max pide Lines; Lea lo ve y lo rechaza.
    expect((await max.ctx.request.post('/api/teams/access-request', { data: { app: 'groups' } })).ok()).toBe(true);
    const lp = await lea.ctx.newPage();
    await lp.goto('/en/app/settings/members', { waitUntil: 'networkidle' });
    const req = lp.getByTestId(`delegated-request-${max.id}`);
    await expect(req).toBeVisible();
    await lp.getByTestId(`delegated-deny-${max.id}`).click();
    await expect(req).toHaveCount(0);
    await expect.poll(() => pending(lea.team, max.id), { timeout: 20_000 }).toEqual([]);

    // Lo pide de nuevo; Lea le da Lines.
    expect((await max.ctx.request.post('/api/teams/access-request', { data: { app: 'groups' } })).ok()).toBe(true);
    await lp.reload({ waitUntil: 'networkidle' });
    await lp.getByTestId(`delegated-grant-${max.id}`).click();
    await expect.poll(() => appsOf(lea.team, max.id), { timeout: 20_000 }).toBe('["crm","groups"]');
    await expect.poll(() => pending(lea.team, max.id), { timeout: 20_000 }).toEqual([]);
    await expect(lp.getByTestId(`delegated-request-${max.id}`)).toHaveCount(0);

    // Sus invitaciones: invita, la ve en la lista, la reenvía y la revoca (Esc cierra la confirmación).
    const email = `new-${uid()}@req-e2e.io`;
    await lp.getByTestId('delegated-invite').getByLabel('Emails').fill(email);
    await lp.getByTestId('delegated-invite-send').click();
    const row = lp.getByTestId('delegated-pending').getByText(email);
    await expect(row).toBeVisible();
    const inviteId = String((await sql('SELECT id FROM team_invites WHERE team_id = ? AND lower(email) = ?', [lea.team, email]))[0].id);
    await lp.getByTestId(`delegated-resend-${inviteId}`).click();
    await expect(lp.getByTestId('delegated-pending-status')).toBeVisible();
    await lp.getByTestId(`delegated-revoke-${inviteId}`).click();
    const confirm = lp.getByRole('alertdialog');
    await expect(confirm).toBeVisible();
    await lp.keyboard.press('Escape');
    await expect(confirm).toBeHidden();
    expect(String((await sql('SELECT status FROM team_invites WHERE id = ?', [inviteId]))[0].status)).toBe('pending');
    await lp.getByTestId(`delegated-revoke-${inviteId}`).click();
    await lp.getByRole('alertdialog').getByRole('button', { name: 'Revoke' }).click();
    await expect.poll(async () => String((await sql('SELECT status FROM team_invites WHERE id = ?', [inviteId]))[0].status), { timeout: 20_000 }).toBe('revoked');

    // 1280 y 390 en los cinco aspectos: con un pedido y una invitación a la vista.
    expect((await max.ctx.request.post('/api/teams/access-request', { data: { app: 'groups' } })).status()).toBe(409); // ya tiene Lines
    await sql("UPDATE team_members SET apps = '[\"crm\"]' WHERE team_id = ? AND user_id = ?", [lea.team, max.id]);
    expect((await max.ctx.request.post('/api/teams/access-request', { data: { app: 'groups' } })).ok()).toBe(true);
    expect((await lea.ctx.request.post('/api/teams/invites', { data: { emails: `x-${uid()}@req-e2e.io`, apps: ['groups'] } })).ok()).toBe(true);
    const combos = [
      { look: 'current', theme: 'light' as const, width: 1280 },
      { look: 'current', theme: 'dark' as const, width: 1280 },
      ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), width: 390 })),
    ];
    for (const { look, theme, width } of combos) {
      expect((await lea.ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      const ctx = await as(browser, lea.email, { width, theme });
      const p = await ctx.newPage();
      await p.goto('/en/app/settings/members', { waitUntil: 'networkidle' });
      await expect(p.getByTestId(`delegated-request-${max.id}`)).toBeVisible();
      await expect(p.getByTestId('delegated-pending')).toBeVisible();
      expect(await overflow(p), `${look} ${theme} ${width}`).toBeLessThanOrEqual(0);
      for (const id of [`delegated-grant-${max.id}`, `delegated-deny-${max.id}`]) {
        const box = await p.getByTestId(id).boundingBox();
        expect(box?.height ?? 0, `${id} ${look} ${width}`).toBeGreaterThanOrEqual(40);
      }
      const issues = (await auditView(p, { tap: true })).filter((i) => /ws-delegated|delegated-/.test(`${i.what} ${i.detail ?? ''}`));
      expect(issues, `${look} ${theme} ${width}`).toEqual([]);
      await ctx.close();
    }
  } finally {
    await sql("UPDATE users SET ui_look = NULL WHERE id = ?", [lea.id]).catch(() => undefined);
    await lea.ctx.close();
    await max.ctx.close();
    await sql('DELETE FROM workspace_access_requests WHERE team_id = ? AND person_id = ?', [lea.team, max.id]).catch(() => undefined);
    await sql('DELETE FROM team_members WHERE team_id = ? AND user_id IN (?, ?)', [lea.team, lea.id, max.id]);
  }
});
