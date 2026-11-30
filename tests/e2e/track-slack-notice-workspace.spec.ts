import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, setTheme } from './responsive-audit';

/**
 * Track › Ajustes › Avisos abierto desde el aviso de Slack de otro workspace (?ws=): ofrece cambiar a ese workspace
 * (si la persona es parte); con el workspace activo o uno ajeno no dice nada. En el teléfono, en los cinco aspectos.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.SLACK_NOTICE_SHOTS || '';

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function as(browser: Browser, email: string, width: number): Promise<BrowserContext> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? PHONE.height : 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  return ctx;
}

/** Entra al workspace de demo por una invitación sembrada y vuelve a su workspace propio. */
async function memberBackHome(browser: Browser, width: number): Promise<{ ctx: BrowserContext; p: Page; team: { id: string; name: string; trackId: string } }> {
  const row = (await sql("SELECT id, name, owner_id, keyed_by FROM teams WHERE owner_id = 'demo' ORDER BY created_at, id LIMIT 1"))[0];
  // El id con el que el aviso arma el link (?ws=) es el de Track: el del equipo, o el de su dueño.
  const team = { id: String(row.id), name: String(row.name), trackId: String(row.keyed_by === 'team' ? row.id : row.owner_id) };
  const email = `slack-ws-${uid()}@notice-e2e.io`;
  const token = `sw${uid()}${uid()}${uid()}`;
  await sql(
    "INSERT INTO team_invites (id, team_id, email, token, invited_by, role, apps, expires_at) VALUES (?, ?, ?, ?, 'demo', 'member', '*', datetime('now', '+3 days'))",
    [`isw-${uid()}`, team.id, email, token],
  );
  const ctx = await as(browser, email, width);
  const p = await ctx.newPage();
  await p.goto(`/en/invite/${token}`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: /^Join/ }).click();
  await p.waitForURL(/\/app\/welcome/);
  await p.getByRole('button', { name: /^Go to/ }).click();
  await p.waitForURL(/\/en\/app$/);
  expect((await p.request.post('/api/teams/switch', { data: { teamId: null } })).ok()).toBe(true);
  return { ctx, p, team };
}

const settings = (ws: string) => `/en/app/track/settings?tab=notifications&ws=${encodeURIComponent(ws)}`;

test('el aviso de otro workspace ofrece cambiar; el activo o uno ajeno no dicen nada', async ({ browser }) => {
  test.setTimeout(180_000);
  const { ctx, p, team } = await memberBackHome(browser, 1280);
  try {
    // Un workspace del que no es parte: nada.
    await p.goto(settings('ws_no_existe'), { waitUntil: 'networkidle' });
    await expect(p.getByRole('heading', { name: 'Email notifications' })).toBeVisible();
    await expect(p.getByTestId('track-slack-other-workspace')).toHaveCount(0);
    // El del aviso, que no es el activo: lo dice y ofrece cambiar.
    await p.goto(settings(team.trackId), { waitUntil: 'networkidle' });
    const notice = p.getByTestId('track-slack-other-workspace');
    await expect(notice).toContainText(team.name);
    await notice.getByRole('button', { name: `Switch to ${team.name}` }).click();
    // Ya en ese workspace, el aviso no aparece más.
    await expect(notice).toHaveCount(0, { timeout: 20_000 });
    await expect(p.getByRole('heading', { name: 'Email notifications' })).toBeVisible();
  } finally {
    await ctx.close();
  }
});

test('en el teléfono, en los cinco aspectos, claro y oscuro', async ({ browser }) => {
  test.setTimeout(420_000);
  const { ctx, p, team } = await memberBackHome(browser, PHONE.width);
  const baseURL = test.info().project.use.baseURL as string;
  try {
    for (const look of LOOKS) {
      for (const theme of ['light', 'dark'] as const) {
        expect((await p.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
        await setTheme(ctx, baseURL, theme);
        await p.goto(settings(team.trackId), { waitUntil: 'networkidle' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        const notice = p.getByTestId('track-slack-other-workspace');
        await expect(notice).toContainText(team.name);
        expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        expect((await notice.getByRole('button').boundingBox())!.height).toBeGreaterThanOrEqual(40);
        if (SHOTS) await notice.screenshot({ path: `${SHOTS}/slack-notice-ws-390-${look}-${theme}.png` });
      }
    }
  } finally {
    await p.request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => undefined);
    await ctx.close();
  }
});
