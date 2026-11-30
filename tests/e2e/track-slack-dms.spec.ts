import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from '@playwright/test';
import { PHONE, settle } from './responsive-audit';

/**
 * Track: avisos personales por DM de Slack (como Linear), con el Slack falso.
 * El admin (demo) conecta Slack al workspace; una persona del equipo prende
 * los mensajes en Ajustes de Track › Avisos (se la encuentra por su email),
 * deja solo algunos tipos, y cuando le asignan un issue el DM queda mandado
 * (la cola de Slack, por el Slack de este workspace); un comentario, que no
 * eligió, no sale. A 1280 y a 390 sin scroll lateral, con áreas de 40 px y
 * capturas en los cinco aspectos, claro y oscuro.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const CRON = { authorization: 'Bearer e2e-cron' };
const API = '/api/track/notify-prefs/slack';

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

/** Invita a `email` al workspace del demo y devuelve su contexto ya adentro y su id. */
async function joinAs(request: APIRequestContext, browser: Browser, baseURL: string, email: string) {
  const invite = await request.post('/api/teams/invites', { data: { emails: [email], role: 'member' } });
  expect(invite.ok(), await invite.text()).toBe(true);
  const token = String((await sql("SELECT token FROM team_invites WHERE email = ? AND status = 'pending'", [email]))[0]?.token);
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const accepted = await ctx.request.post('/api/teams/accept', { data: { token } });
  expect(accepted.ok(), await accepted.text()).toBe(true);
  await sql("UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", [email]);
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0]?.id);
  return { ctx, id };
}

async function noHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
}

async function tallEnough(target: Locator) {
  const box = await target.boundingBox();
  expect(box, 'visible').not.toBeNull();
  expect(box!.height).toBeGreaterThanOrEqual(40);
}

async function dmRows(userId: string) {
  return sql(
    "SELECT workspace_id, status, json_extract(payload, '$.notificationId') AS notification_id FROM track_integration_outbox WHERE provider = 'slack' AND kind = 'dm' AND json_extract(payload, '$.userId') = ?",
    [userId],
  );
}

