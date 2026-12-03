import { e2eDb } from './helpers/db';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { setTheme } from './responsive-audit';

/**
 * Conjuntos de permisos: el owner arma uno con "Puede invitar a Lines", se lo
 * asigna a una member, ella invita a Lines; en su ficha el permiso se ve marcado
 * y bloqueado con el nombre del conjunto; Esc cierra el formulario; borrarlo
 * corta. En 1280 y 390 y en los cinco aspectos, sin scroll lateral.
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

async function member(browser: Browser, name: string) {
  const email = `member-${uid()}@sets-e2e.io`;
  const demo = await as(browser, 'session-demo');
  await demo.request.get('/api/teams/members');
  await demo.close();
  const ctx = await as(browser, email);
  await ctx.request.get('/api/teams/members');
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  const team = String((await sql("SELECT id FROM teams WHERE owner_id = 'demo' ORDER BY created_at, id LIMIT 1"))[0].id);
  await sql("UPDATE users SET name = ?, onboarded_at = datetime('now'), active_team_id = ? WHERE id = ?", [name, team, id]);
  await sql("INSERT OR REPLACE INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, 'member', '*')", [team, id]);
  return { ctx, email, id, team, name };
}

const overflow = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const settled = (p: Page) => p.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || (a.effect?.getComputedTiming().iterations ?? 1) === Infinity));

test('un conjunto de permisos le da a una member "Puede invitar a Lines", y borrarlo corta', async ({ browser, page }) => {
  test.setTimeout(300_000);
  const lea = await member(browser, `Lea ${uid()}`);
  const setName = `Lines invite ${uid()}`;
  let setId = '';
  try {
    await page.goto('/en/app/settings/members', { waitUntil: 'networkidle' });
    const panel = page.getByTestId('permission-sets');
    // Esc cierra el formulario sin guardar.
    await panel.getByTestId('permission-set-new').click();
    await panel.getByLabel('Name').fill('descartar');
    await panel.getByLabel('Name').press('Escape');
    await expect(panel.getByTestId('permission-set-form')).toHaveCount(0);

    await panel.getByTestId('permission-set-new').click();
    await panel.getByLabel('Name').fill(setName);
    await panel.getByTestId('set-cap-lines.invite').check();
    await panel.getByTestId(`set-person-${lea.id}`).check();
    await panel.getByTestId('permission-set-save').click();
    await expect(panel).toContainText(setName);
    const row = (await sql('SELECT id, caps FROM workspace_permission_sets WHERE team_id = ? AND name = ?', [lea.team, setName]))[0];
    setId = String(row.id);
    expect(String(row.caps)).toBe('["lines.invite"]');
    expect((await sql('SELECT subject_id FROM workspace_permission_set_members WHERE set_id = ?', [setId])).map((r) => r.subject_id)).toEqual([lea.id]);

    // En la ficha de Lea: marcado, bloqueado y con el nombre del conjunto.
    await page.getByRole('button', { name: `See what ${lea.name} can see` }).click();
    const grid = page.getByRole('dialog').getByTestId('caps-grid');
    await expect(grid.getByLabel('Can invite to Lines')).toBeChecked();
    await expect(grid.getByLabel('Can invite to Lines')).toBeDisabled();
    await expect(page.getByRole('dialog').getByTestId('caps-from-sets')).toContainText(setName);
    await page.keyboard.press('Escape');

    // Lea invita a Lines.
    const lp = await lea.ctx.newPage();
    await lp.goto('/en/app/settings/members', { waitUntil: 'networkidle' });
    await expect(lp.getByTestId('delegated-invite')).toBeVisible();
    expect((await lea.ctx.request.post('/api/teams/invites', { data: { emails: `x-${uid()}@sets-e2e.io`, apps: ['groups'] } })).status()).toBe(201);
    expect((await lea.ctx.request.get('/api/teams/permission-sets')).status()).toBe(403);

    // 1280 y 390 en los cinco aspectos.
    const combos = [
      { look: 'current', theme: 'light' as const, width: 1280 },
      { look: 'current', theme: 'dark' as const, width: 1280 },
      ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), width: 390 })),
    ];
    for (const { look, theme, width } of combos) {
      const ctx = await as(browser, 'session-demo', { width, theme });
      expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      const p = await ctx.newPage();
      await p.goto('/en/app/settings/members', { waitUntil: 'networkidle' });
      const sets = p.getByTestId('permission-sets');
      await sets.scrollIntoViewIfNeeded();
      await sets.getByTestId('permission-set-new').click();
      await expect(sets.getByTestId('permission-set-form')).toBeVisible();
      await settled(p);
      expect(await overflow(p), `${look} ${theme} ${width}`).toBeLessThanOrEqual(0);
      const box = await sets.getByTestId('set-cap-lines.invite').locator('xpath=..').boundingBox();
      expect(box?.height ?? 0, `${look} ${width}`).toBeGreaterThanOrEqual(40);
      await ctx.close();
    }

    // Borrarlo corta.
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByTestId(`permission-set-${setId}`).getByRole('button', { name: `Delete ${setName}` }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect.poll(async () => (await sql('SELECT 1 AS x FROM workspace_permission_sets WHERE id = ?', [setId])).length, { timeout: 20_000 }).toBe(0);
    expect((await lea.ctx.request.post('/api/teams/invites', { data: { emails: `y-${uid()}@sets-e2e.io`, apps: ['groups'] } })).status()).toBe(403);
  } finally {
    await sql("UPDATE users SET ui_look = NULL WHERE id = 'demo'").catch(() => undefined);
    if (setId) await sql('DELETE FROM workspace_permission_sets WHERE id = ?', [setId]).catch(() => undefined);
    await lea.ctx.close();
    await sql('DELETE FROM team_members WHERE team_id = ? AND user_id = ?', [lea.team, lea.id]);
  }
});
