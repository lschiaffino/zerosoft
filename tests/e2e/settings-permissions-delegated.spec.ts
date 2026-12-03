import { e2eDb } from './helpers/db';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { auditView, setTheme } from './responsive-audit';

/**
 * Permisos por app (docs/permissions-model.md): el owner le da a una member
 * "Gestiona quién usa Lines" desde la grilla persona × app de Miembros; ella,
 * sin ser admin, invita gente solo a Lines y da o quita Lines a otro member
 * desde Miembros; nada más se abre. La grilla y lo delegado en 1280 y 390, en
 * los cinco aspectos (claro y oscuro alternados), sin scroll lateral y con
 * controles de al menos 40px; Esc cierra la ficha.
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

async function member(browser: Browser, name: string, apps: string) {
  const email = `member-${uid()}@perm-e2e.io`;
  const demo = await as(browser, 'session-demo');
  await demo.request.get('/api/teams/members');
  await demo.close();
  const ctx = await as(browser, email);
  await ctx.request.get('/api/teams/members');
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  const team = String((await sql("SELECT id FROM teams WHERE owner_id = 'demo' ORDER BY created_at, id LIMIT 1"))[0].id);
  await sql("UPDATE users SET name = ?, onboarded_at = datetime('now'), active_team_id = ? WHERE id = ?", [name, team, id]);
  await sql("INSERT OR REPLACE INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, 'member', ?)", [team, id, apps]);
  return { ctx, email, id, team, name };
}

const overflow = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const appsOf = async (team: string, id: string) => String((await sql('SELECT apps FROM team_members WHERE team_id = ? AND user_id = ?', [team, id]))[0]?.apps);

/** Problemas del audit de responsive en lo que agrega este cambio (la grilla y lo delegado). */
async function mine(page: Page) {
  const issues = await auditView(page, { tap: true });
  return issues.filter((i) => /ws-caps|ws-delegated|delegated-|caps-/.test(`${i.what} ${i.detail ?? ''}`));
}