test('Slack DMs: prender por email, elegir tipos y el DM de un issue asignado (1280 y 390)', async ({ request, browser, baseURL }) => {
  test.setTimeout(600_000);
  // El admin conecta el Slack (falso) del workspace.
  const install = await request.get('/api/track/slack/install', { maxRedirects: 0 });
  expect(install.status(), await install.text()).toBeGreaterThanOrEqual(300);
  const slackRow = (await sql("SELECT workspace_id FROM track_slack WHERE installed_by = (SELECT id FROM users WHERE email = 'demo@zerosoft.ai') LIMIT 1"))[0];
  expect(slackRow?.workspace_id).toBeTruthy();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Slack DM ${uid()}` } }));
  const email = `slackdm-${uid()}@example.test`;
  const person = await joinAs(request, browser, baseURL!, email);
  const contexts = [person.ctx];
  try {
    const p = await person.ctx.newPage();
    await p.setViewportSize({ width: 1280, height: 800 });
    await p.goto('/en/app/track/settings?tab=notifications', { waitUntil: 'networkidle' });
    const section = p.getByTestId('track-slack-dm');
    await expect(section).toHaveAttribute('data-state', 'unlinked', { timeout: 60_000 });

    // Prender: se la busca en el Slack del workspace por su email.
    const connected = p.waitForResponse((r) => r.url().endsWith(API) && r.request().method() === 'POST');
    await p.getByTestId('track-slack-dm-connect').click();
    expect((await connected).status()).toBe(200);
    await expect(section).toHaveAttribute('data-state', 'on');
    await expect(p.getByTestId('track-slack-dm-status')).toBeVisible();
    const link = (await sql('SELECT workspace_id, slack_user_id FROM track_slack_links WHERE user_id = ?', [person.id]))[0];
    expect(link?.workspace_id).toBe(slackRow.workspace_id);
    expect(String(link?.slack_user_id)).toMatch(/^U[0-9A-F]{10}$/);

    // Solo asignados y menciones.
    for (const ty of ['comments', 'status', 'reminders']) await p.getByTestId(`track-slack-dm-type-${ty}`).uncheck();
    await expect(p.getByTestId('track-slack-dm-type-assigned')).toBeChecked();
    const saved = p.waitForResponse((r) => r.url().endsWith(API) && r.request().method() === 'PUT');
    await section.locator('button[type="submit"]').click();
    expect((await saved).status()).toBe(200);
    const prefs = (await sql('SELECT slack_enabled, slack_types FROM track_notify_prefs WHERE user_id = ?', [person.id]))[0];
    expect(prefs?.slack_enabled).toBe(1);
    expect(JSON.parse(String(prefs?.slack_types))).toEqual(['assigned', 'mentions']);
    await noHorizontalScroll(p);

    // 390 en un teléfono (tacto), antes del cron: cambiar un tipo y guardar, sin scroll lateral, áreas de 40 px y los cinco aspectos.
    await p.close();
    const phoneCtx = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
    await phoneCtx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
    contexts.push(phoneCtx);
    const p2 = await phoneCtx.newPage();
    // Con next dev el servidor se puede reiniciar justo ahí (memoria): se vuelve a abrir.
    await expect(async () => {
      await p2.goto('/en/app/track/settings?tab=notifications', { waitUntil: 'networkidle' });
    }).toPass({ timeout: 120_000 });
    await runPhone(p2);

    // El demo le asigna un issue y después comenta (el comentario no lo eligió).
    const issue = await ok<{ id: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Slack DM ${uid()}`, assigneeId: person.id } }));
    await ok(request.post(`/api/track/issues/${issue.id}/comments`, { data: { body: 'Looking into it' } }));
    const assigned = (await sql("SELECT id FROM notifications WHERE user_id = ? AND type = 'assigned' AND source_id = ?", [person.id, issue.id]))[0];
    expect(assigned?.id).toBeTruthy();

    // El cron de cada minuto lo manda (pasados unos segundos) por la cola de Slack.
    await expect
      .poll(
        async () => {
          // Con next dev, compilar el cron puede reiniciar el servidor: ese pedido se corta y se vuelve a pedir.
          await request.get('/api/cron/minute', { headers: CRON, timeout: 150_000 }).catch(() => null);
          return (await dmRows(person.id)).filter((r) => r.status === 'sent').length;
        },
        { timeout: 300_000, intervals: [3_000, 5_000, 5_000] },
      )
      .toBeGreaterThan(0);
    const rows = await dmRows(person.id);
    expect(rows.map((r) => r.notification_id)).toEqual([assigned.id]);
    expect(rows[0]).toMatchObject({ status: 'sent', workspace_id: slackRow.workspace_id });
    const comments = await sql("SELECT id FROM notifications WHERE user_id = ? AND type = 'comment' AND source_id = ?", [person.id, issue.id]);
    for (const c of comments) expect(rows.map((r) => r.notification_id)).not.toContain(c.id);

    // Apagar y desvincular (en el teléfono, recargado: con next dev el cron pudo reiniciar el servidor).
    await expect(async () => {
      await p2.reload({ waitUntil: 'networkidle' });
      await expect(p2.getByTestId('track-slack-dm')).toHaveAttribute('data-state', 'on', { timeout: 10_000 });
    }).toPass({ timeout: 120_000 });
    const unlinked = p2.waitForResponse((r) => r.url().endsWith(API) && r.request().method() === 'DELETE');
    await p2.getByTestId('track-slack-dm-disconnect').click();
    expect((await unlinked).status()).toBe(200);
    await expect(p2.getByTestId('track-slack-dm')).toHaveAttribute('data-state', 'unlinked');
    expect(await sql('SELECT 1 FROM track_slack_links WHERE user_id = ?', [person.id])).toHaveLength(0);
  } finally {
    for (const c of contexts) await c.close().catch(() => undefined);
    await request.delete('/api/track/integrations/slack');
    await sql("DELETE FROM team_members WHERE team_id IN (SELECT id FROM teams WHERE owner_id = 'demo') AND user_id = ?", [person.id]);
    await sql("UPDATE team_invites SET status = 'revoked' WHERE email = ?", [email]);
  }

  async function runPhone(p: Page) {
    const section = p.getByTestId('track-slack-dm');
    await expect(section).toHaveAttribute('data-state', 'on', { timeout: 60_000 });
    await p.getByTestId('track-slack-dm-type-status').check();
    const saved390 = p.waitForResponse((r) => r.url().endsWith(API) && r.request().method() === 'PUT');
    await section.locator('button[type="submit"]').click();
    expect((await saved390).status()).toBe(200);
    await section.scrollIntoViewIfNeeded();
    for (const scheme of ['light', 'dark'] as const) {
      await p.emulateMedia({ colorScheme: scheme });
      for (const look of LOOKS) {
        await p.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
        await settle(p);
        await noHorizontalScroll(p);
        await tallEnough(p.getByTestId('track-slack-dm-disconnect'));
        await tallEnough(section.locator('button[type="submit"]'));
        await tallEnough(p.getByTestId('track-slack-dm-enabled').locator('xpath=..'));
        for (const ty of ['assigned', 'mentions', 'comments', 'status', 'reminders']) {
          await tallEnough(p.getByTestId(`track-slack-dm-type-${ty}`).locator('xpath=..'));
        }
        await section.scrollIntoViewIfNeeded();
        await shot(p, `track-slack-dms-390-${look}-${scheme}`);
      }
    }
    await p.evaluate(() => document.documentElement.removeAttribute('data-look'));
    await p.emulateMedia({ colorScheme: 'light' });
  }
});

test('Slack DMs: sin Slack en el workspace queda explicado y apagado', async ({ page, request }) => {
  await request.delete('/api/track/integrations/slack');
  await page.goto('/en/app/track/settings?tab=notifications', { waitUntil: 'networkidle' });
  const section = page.getByTestId('track-slack-dm');
  await expect(section).toHaveAttribute('data-state', 'unavailable', { timeout: 60_000 });
  await expect(page.getByTestId('track-slack-dm-unavailable')).toHaveAttribute('data-reason', 'not_connected');
  await expect(page.getByTestId('track-slack-dm-connect')).toHaveCount(0);
  expect((await request.post(API, { data: {} })).status()).toBe(409);
});
