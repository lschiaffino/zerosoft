import { createHash, createHmac, randomBytes } from 'crypto';
import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from '@playwright/test';
import { PHONE, settle } from './responsive-audit';

/**
 * Track: avisos personales por DM de Slack (como Linear), con el Slack falso.
 * El admin (demo) conecta Slack al workspace; una persona del equipo prende
 * los mensajes en Ajustes de Track › Avisos (se la encuentra por su email) y
 * queda esperando la confirmación (puede mandarla de nuevo o cancelar). El
 * clic en el botón del DM, firmado a Interactivity como lo manda Slack, no
 * vincula nada; el link abierto con otra sesión tampoco. Con su sesión, el
 * link (token en el fragmento) muestra la cuenta y al confirmar queda
 * prendida. Después deja solo algunos tipos, y cuando le asignan un issue el
 * DM queda mandado (la cola de Slack, por el Slack de este workspace); un
 * comentario, que no eligió, no sale. A 1280 y a 390 sin scroll lateral, con
 * áreas de 40 px y capturas en los cinco aspectos, claro y oscuro (esperando
 * la confirmación, confirmando y prendida). Un vínculo de antes de la
 * confirmación queda en pausa: un solo aviso en la bandeja de la persona, sus
 * Ajustes ofrecen confirmarlo (el pedido de siempre) y la pantalla de
 * confirmar muestra el nombre del Slack que dio Slack y la cuenta.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const CRON = { authorization: 'Bearer e2e-cron' };
const API = '/api/track/notify-prefs/slack';
const INTERACTIONS = '/api/track/slack/interactions';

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

/** Sin scroll lateral, áreas de 40 px y una captura por aspecto, claro y oscuro (a 390, en el teléfono). */
async function phoneShots(p: Page, name: string, buttons: string[]) {
  const section = p.getByTestId('track-slack-dm');
  await section.scrollIntoViewIfNeeded();
  for (const scheme of ['light', 'dark'] as const) {
    await p.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await p.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(p);
      await noHorizontalScroll(p);
      for (const b of buttons) await tallEnough(p.getByTestId(b));
      await section.scrollIntoViewIfNeeded();
      await shot(p, `track-slack-dms-390-${name}-${look}-${scheme}`);
    }
  }
  await p.evaluate(() => document.documentElement.removeAttribute('data-look'));
  await p.emulateMedia({ colorScheme: 'light' });
}

/** Un clic en "Yes, it's me" firmado como lo manda Slack (block_actions a Interactivity). */
async function slackClick(request: APIRequestContext, input: { team: string; user: string; token: string }) {
  const payload = {
    type: 'block_actions',
    team: { id: input.team },
    user: { id: input.user },
    channel: { id: 'D0E2E' },
    container: { channel_id: 'D0E2E', message_ts: '1700000000.000100' },
    message: { ts: '1700000000.000100' },
    actions: [{ action_id: 'track_dm_confirm', value: input.token }],
  };
  const body = new URLSearchParams({ payload: JSON.stringify(payload) }).toString();
  const ts = Math.floor(Date.now() / 1000);
  const sig = `v0=${createHmac('sha256', 'fake-signing-secret').update(`v0:${ts}:${body}`).digest('hex')}`;
  return request.post(INTERACTIONS, {
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-slack-request-timestamp': String(ts), 'x-slack-signature': sig },
    data: body,
  });
}

async function linkRow(userId: string) {
  return (await sql('SELECT workspace_id, slack_team_id, slack_user_id FROM track_slack_links WHERE user_id = ?', [userId]))[0];
}