test('una member gestiona quién usa Lines sin ser admin, y nada más', async ({ browser, page }) => {
  test.setTimeout(300_000);
  const lea = await member(browser, `Lea ${uid()}`, '*');
  const max = await member(browser, `Max ${uid()}`, '["crm"]');
  const newbie = `new-${uid()}@perm-e2e.io`;
  try {
    // Sin permisos: Miembros muestra Invitar apagado y no hay lista para gestionar.
    const lp = await lea.ctx.newPage();
    await lp.goto('/en/app/settings/members', { waitUntil: 'networkidle' });
    await expect(lp.getByTestId('invite-locked')).toBeDisabled();
    await expect(lp.getByTestId('delegated-access-groups')).toHaveCount(0);
    expect((await lea.ctx.request.patch(`/api/teams/members/${max.id}`, { data: { toggleApp: { app: 'groups', on: true } } })).status()).toBe(403);

    // El owner abre la ficha de Lea: la grilla persona × app, y le da "Gestiona quién usa Lines" (con confirmación).
    await page.goto('/en/app/settings/members', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: `See what ${lea.name} can see` }).click();
    const dialog = page.getByRole('dialog');
    const grid = dialog.getByTestId('caps-grid');
    await expect(grid.getByTestId('caps-row-groups')).toBeVisible();
    await grid.getByLabel('Manages who uses Lines').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Give permission' }).click();
    await expect
      .poll(async () => String((await sql('SELECT capabilities FROM team_members WHERE team_id = ? AND user_id = ?', [lea.team, lea.id]))[0]?.capabilities), { timeout: 20_000 })
      .toBe('["lines.people"]');
    // "Invitar" queda marcado y bloqueado: viene incluido.
    await expect(grid.getByLabel('Can invite to Lines')).toBeChecked();
    await expect(grid.getByLabel('Can invite to Lines')).toBeDisabled();
    // Esc cierra la ficha.
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // Lea: invita a Lines desde Miembros y el invitado queda member con solo Lines.
    await lp.goto('/en/app/settings/members', { waitUntil: 'networkidle' });
    const inv = lp.getByTestId('delegated-invite');
    await inv.getByLabel('Emails').fill(newbie);
    await lp.getByTestId('delegated-invite-send').click();
    await expect(lp.getByTestId('delegated-invite-result').first()).toContainText(newbie);
    const row = (await sql('SELECT role, apps, delegated FROM team_invites WHERE team_id = ? AND lower(email) = ?', [lea.team, newbie]))[0];
    expect(row.role).toBe('member');
    expect(JSON.parse(String(row.apps))).toEqual(['groups']);
    expect(Number(row.delegated)).toBe(1);

    // Lea le da Lines a Max y se lo quita; las demás apps de Max no cambian.
    const list = lp.getByTestId('delegated-access-groups');
    const toggle = list.getByTestId(`delegated-toggle-${max.id}`);
    await expect(toggle).not.toBeChecked();
    await toggle.click();
    await expect.poll(() => appsOf(lea.team, max.id), { timeout: 20_000 }).toBe('["crm","groups"]');
    await expect(lp.getByTestId('delegated-status')).toBeVisible();
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect.poll(() => appsOf(lea.team, max.id), { timeout: 20_000 }).toBe('["crm"]');
    // Ni el owner ni ella misma aparecen en la lista.
    await expect(list.getByTestId(`delegated-toggle-${lea.id}`)).toHaveCount(0);
    await expect(list.getByTestId('delegated-toggle-demo')).toHaveCount(0);

    // Lo que sigue cerrado para Lea.
    const req = lea.ctx.request;
    expect((await req.patch(`/api/teams/members/${max.id}`, { data: { toggleApp: { app: 'crm', on: false } } })).status()).toBe(403);
    expect((await req.patch(`/api/teams/members/${max.id}`, { data: { role: 'admin' } })).status()).toBe(403);
    expect((await req.patch(`/api/teams/members/${max.id}`, { data: { capabilities: ['lines.people'] } })).status()).toBe(403);
    expect((await req.patch('/api/teams/members/demo', { data: { toggleApp: { app: 'groups', on: false } } })).status()).toBe(404);
    expect((await req.post('/api/teams/invites', { data: { emails: `x-${uid()}@perm-e2e.io`, apps: ['crm'] } })).status()).toBe(403);
    expect((await req.post('/api/teams/invites', { data: { emails: `x-${uid()}@perm-e2e.io`, role: 'admin', apps: ['groups'] } })).status()).toBe(403);
    expect(await overflow(lp)).toBeLessThanOrEqual(0);

    // 1280 y 390 en los cinco aspectos, claro y oscuro alternados: Miembros de Lea y la grilla del owner.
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
      await expect(p.getByTestId('delegated-access-groups')).toBeVisible();
      expect(await overflow(p), `${look} ${theme} ${width}`).toBeLessThanOrEqual(0);
      const box = await p.getByTestId(`delegated-toggle-${max.id}`).locator('xpath=..').boundingBox();
      expect(box?.height ?? 0, `${look} ${width}`).toBeGreaterThanOrEqual(40);
      expect(await mine(p), `${look} ${theme} ${width}`).toEqual([]);
      await ctx.close();

      const ownerCtx = await as(browser, 'session-demo', { width, theme });
      expect((await ownerCtx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      const op = await ownerCtx.newPage();
      await op.goto('/en/app/settings/members', { waitUntil: 'networkidle' });
      await op.getByRole('button', { name: `See what ${lea.name} can see` }).click();
      const g = op.getByRole('dialog').getByTestId('caps-grid');
      await expect(g).toBeVisible();
      // La ficha entra con una animación de escala: se mide cuando terminó.
      await op.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || (a.effect?.getComputedTiming().iterations ?? 1) === Infinity));
      expect(await overflow(op), `owner ${look} ${theme} ${width}`).toBeLessThanOrEqual(0);
      const cell = await g.getByLabel('Manages who uses Lines').locator('xpath=..').boundingBox();
      expect(cell?.height ?? 0).toBeGreaterThanOrEqual(40);
      expect(await mine(op), `owner ${look} ${theme} ${width}`).toEqual([]);
      await op.keyboard.press('Escape');
      await expect(op.getByRole('dialog')).toBeHidden();
      await ownerCtx.close();
    }

    // Sin el permiso: la lista desaparece y el servidor corta en el pedido siguiente.
    await sql("UPDATE team_members SET capabilities = '[]' WHERE team_id = ? AND user_id = ?", [lea.team, lea.id]);
    expect((await req.patch(`/api/teams/members/${max.id}`, { data: { toggleApp: { app: 'groups', on: true } } })).status()).toBe(403);
    await lp.goto('/en/app/settings/members', { waitUntil: 'networkidle' });
    await expect(lp.getByTestId('delegated-access-groups')).toHaveCount(0);
  } finally {
    await sql("UPDATE users SET ui_look = NULL WHERE id IN (?, 'demo')", [lea.id]).catch(() => undefined);
    await lea.ctx.close();
    await max.ctx.close();
    await sql('DELETE FROM team_members WHERE team_id = ? AND user_id IN (?, ?)', [lea.team, lea.id, max.id]);
  }
});
