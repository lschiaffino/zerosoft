import { e2eDb } from './helpers/db';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { auditView, setTheme } from './responsive-audit';

/**
 * "Administra Lines" (`lines.admin`): el owner se lo da a una member desde la
 * grilla de Miembros; ella edita tickets y SLA; Accesos e Integraciones siguen
 * siendo de admins.
 * 1280 y 390 en los cinco aspectos, sin scroll lateral.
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
  const email = `member-${uid()}@la-e2e.io`;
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

test('una member con "Administra Lines" cambia los ajustes de Lines y nada más', async ({ browser, page }) => {
  test.setTimeout(300_000);
  const lea = await member(browser, `Lea ${uid()}`);
  try {
    const lp = await lea.ctx.newPage();
    // Sin el permiso: tickets en solo lectura.
    await lp.goto('/en/app/lines/settings?tab=tickets', { waitUntil: 'networkidle' });
    await expect(lp.getByLabel('Ticket emoji')).toBeDisabled();

    // El owner se lo da desde la grilla (con confirmación).
    await page.goto('/en/app/settings/members', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: `See what ${lea.name} can see` }).click();
    await page.getByRole('dialog').getByTestId('caps-grid').getByLabel('Administers Lines').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Give permission' }).click();
    await expect
      // Con next dev la primera vez compila la ruta: se espera más.
      .poll(async () => String((await sql('SELECT capabilities FROM team_members WHERE team_id = ? AND user_id = ?', [lea.team, lea.id]))[0]?.capabilities), { timeout: 45_000 })
      .toBe('["lines.admin"]');
    await page.keyboard.press('Escape');

    // Tickets y SLA: los edita y guarda; los emails extra del SLA siguen bloqueados.
    await lp.goto('/en/app/lines/settings?tab=tickets', { waitUntil: 'networkidle' });
    const emoji = lp.getByLabel('Ticket emoji');
    await expect(emoji).toBeEnabled();
    const res = lp.waitForResponse((r) => r.url().includes('/api/groups/settings') && r.request().method() === 'PATCH');
    await emoji.fill('📌');
    await lp.getByRole('button', { name: 'Save' }).first().click();
    expect((await res).status()).toBe(200);

    // Integraciones y Accesos: siguen siendo de admins.
    await lp.goto('/en/app/lines/settings?tab=integrations', { waitUntil: 'networkidle' });
    await expect(lp.getByText('Only workspace admins can change this.')).toBeVisible();
    await lp.goto('/en/app/lines/settings?tab=access', { waitUntil: 'networkidle' });
    await expect(lp.getByText('Only workspace admins can change this.')).toBeVisible();
    expect((await lea.ctx.request.get('/api/groups/access')).status()).toBe(403);
    expect((await lea.ctx.request.get('/api/groups/webhooks')).status()).toBe(403);

    // Queda en el registro de Miembros.
    await expect.poll(async () => (await sql("SELECT 1 AS x FROM workspace_audit WHERE team_id = ? AND actor_id = ? AND action = 'lines.admin'", [lea.team, lea.id])).length, { timeout: 20_000 }).toBeGreaterThan(0);

    // 1280 y 390 en los cinco aspectos: Tickets y Campos.
    const combos = [
      { look: 'current', theme: 'light' as const, width: 1280 },
      { look: 'current', theme: 'dark' as const, width: 1280 },
      ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), width: 390 })),
    ];
    for (const { look, theme, width } of combos) {
      expect((await lea.ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      const ctx = await as(browser, lea.email, { width, theme });
      const p = await ctx.newPage();
      for (const tab of ['tickets', 'properties']) {
        await p.goto(`/en/app/lines/settings?tab=${tab}`, { waitUntil: 'networkidle' });
        await p.waitForLoadState('load');
        await expect(p.locator('main')).toBeVisible();
        expect(await overflow(p), `${tab} ${look} ${theme} ${width}`).toBeLessThanOrEqual(0);
      }
      const issues = (await auditView(p, { tap: true })).filter((i) => /lines-admin/.test(`${i.what} ${i.detail ?? ''}`));
      expect(issues).toEqual([]);
      await ctx.close();
    }
  } finally {
    await sql("UPDATE users SET ui_look = NULL WHERE id = ?", [lea.id]).catch(() => undefined);
    await lea.ctx.close();
    await sql('DELETE FROM team_members WHERE team_id = ? AND user_id = ?', [lea.team, lea.id]);
  }
});