async function requestRow(userId: string) {
  return (await sql('SELECT workspace_id, slack_team_id, slack_user_id, token_hash FROM track_slack_link_requests WHERE user_id = ?', [userId]))[0];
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

    // Prender: se la busca en el Slack del workspace por su email y queda esperando la confirmación desde Slack.
    const postConnect = async (testId: string) => {
      const res = p.waitForResponse((r) => r.url().endsWith(API) && r.request().method() === 'POST');
      await p.getByTestId(testId).click();
      expect((await res).status()).toBe(200);
    };
    await postConnect('track-slack-dm-connect');
    await expect(section).toHaveAttribute('data-state', 'pending');
    await expect(p.getByTestId('track-slack-dm-pending')).toBeVisible();
    const pending = await requestRow(person.id);
    expect(pending?.workspace_id).toBe(slackRow.workspace_id);
    expect(String(pending?.slack_user_id)).toMatch(/^U[0-9A-F]{10}$/);
    expect(String(pending?.token_hash)).toMatch(/^[0-9a-f]{64}$/);
    expect(await linkRow(person.id)).toBeUndefined();
    // Cancelar vuelve a apagado; pedirlo de nuevo y mandarlo otra vez cambian el token.
    // Cancelar solo borra el pedido: DELETE ?pending=1.
    const cancelled = p.waitForResponse((r) => new URL(r.url()).pathname === API && r.request().method() === 'DELETE');
    await p.getByTestId('track-slack-dm-cancel').click();
    expect((await cancelled).status()).toBe(200);
    await expect(section).toHaveAttribute('data-state', 'unlinked');
    expect(await requestRow(person.id)).toBeUndefined();
    await postConnect('track-slack-dm-connect');
    await expect(section).toHaveAttribute('data-state', 'pending');
    const firstHash = (await requestRow(person.id))?.token_hash;
    await postConnect('track-slack-dm-resend');
    await expect(p.getByTestId('track-slack-dm-problem')).not.toBeEmpty();
    await expect(section).toHaveAttribute('data-state', 'pending');
    const slackUser = String((await requestRow(person.id))?.slack_user_id);
    expect((await requestRow(person.id))?.token_hash).not.toBe(firstHash);
    await noHorizontalScroll(p);
    await p.close();

    // 390 en un teléfono (tacto), esperando la confirmación: sin scroll lateral, áreas de 40 px y los cinco aspectos.
    const phoneCtx = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
    await phoneCtx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
    contexts.push(phoneCtx);
    const p2 = await phoneCtx.newPage();
    // Con next dev el servidor se puede reiniciar justo ahí (memoria): se vuelve a abrir.
    await expect(async () => {
      await p2.goto('/en/app/track/settings?tab=notifications', { waitUntil: 'networkidle' });
    }).toPass({ timeout: 120_000 });
    await phonePending(p2);

    // El token del DM solo viaja a Slack: la prueba pone uno propio (su hash, como el servidor) en el pedido.
    const token = randomBytes(32).toString('base64url');
    await sql('UPDATE track_slack_link_requests SET token_hash = ? WHERE user_id = ?', [createHash('sha256').update(token).digest('hex'), person.id]);
    // El clic en el botón llega firmado a Interactivity: contesta el 200 y no vincula nada (con firma mala, 401).
    const forged = await request.post(INTERACTIONS, {
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-slack-request-timestamp': String(Math.floor(Date.now() / 1000)), 'x-slack-signature': 'v0=00' },
      data: new URLSearchParams({ payload: '{}' }).toString(),
    });
    expect(forged.status()).toBe(401);
    expect((await slackClick(request, { team: 'T_FAKE', user: slackUser, token })).status()).toBe(200);
    expect(await linkRow(person.id)).toBeUndefined();
    // Otra persona (el demo) con el link en su sesión: nada.
    expect((await request.post(`${API}/confirm`, { data: { token } })).status()).toBe(404);
    expect(await linkRow(person.id)).toBeUndefined();
    expect(await requestRow(person.id)).toBeDefined();

    // Su sesión abre el link del DM: el token sale de la barra, ve la cuenta y confirma.
    await expect(async () => {
      // Como llega desde Slack: una carga nueva de la página (no un cambio de fragmento en la misma).
      await p2.goto('about:blank');
      await p2.goto(`/en/app/track/settings?tab=notifications#slack-confirm=${token}`, { waitUntil: 'networkidle' });
      await expect(p2.getByTestId('track-slack-dm')).toHaveAttribute('data-state', 'confirm', { timeout: 15_000 });
    }).toPass({ timeout: 120_000 });
    await expect.poll(() => p2.url()).not.toContain(token);
    // Next conserva su estado del historial (Atrás sigue andando) y su propia URL tampoco lo tiene: un refresh del
    // router no lo vuelve a poner en la barra.
    expect(await p2.evaluate(() => Boolean((window.history.state as { __NA?: boolean } | null)?.__NA))).toBe(true);
    await p2.evaluate(() => (window as unknown as { next?: { router?: { refresh: () => void } } }).next?.router?.refresh());
    await p2.waitForLoadState('networkidle');
    expect(p2.url()).not.toContain(token);
    expect(await p2.evaluate(() => window.location.hash)).toBe('');
    await expect(p2.getByTestId('track-slack-dm-confirm-who')).toBeVisible();
    await phoneShots(p2, 'confirm', ['track-slack-dm-confirm', 'track-slack-dm-not-me']);
    const confirmed = p2.waitForResponse((r) => r.url().endsWith(`${API}/confirm`) && r.request().method() === 'POST');
    await p2.getByTestId('track-slack-dm-confirm').click();
    expect((await confirmed).status()).toBe(200);
    await expect(p2.getByTestId('track-slack-dm')).toHaveAttribute('data-state', 'on');
    expect(await linkRow(person.id)).toMatchObject({ workspace_id: slackRow.workspace_id, slack_user_id: slackUser });
    expect(await requestRow(person.id)).toBeUndefined();
    // El mismo link otra vez no hace nada más.
    expect((await person.ctx.request.post(`${API}/confirm`, { data: { token } })).status()).toBe(404);

    // A 1280: solo asignados y menciones.
    const p1 = await person.ctx.newPage();
    await p1.setViewportSize({ width: 1280, height: 800 });
    await expect(async () => {
      await p1.goto('/en/app/track/settings?tab=notifications', { waitUntil: 'networkidle' });
      await expect(p1.getByTestId('track-slack-dm')).toHaveAttribute('data-state', 'on', { timeout: 15_000 });
    }).toPass({ timeout: 120_000 });
    await expect(p1.getByTestId('track-slack-dm-status')).toBeVisible();
    await typesOnly(p1);

    await p1.close();

    // 390 en el teléfono, antes del cron: cambiar un tipo y guardar, sin scroll lateral, áreas de 40 px y los cinco aspectos.
    await expect(async () => {
      await p2.reload({ waitUntil: 'networkidle' });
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

  async function typesOnly(p: Page) {
    const section = p.getByTestId('track-slack-dm');
    for (const ty of ['comments', 'status', 'reminders']) await p.getByTestId(`track-slack-dm-type-${ty}`).uncheck();
    await expect(p.getByTestId('track-slack-dm-type-assigned')).toBeChecked();
    const saved = p.waitForResponse((r) => r.url().endsWith(API) && r.request().method() === 'PUT');
    await section.locator('button[type="submit"]').click();
    expect((await saved).status()).toBe(200);
    const prefs = (await sql('SELECT slack_enabled, slack_types FROM track_notify_prefs WHERE user_id = ?', [person.id]))[0];
    expect(prefs?.slack_enabled).toBe(1);
    expect(JSON.parse(String(prefs?.slack_types))).toEqual(['assigned', 'mentions']);
    await noHorizontalScroll(p);
  }

  async function phonePending(p: Page) {
    await expect(p.getByTestId('track-slack-dm')).toHaveAttribute('data-state', 'pending', { timeout: 60_000 });
    await phoneShots(p, 'pending', ['track-slack-dm-resend', 'track-slack-dm-cancel']);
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

test('Slack DMs: una cuenta vinculada antes de la confirmación queda en pausa hasta confirmarla (390)', async ({ request, browser, baseURL }) => {
  test.setTimeout(600_000);
  const install = await request.get('/api/track/slack/install', { maxRedirects: 0 });
  expect(install.status(), await install.text()).toBeGreaterThanOrEqual(300);
  const slackRow = (await sql(
    "SELECT workspace_id, slack_team_id, slack_team_name FROM track_slack WHERE installed_by = (SELECT id FROM users WHERE email = 'demo@zerosoft.ai') LIMIT 1",
  ))[0];
  expect(slackRow?.workspace_id).toBeTruthy();
  const email = `slackre-${uid()}@example.test`;
  const person = await joinAs(request, browser, baseURL!, email);
  const contexts = [person.ctx];
  // La cuenta que el Slack falso tiene para ese email (lib/track-slack, fakeResponse de users.lookupByEmail).
  const slackUser = `U${createHash('sha256').update(email).digest('hex').slice(0, 10).toUpperCase()}`;
  const handle = email.split('@')[0].replace(/[^a-z0-9._-]/g, '').slice(0, 21);
  const notices = () => sql("SELECT href, read_at FROM notifications WHERE user_id = ? AND source_type = 'track_slack_dm'", [person.id]);
  try {
    // Un vínculo como los de antes de la confirmación (solo por email, sin confirmed_at), con los DMs prendidos.
    await sql(
      "INSERT INTO track_slack_links (user_id, workspace_id, slack_team_id, slack_user_id, slack_handle, created_at) VALUES (?, ?, ?, ?, ?, datetime('now', '-2 days'))",
      [person.id, String(slackRow.workspace_id), String(slackRow.slack_team_id), slackUser, handle],
    );
    await sql(
      "INSERT INTO track_notify_prefs (user_id, email_mode, slack_enabled, slack_cursor_at) VALUES (?, 'off', 1, ?) ON CONFLICT(user_id) DO UPDATE SET slack_enabled = 1",
      [person.id, new Date().toISOString()],
    );

    // El cron le deja un solo aviso en Track (aunque vuelva a correr), con el link a Ajustes › Avisos.
    await expect
      .poll(
        async () => {
          // Con next dev, compilar el cron puede reiniciar el servidor: ese pedido se corta y se vuelve a pedir.
          await request.get('/api/cron/minute', { headers: CRON, timeout: 150_000 }).catch(() => null);
          return (await notices()).length;
        },
        { timeout: 300_000, intervals: [3_000, 5_000, 5_000] },
      )
      .toBeGreaterThan(0);
    await request.get('/api/cron/minute', { headers: CRON, timeout: 150_000 }).catch(() => null);
    const settingsHref = `/app/track/settings?tab=notifications&ws=${encodeURIComponent(String(slackRow.workspace_id))}`;
    expect((await notices()).map((n) => [n.href, n.read_at])).toEqual([[settingsHref, null]]);
    // Lo ve ella en su bandeja; el demo, del mismo workspace, no.
    type InboxRows = { rows: Array<{ source_type: string | null; href: string | null }> };
    const mine = await ok<InboxRows>(person.ctx.request.get('/api/notifications/inbox?limit=100'));
    expect(mine.rows.filter((r) => r.source_type === 'track_slack_dm').map((r) => r.href)).toEqual([settingsHref]);
    const demo = await ok<InboxRows>(request.get('/api/notifications/inbox?limit=100'));
    expect(demo.rows.filter((r) => r.source_type === 'track_slack_dm')).toHaveLength(0);
    // Nada salió a esa cuenta: ni avisos ni el DM de confirmación (no lo pidió).
    expect(await dmRows(person.id)).toHaveLength(0);
    expect(await requestRow(person.id)).toBeUndefined();

    // 390 en un teléfono: "Confirmá tu cuenta de Slack", sin scroll lateral, áreas de 40 px y los cinco aspectos.
    const phoneCtx = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
    await phoneCtx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
    contexts.push(phoneCtx);
    const p = await phoneCtx.newPage();
    await expect(async () => {
      await p.goto('/en/app/track/settings?tab=notifications', { waitUntil: 'networkidle' });
      await expect(p.getByTestId('track-slack-dm')).toHaveAttribute('data-state', 'reconfirm', { timeout: 15_000 });
    }).toPass({ timeout: 120_000 });
    await expect(p.getByTestId('track-slack-dm-paused')).toBeVisible();
    await phoneShots(p, 'reconfirm', ['track-slack-dm-reconfirm', 'track-slack-dm-disconnect']);

    // El botón arranca el pedido de siempre: un DM de confirmación a esa cuenta y queda esperando.
    const asked = p.waitForResponse((r) => r.url().endsWith(API) && r.request().method() === 'POST');
    await p.getByTestId('track-slack-dm-reconfirm').click();
    expect((await asked).status()).toBe(200);
    await expect(p.getByTestId('track-slack-dm')).toHaveAttribute('data-state', 'pending');
    expect(await requestRow(person.id)).toMatchObject({ workspace_id: slackRow.workspace_id, slack_user_id: slackUser });

    // Su sesión abre el link del DM: ve el workspace de Slack (el nombre que dio Slack) y la cuenta, y confirma.
    const token = randomBytes(32).toString('base64url');
    await sql('UPDATE track_slack_link_requests SET token_hash = ? WHERE user_id = ?', [createHash('sha256').update(token).digest('hex'), person.id]);
    await expect(async () => {
      await p.goto('about:blank');
      await p.goto(`/en/app/track/settings?tab=notifications#slack-confirm=${token}`, { waitUntil: 'networkidle' });
      await expect(p.getByTestId('track-slack-dm')).toHaveAttribute('data-state', 'confirm', { timeout: 15_000 });
    }).toPass({ timeout: 120_000 });
    await expect(p.getByTestId('track-slack-dm-confirm-team')).toHaveText(String(slackRow.slack_team_name));
    await expect(p.getByTestId('track-slack-dm-confirm-handle')).toHaveText(`@${handle}`);
    await phoneShots(p, 'reconfirm-confirm', ['track-slack-dm-confirm', 'track-slack-dm-not-me']);
    const confirmed = p.waitForResponse((r) => r.url().endsWith(`${API}/confirm`) && r.request().method() === 'POST');
    await p.getByTestId('track-slack-dm-confirm').click();
    expect((await confirmed).status()).toBe(200);
    await expect(p.getByTestId('track-slack-dm')).toHaveAttribute('data-state', 'on');
    const link = (await sql('SELECT slack_user_id, confirmed_at FROM track_slack_links WHERE user_id = ?', [person.id]))[0];
    expect(link?.slack_user_id).toBe(slackUser);
    expect(link?.confirmed_at).toBeTruthy();
    // El aviso de la pausa queda leído.
    expect((await notices()).every((n) => n.read_at)).toBe(true);
  } finally {
    for (const c of contexts) await c.close().catch(() => undefined);
    await request.delete('/api/track/integrations/slack');
    await sql("DELETE FROM team_members WHERE team_id IN (SELECT id FROM teams WHERE owner_id = 'demo') AND user_id = ?", [person.id]);
    await sql("UPDATE team_invites SET status = 'revoked' WHERE email = ?", [email]);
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
