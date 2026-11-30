/**
 * Track: avisos personales por DM de Slack (lib/track-slack-dm.ts y
 * /api/track/notify-prefs/slack). Acceso por mirada (anónimo, token delegado,
 * otro workspace, invitada, miembro, dueño), la confirmación con la sesión de
 * la persona (un solo DM con el link, el clic en Slack solo no vincula, la
 * sesión correcta confirma una vez, y lo que no vincula nada: otra persona,
 * otro workspace, anónimo, delegado, vencido, reusado, inventado, cancelado,
 * reemplazado; un vínculo anterior sigue andando hasta confirmar) y
 * envío: tipos elegidos, dos corridas del cron a la vez, un team que pasó a
 * privado, una persona en dos workspaces (cada aviso por el Slack de su
 * workspace), sin vínculo, Slack desconectado, búsqueda sin cuenta y cuenta
 * que ya no está. Datos inventados; el Slack es el falso (SLACK_FAKE), salvo
 * una prueba con fetch simulado.
 */
import { createHash } from 'crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@/lib/session';
import type { UserRow } from '@/lib/db';
import { getDb } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createIssue, createProject } from '@/lib/track-data';
import { setGuest } from '@/lib/track-access';
import { createNotification } from '@/lib/notifications';
import { runAsDelegated } from '@/lib/mcp/identity';
import { IntegrationSkip, listIntegrationEvents } from '@/lib/track-integrations';
import { disconnectSlack, fakeSlackCalls, handleSlackInteraction, saveSlackConnection, signSlackBody, slackSigningSecret } from '@/lib/track-slack';
import {
  confirmSlackDmLink,
  connectSlackDm,
  disconnectSlackDm,
  dmCategory,
  getSlackLink,
  purgeStaleSlackDmPending,
  runSlackDm,
  sendSlackNotifications,
  setSlackDmPrefs,
  slackDmMessage,
  slackDmState,
} from '@/lib/track-slack-dm';
import { makeUser } from './helpers';

process.env.SLACK_FAKE = '1';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

const route = await import('@/app/api/track/notify-prefs/slack/route');
const confirmRoute = await import('@/app/api/track/notify-prefs/slack/confirm/route');
const interactions = await import('@/app/api/track/slack/interactions/route');

const rand = () => crypto.randomUUID().slice(0, 6);
const later = () => new Date(Date.now() + 10_000);
const past = () => new Date(Date.now() - 60_000);

function req(method: string, body?: unknown): Request {
  return new Request('http://x/api/track/notify-prefs/slack', {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function call(user: SessionUser | null, run: () => Promise<Response>): Promise<{ status: number; body: Record<string, unknown> }> {
  session.user = user;
  const res = await run();
  return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

/** Un workspace (equipo) con dueño y miembro, un team de Track y Slack conectado. */
async function workspace(label: string, opts: { memberLabel?: string; slack?: boolean } = {}) {
  const owner = await makeUser(`${label}-owner`);
  const member = await makeUser(opts.memberLabel ?? `${label}-member`);
  const team = await createTeam(owner.id, 'Acme');
  await addMember(team.id, member.id, 'member');
  const project = await createProject(owner.id, team.id, { name: 'Alpha', slug: `s${rand()}` });
  const slackTeam = `T${rand().toUpperCase()}`;
  if (opts.slack !== false) {
    await saveSlackConnection(team.id, { teamId: slackTeam, teamName: 'Acme Slack', botToken: 'xoxb-test', botUserId: 'UB', installedBy: owner.id });
  }
  const as = (u: UserRow): SessionUser =>
    (u.id === owner.id ? { ...owner, team, role: 'owner', apps: '*' } : { ...owner, actingUser: u, team, role: 'member', apps: '*' }) as unknown as SessionUser;
  return { owner, member, team, project, slackTeam, as };
}

async function issueIn(projectId: string, creatorId: string, title = 'Checkout fails') {
  return createIssue(projectId, creatorId, { title });
}

async function notify(userId: string, issue: { id: string; identifier: string; title: string }, type: 'assigned' | 'comment' | 'mention' | 'status_change' | 'track_reminder' = 'assigned', sourceType = 'track_issue') {
  return createNotification({
    userId,
    type,
    title: 'x',
    body: issue.title,
    href: `/app/track/issues/${issue.id}`,
    sourceType,
    sourceId: issue.id,
    meta: { actorName: 'Ana', issueIdentifier: issue.identifier },
  });
}

async function dms(userId: string) {
  return (await getDb()
    .prepare(
      "SELECT id, workspace_id, status, payload, last_error FROM track_integration_outbox WHERE provider = 'slack' AND kind = 'dm' AND json_extract(payload, '$.userId') = ? ORDER BY created_at, rowid",
    )
    .all(userId)) as Array<{ id: string; workspace_id: string; status: string; payload: string; last_error: string | null }>;
}

const notificationOf = (row: { payload: string }) => (JSON.parse(row.payload) as { notificationId: string }).notificationId;

async function prefsRow(userId: string) {
  return (await getDb().prepare('SELECT slack_enabled, slack_types FROM track_notify_prefs WHERE user_id = ?').get(userId)) as
    | { slack_enabled: number; slack_types: string | null }
    | undefined;
}

async function linkRow(userId: string, workspaceId: string) {
  return (await getDb()
    .prepare('SELECT slack_team_id, slack_user_id, slack_handle, confirmed_at FROM track_slack_links WHERE user_id = ? AND workspace_id = ?')
    .get(userId, workspaceId)) as { slack_team_id: string; slack_user_id: string; slack_handle: string; confirmed_at: string | null } | undefined;
}

async function requestRow(userId: string, workspaceId: string) {
  return (await getDb()
    .prepare('SELECT slack_team_id, slack_user_id, slack_handle, token_hash, expires_at, dm_channel, dm_ts FROM track_slack_link_requests WHERE user_id = ? AND workspace_id = ?')
    .get(userId, workspaceId)) as
    | { slack_team_id: string; slack_user_id: string; slack_handle: string; token_hash: string; expires_at: string; dm_channel: string | null; dm_ts: string | null }
    | undefined;
}

type Blocks = Array<{ type: string; text?: { type: string; text: string }; elements?: Array<{ action_id?: string; url?: string; value?: string; text?: { text: string } }> }>;

/** Los DMs de confirmación que el Slack falso le mandó a esa cuenta desde ese workspace (en orden), con el token del link. */
function confirmDms(workspaceId: string, slackUserId: string) {
  return fakeSlackCalls
    .filter((c) => c.workspaceId === workspaceId && c.method === 'chat.postMessage' && c.body.channel === slackUserId)
    .map((c) => ({ text: String(c.body.text), blocks: c.body.blocks as Blocks }))
    .filter((m) => m.blocks.some((b) => b.elements?.some((e) => e.action_id === 'track_dm_confirm')))
    .map((m) => {
      const button = m.blocks.find((b) => b.type === 'actions')!.elements!.find((e) => e.action_id === 'track_dm_confirm')!;
      const url = String(button.url ?? '');
      return { ...m, url, token: /#slack-confirm=([A-Za-z0-9_-]+)$/.exec(url)?.[1] ?? '', button: button.text?.text ?? '', value: button.value };
    });
}

function lastConfirmDm(workspaceId: string, slackUserId: string) {
  const all = confirmDms(workspaceId, slackUserId);
  expect(all.length).toBeGreaterThan(0);
  return all[all.length - 1];
}

/** Los chat.update del Slack falso en ese workspace (el DM que pasa a "Confirmed"). */
const updates = (workspaceId: string) => fakeSlackCalls.filter((c) => c.workspaceId === workspaceId && c.method === 'chat.update');

function confirmReq(body: unknown, contentType = 'application/json'): Request {
  return new Request('http://x/api/track/notify-prefs/slack/confirm', {
    method: 'POST',
    headers: { 'content-type': contentType },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

/** Vincula como lo haría la persona: pide el vínculo, llega el DM y abre el link con su sesión. */
async function linkAndConfirm(workspaceId: string, userId: string, now?: Date) {
  expect(await connectSlackDm(workspaceId, userId, { now })).toEqual({ ok: true, status: 'pending' });
  const request = (await requestRow(userId, workspaceId))!;
  const dm = lastConfirmDm(workspaceId, request.slack_user_id);
  expect(await confirmSlackDmLink(workspaceId, userId, dm.token, { now })).toEqual({ ok: true });
  return request.slack_user_id;
}

/** Un clic en el botón del DM como lo manda Slack (block_actions). */
function slackClick(team: string, user: string, token: string) {
  return {
    type: 'block_actions',
    team: { id: team },
    user: { id: user },
    channel: { id: 'D0TEST' },
    message: { ts: '1700000000.000100' },
    actions: [{ action_id: 'track_dm_confirm', value: token }],
  };
}

afterEach(() => {
  session.user = null;
});

describe('Slack DMs: quién puede vincular y ver', () => {
  it('anónimo y token delegado: 401 en todo', async () => {
    const w = await workspace('dma');
    for (const run of [
      () => route.GET(),
      () => route.POST(req('POST', {})),
      () => route.PUT(req('PUT', { enabled: false })),
      () => route.DELETE(req('DELETE')),
      () => confirmRoute.POST(confirmReq({ token: 'x'.repeat(43) })),
    ]) {
      expect((await call(null, run)).status).toBe(401);
    }
    session.user = w.as(w.member);
    const delegated = await runAsDelegated({ real: w.member, pinnedTeamId: w.team.id, apiPath: '/api/track/notify-prefs/slack' }, () => route.GET());
    expect(delegated.status).toBe(401);
    const delegatedPost = await runAsDelegated({ real: w.member, pinnedTeamId: w.team.id, apiPath: '/api/track/notify-prefs/slack' }, () => route.POST(req('POST', {})));
    expect(delegatedPost.status).toBe(401);
    expect(await getSlackLink(w.member.id, w.team.id)).toBeUndefined();
  });

  it('miembro: se vincula por su email, elige tipos y desvincula; el dueño no ve su vínculo', async () => {
    const w = await workspace('dmm');
    const member = w.as(w.member);
    const before = await call(member, () => route.GET());
    expect(before.status).toBe(200);
    expect(before.body).toMatchObject({ available: true, link: null, enabled: false, teamName: 'Acme Slack' });

    const asked = await call(member, () => route.POST(req('POST', { locale: 'es' })));
    expect(asked.status).toBe(200);
    // Pendiente hasta que confirme con su sesión (el link del DM).
    expect(asked.body).toMatchObject({ link: null, enabled: false });
    expect((asked.body.pending as { handle: string }).handle).toBe(w.member.email.split('@')[0].slice(0, 21));
    expect(await getSlackLink(w.member.id, w.team.id)).toBeUndefined();
    const pending = (await requestRow(w.member.id, w.team.id))!;
    expect(pending.slack_team_id).toBe(w.slackTeam);
    expect(pending.slack_user_id).toMatch(/^U[0-9A-F]{10}$/);
    const dm = lastConfirmDm(w.team.id, pending.slack_user_id);
    const linked = await call(member, () => confirmRoute.POST(confirmReq({ token: dm.token, locale: 'es' })));
    expect(linked.status).toBe(200);
    expect(linked.body).toMatchObject({ enabled: true, pending: null });
    expect((linked.body.link as { handle: string }).handle).toBe(pending.slack_handle);
    const link = await getSlackLink(w.member.id, w.team.id);
    expect(link?.slack_team_id).toBe(w.slackTeam);
    expect(link?.slack_user_id).toBe(pending.slack_user_id);

    const typed = await call(member, () => route.PUT(req('PUT', { types: ['assigned', 'mentions'] })));
    expect(typed.status).toBe(200);
    expect(typed.body.types).toEqual(['assigned', 'mentions']);
    expect((await call(member, () => route.PUT(req('PUT', { types: [] })))).status).toBe(400);
    expect((await call(member, () => route.PUT(req('PUT', { types: ['everything'] })))).status).toBe(400);

    // El dueño mira el mismo workspace: no ve la cuenta del miembro.
    const ownerView = await call(w.as(w.owner), () => route.GET());
    expect(ownerView.body.link).toBeNull();
    expect(ownerView.body.pending).toBeNull();
    expect(JSON.stringify(ownerView.body)).not.toContain(link!.slack_user_id);
    expect(ownerView.body.email).toBe(w.owner.email);

    const off = await call(member, () => route.DELETE(req('DELETE')));
    expect(off.status).toBe(200);
    expect(off.body).toMatchObject({ link: null, enabled: false });
    expect(await getSlackLink(w.member.id, w.team.id)).toBeUndefined();
    expect((await prefsRow(w.member.id))?.slack_enabled).toBe(0);
  });

  it('dueño: se vincula igual; prender sin vínculo es 409', async () => {
    const w = await workspace('dmo');
    const owner = w.as(w.owner);
    expect((await call(owner, () => route.PUT(req('PUT', { enabled: true })))).status).toBe(409);
    const asked = await call(owner, () => route.POST(req('POST', {})));
    expect(asked.status).toBe(200);
    expect(asked.body).toMatchObject({ enabled: false, link: null });
    // Pendiente no es vínculo: prenderlo a mano sigue siendo 409.
    expect((await call(owner, () => route.PUT(req('PUT', { enabled: true })))).status).toBe(409);
    const row = (await requestRow(w.owner.id, w.team.id))!;
    const confirmed = await call(owner, () => confirmRoute.POST(confirmReq({ token: lastConfirmDm(w.team.id, row.slack_user_id).token })));
    expect(confirmed.body.enabled).toBe(true);
    expect(await getSlackLink(w.owner.id, w.team.id)).toBeDefined();
    const off = await call(owner, () => route.PUT(req('PUT', { enabled: false })));
    expect(off.body).toMatchObject({ enabled: false });
    expect(await getSlackLink(w.owner.id, w.team.id)).toBeDefined();
  });

  it('otro workspace: no ve el Slack ajeno ni toca vínculos de otros', async () => {
    const w = await workspace('dmx');
    await linkAndConfirm(w.team.id, w.member.id);
    const stranger = await makeUser('dmx-stranger');
    const asStranger = { ...stranger, role: 'owner', apps: '*' } as unknown as SessionUser;
    const view = await call(asStranger, () => route.GET());
    expect(view.status).toBe(200);
    expect(view.body).toMatchObject({ available: false, reason: 'not_connected', teamName: null, link: null });
    expect(JSON.stringify(view.body)).not.toContain('Acme Slack');
    expect((await call(asStranger, () => route.POST(req('POST', {})))).status).toBe(409);
    expect((await call(asStranger, () => route.DELETE(req('DELETE')))).status).toBe(200);
    expect(await getSlackLink(w.member.id, w.team.id)).toBeDefined();
    // Con una sesión armada sobre el workspace ajeno (sin ser miembro): no vincula.
    const intruder = { ...w.owner, actingUser: stranger, team: w.team, role: 'member', apps: '*' } as unknown as SessionUser;
    expect((await call(intruder, () => route.POST(req('POST', {})))).status).toBe(403);
    expect(await getSlackLink(stranger.id, w.team.id)).toBeUndefined();
  });

  it('invitada de Track: no puede vincular ni prender', async () => {
    const w = await workspace('dmg');
    await setGuest(w.team.id, w.member.email, [w.project.id], w.owner.id);
    const guest = w.as(w.member);
    const view = await call(guest, () => route.GET());
    expect(view.body).toMatchObject({ available: false, reason: 'guest', link: null, pending: null });
    expect(JSON.stringify(view.body)).not.toContain('Acme Slack');
    expect((await call(guest, () => route.POST(req('POST', {})))).status).toBe(403);
    expect((await call(guest, () => route.PUT(req('PUT', { enabled: true })))).status).toBe(403);
    expect(await getSlackLink(w.member.id, w.team.id)).toBeUndefined();
    expect(await requestRow(w.member.id, w.team.id)).toBeUndefined();
  });

  it('sin cuenta de Slack con su email: lo dice y no prende nada', async () => {
    const w = await workspace('dmn', { memberLabel: 'dmn-noslack' });
    const res = await call(w.as(w.member), () => route.POST(req('POST', {})));
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('no_match');
    expect(res.body.state).toMatchObject({ available: true, link: null, pending: null, enabled: false, email: w.member.email });
    expect(await requestRow(w.member.id, w.team.id)).toBeUndefined();
    expect(await getSlackLink(w.member.id, w.team.id)).toBeUndefined();
    expect((await prefsRow(w.member.id))?.slack_enabled ?? 0).toBe(0);
  });

  it('sin Slack conectado al workspace: explicado y apagado', async () => {
    const w = await workspace('dmd', { slack: false });
    const view = await call(w.as(w.member), () => route.GET());
    expect(view.body).toMatchObject({ available: false, reason: 'not_connected' });
    expect((await call(w.as(w.member), () => route.POST(req('POST', {})))).status).toBe(409);
  });
});

describe('Slack DMs: confirmación con la sesión de la persona', () => {
  const sha = (t: string) => createHash('sha256').update(t).digest('hex');
  const forged = () => crypto.randomUUID().replace(/-/g, '').padEnd(43, 'x').slice(0, 43);

  it('pendiente: un solo DM con el link a Track, sin nada privado, y ningún aviso', async () => {
    const w = await workspace('dcp');
    const issue = await issueIn(w.project.id, w.owner.id, 'Secret roadmap item');
    const before = new Date();
    const asked = await call(w.as(w.member), () => route.POST(req('POST', { locale: 'es' })));
    expect(asked.status).toBe(200);
    expect(asked.body).toMatchObject({ link: null, enabled: false });
    expect(await linkRow(w.member.id, w.team.id)).toBeUndefined();
    const request = (await requestRow(w.member.id, w.team.id))!;
    const sent = confirmDms(w.team.id, request.slack_user_id);
    expect(sent).toHaveLength(1);
    const dm = sent[0];
    // Se guarda solo el hash del token, y vence en 24 h. El DM quedó anotado para cambiarlo al confirmar.
    expect(dm.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(request.token_hash).toBe(sha(dm.token));
    expect(JSON.stringify(request)).not.toContain(dm.token);
    const expires = Date.parse(request.expires_at) - before.getTime();
    expect(expires).toBeGreaterThan(23.9 * 3600_000);
    expect(expires).toBeLessThan(24.1 * 3600_000);
    expect(request.dm_channel).toBe(request.slack_user_id);
    expect(request.dm_ts).toBeTruthy();
    // Un link a Ajustes de Track con el token en el fragmento (no en la query), en su idioma.
    expect(dm.button).toBe('Confirmar en Track');
    expect(dm.value).toBeUndefined();
    expect(dm.url).toMatch(/^https?:\/\/[^/]+\/es\/app\/track\/settings\?tab=notifications#slack-confirm=[A-Za-z0-9_-]{43}$/);
    expect(dm.blocks[0].text).toMatchObject({ type: 'plain_text' });
    expect(dm.text).toContain('Acme');
    const all = JSON.stringify(dm);
    for (const secret of ['Secret roadmap', w.member.email, w.owner.email, w.member.name ?? 'x-none', w.project.id, issue.identifier]) expect(all).not.toContain(secret);

    // Sin confirmar no sale ningún aviso (ni por el cron ni desde la cola).
    const n = await notify(w.member.id, issue, 'assigned');
    await setSlackDmPrefs(w.member.id, { enabled: true }, past());
    await sendSlackNotifications({ now: later() });
    expect(await dms(w.member.id)).toHaveLength(0);
    await expect(runSlackDm(w.team.id, { notificationId: n.id, userId: w.member.id })).rejects.toThrow('not_linked');
    expect(fakeSlackCalls.filter((c) => c.workspaceId === w.team.id && c.method === 'chat.postMessage')).toHaveLength(1);
    // El log de la integración (lo ven los admins) no guarda el DM de confirmación.
    for (const e of await listIntegrationEvents(w.team.id, 'slack', 50)) {
      expect(e.summary).not.toContain(request.slack_user_id);
      expect(e.summary).not.toContain(dm.token);
    }
  });

  it('el clic en Slack solo no vincula nada: Interactivity contesta el 200 y nada más', async () => {
    const w = await workspace('dcs');
    await connectSlackDm(w.team.id, w.member.id);
    const request = (await requestRow(w.member.id, w.team.id))!;
    const token = lastConfirmDm(w.team.id, request.slack_user_id).token;
    expect(await handleSlackInteraction(slackClick(w.slackTeam, request.slack_user_id, token))).toBeNull();
    const body = new URLSearchParams({ payload: JSON.stringify(slackClick(w.slackTeam, request.slack_user_id, token)) }).toString();
    const ts = Math.floor(Date.now() / 1000);
    const post = (sig: string) =>
      interactions.POST(
        new Request('http://x/api/track/slack/interactions', {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-slack-request-timestamp': String(ts), 'x-slack-signature': sig },
          body,
        }),
      );
    expect((await post('v0=00')).status).toBe(401);
    expect((await post(signSlackBody(slackSigningSecret()!, body, ts))).status).toBe(200);
    expect(await getSlackLink(w.member.id, w.team.id)).toBeUndefined();
    expect(await requestRow(w.member.id, w.team.id)).toBeDefined();
    expect(updates(w.team.id)).toHaveLength(0);
  });

  it('la persona, con su sesión y en ese workspace, confirma una sola vez y el DM pasa a "Confirmed"', async () => {
    const w = await workspace('dcc');
    const issue = await issueIn(w.project.id, w.owner.id);
    const member = w.as(w.member);
    await connectSlackDm(w.team.id, w.member.id, { locale: 'pt' });
    const request = (await requestRow(w.member.id, w.team.id))!;
    const dm = lastConfirmDm(w.team.id, request.slack_user_id);
    const ok = await call(member, () => confirmRoute.POST(confirmReq({ token: dm.token, locale: 'pt' })));
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ enabled: true, pending: null, link: { handle: request.slack_handle } });
    expect(await linkRow(w.member.id, w.team.id)).toMatchObject({ slack_user_id: request.slack_user_id, slack_team_id: w.slackTeam, confirmed_at: expect.any(String) });
    expect(await requestRow(w.member.id, w.team.id)).toBeUndefined();
    const answered = updates(w.team.id);
    expect(answered).toHaveLength(1);
    expect(answered[0].body).toMatchObject({ channel: request.dm_channel, ts: request.dm_ts });
    expect(String(answered[0].body.text)).toContain('Confirmado');
    expect(JSON.stringify(answered[0].body.blocks)).not.toContain('track_dm_confirm');
    expect(confirmDms(w.team.id, request.slack_user_id)).toHaveLength(1);

    // Reusado: nada.
    const again = await call(member, () => confirmRoute.POST(confirmReq({ token: dm.token })));
    expect(again.status).toBe(404);
    expect(again.body.error).toBe('invalid_token');
    expect(updates(w.team.id)).toHaveLength(1);

    // Dos confirmaciones a la vez sobre un pedido nuevo: vincula una vez.
    await disconnectSlackDm(w.team.id, w.member.id);
    await connectSlackDm(w.team.id, w.member.id, { now: past() });
    const token2 = lastConfirmDm(w.team.id, request.slack_user_id).token;
    const twice = await Promise.all([1, 2].map(() => confirmSlackDmLink(w.team.id, w.member.id, token2, { now: past() })));
    expect(twice.map((r) => r.ok).sort()).toEqual([false, true]);

    // Ya vinculada a esa cuenta: volver a pedirlo no manda otro DM.
    expect(await connectSlackDm(w.team.id, w.member.id)).toEqual({ ok: true, status: 'active' });
    expect(confirmDms(w.team.id, request.slack_user_id)).toHaveLength(2);
    // Y ahora sí llegan los avisos.
    const n = await notify(w.member.id, issue, 'assigned');
    await sendSlackNotifications({ now: later() });
    expect((await dms(w.member.id)).map((r) => [notificationOf(r), r.status])).toEqual([[n.id, 'sent']]);
  });

  it('el link abierto por otra sesión (otra persona, otro workspace, anónimo, token delegado) no vincula nada', async () => {
    const w = await workspace('dcx');
    await connectSlackDm(w.team.id, w.member.id);
    const request = (await requestRow(w.member.id, w.team.id))!;
    const token = lastConfirmDm(w.team.id, request.slack_user_id).token;
    // Quien recibió el DM abre el link con su propia sesión: el dueño del workspace, alguien de otro, o nadie.
    const byOwner = await call(w.as(w.owner), () => confirmRoute.POST(confirmReq({ token })));
    expect(byOwner.status).toBe(404);
    expect(JSON.stringify(byOwner.body)).not.toContain(request.slack_handle);
    const stranger = await makeUser('dcx-stranger');
    expect((await call({ ...stranger, role: 'owner', apps: '*' } as unknown as SessionUser, () => confirmRoute.POST(confirmReq({ token })))).status).toBe(404);
    expect((await call(null, () => confirmRoute.POST(confirmReq({ token })))).status).toBe(401);
    session.user = w.as(w.member);
    const delegated = await runAsDelegated({ real: w.member, pinnedTeamId: w.team.id, apiPath: '/api/track/notify-prefs/slack/confirm' }, () =>
      confirmRoute.POST(confirmReq({ token })),
    );
    expect(delegated.status).toBe(401);
    // La misma persona, pero con la sesión en otro workspace suyo: tampoco.
    const other = await workspace('dcx2');
    await addMember(other.team.id, w.member.id, 'member');
    expect((await call(other.as(w.member), () => confirmRoute.POST(confirmReq({ token })))).status).toBe(404);
    for (const who of [w.owner.id, stranger.id]) for (const ws of [w.team.id, other.team.id]) expect(await linkRow(who, ws)).toBeUndefined();
    expect(await linkRow(w.member.id, other.team.id)).toBeUndefined();
    expect(await getSlackLink(w.member.id, w.team.id)).toBeUndefined();
    expect(updates(w.team.id)).toHaveLength(0);
    // Con su sesión y en ese workspace, sí.
    expect((await call(w.as(w.member), () => confirmRoute.POST(confirmReq({ token })))).status).toBe(200);
    expect((await getSlackLink(w.member.id, w.team.id))?.slack_user_id).toBe(request.slack_user_id);
  });

  it('vencido, inventado, mal formado, de otra persona, con otro Slack conectado o de una invitada: no vincula', async () => {
    const w = await workspace('dcv');
    const member = w.as(w.member);
    await connectSlackDm(w.team.id, w.member.id, { now: past() });
    await connectSlackDm(w.team.id, w.owner.id, { now: past() });
    const mine = (await requestRow(w.member.id, w.team.id))!;
    const token = lastConfirmDm(w.team.id, mine.slack_user_id).token;
    const ownerToken = lastConfirmDm(w.team.id, (await requestRow(w.owner.id, w.team.id))!.slack_user_id).token;
    const in25h = new Date(Date.now() + 25 * 3600_000);
    expect(await confirmSlackDmLink(w.team.id, w.member.id, token, { now: in25h })).toEqual({ ok: false, reason: 'invalid' });
    for (const t of [forged(), ownerToken, token.slice(0, 42), `${token}x`, '', 'a'.repeat(5000)]) {
      expect(await confirmSlackDmLink(w.team.id, w.member.id, t)).toEqual({ ok: false, reason: 'invalid' });
    }
    expect((await call(member, () => confirmRoute.POST(confirmReq({ token: forged() })))).status).toBe(404);
    expect((await call(member, () => confirmRoute.POST(confirmReq({ token: 'a'.repeat(200) })))).status).toBe(400);
    expect((await call(member, () => confirmRoute.POST(confirmReq({ token, extra: 1 })))).status).toBe(400);
    expect((await call(member, () => confirmRoute.POST(confirmReq(`token=${token}`, 'application/x-www-form-urlencoded')))).status).toBe(415);
    // El workspace ahora tiene otro Slack conectado (sin pasar por saveSlackConnection): el pedido del anterior no sirve.
    await getDb().prepare("UPDATE track_slack SET slack_team_id = 'T0SWAPPED' WHERE workspace_id = ?").run(w.team.id);
    expect(await confirmSlackDmLink(w.team.id, w.member.id, token)).toEqual({ ok: false, reason: 'invalid' });
    await getDb().prepare('UPDATE track_slack SET slack_team_id = ? WHERE workspace_id = ?').run(w.slackTeam, w.team.id);
    // Pasó a invitada antes de confirmar.
    await setGuest(w.team.id, w.member.email, [w.project.id], w.owner.id);
    expect((await call(member, () => confirmRoute.POST(confirmReq({ token })))).status).toBe(403);
    for (const who of [w.member.id, w.owner.id]) {
      expect(await linkRow(who, w.team.id)).toBeUndefined();
      expect((await prefsRow(who))?.slack_enabled ?? 0).toBe(0);
    }
    expect(updates(w.team.id)).toHaveLength(0);
    // Pasadas las 24 h los ajustes ya no lo muestran pendiente, y el cron borra los pedidos vencidos (no antes).
    expect((await slackDmState(w.team.id, w.owner.id, in25h)).pending).toBeNull();
    await purgeStaleSlackDmPending(new Date(Date.now() + 3600_000));
    expect(await requestRow(w.owner.id, w.team.id)).toBeDefined();
    await purgeStaleSlackDmPending(in25h);
    expect(await requestRow(w.owner.id, w.team.id)).toBeUndefined();
  });

  it('volver a pedirlo reemplaza el token; el anterior ya no sirve', async () => {
    const w = await workspace('dcr');
    const member = w.as(w.member);
    expect((await call(member, () => route.POST(req('POST', {})))).status).toBe(200);
    const slackUser = (await requestRow(w.member.id, w.team.id))!.slack_user_id;
    const first = lastConfirmDm(w.team.id, slackUser).token;
    const again = await call(member, () => route.POST(req('POST', {})));
    expect(again.status).toBe(200);
    expect(again.body.pending).toMatchObject({ handle: expect.any(String) });
    const second = lastConfirmDm(w.team.id, slackUser).token;
    expect(second).not.toBe(first);
    expect(confirmDms(w.team.id, slackUser)).toHaveLength(2);
    expect((await requestRow(w.member.id, w.team.id))?.token_hash).toBe(sha(second));
    expect(await getDb().prepare('SELECT COUNT(*) AS n FROM track_slack_link_requests WHERE user_id = ?').get(w.member.id)).toEqual({ n: 1 });
    expect((await call(member, () => confirmRoute.POST(confirmReq({ token: first })))).status).toBe(404);
    expect((await call(member, () => confirmRoute.POST(confirmReq({ token: second })))).status).toBe(200);
  });

  it('con un vínculo que ya andaba: sigue mandando hasta confirmar la cuenta nueva, y lo encolado antes no va a la nueva', async () => {
    const w = await workspace('dco');
    const issue = await issueIn(w.project.id, w.owner.id);
    await getDb()
      .prepare('INSERT INTO track_slack_links (user_id, workspace_id, slack_team_id, slack_user_id, slack_handle) VALUES (?, ?, ?, ?, ?)')
      .run(w.member.id, w.team.id, w.slackTeam, 'U0OLDACCOUNT', 'old');
    await setSlackDmPrefs(w.member.id, { enabled: true }, past());
    const old = (await getSlackLink(w.member.id, w.team.id))!;
    // Pide vincular otra cuenta (la que hoy tiene su email): la de antes sigue vinculada y prendida.
    expect(await connectSlackDm(w.team.id, w.member.id)).toEqual({ ok: true, status: 'pending' });
    const request = (await requestRow(w.member.id, w.team.id))!;
    expect(request.slack_user_id).not.toBe('U0OLDACCOUNT');
    expect((await getSlackLink(w.member.id, w.team.id))?.slack_user_id).toBe('U0OLDACCOUNT');
    expect((await prefsRow(w.member.id))?.slack_enabled).toBe(1);
    const state = await call(w.as(w.member), () => route.GET());
    expect(state.body).toMatchObject({ link: { handle: 'old' }, pending: { handle: request.slack_handle }, enabled: true });
    const n1 = await notify(w.member.id, issue, 'assigned');
    await sendSlackNotifications({ now: later() });
    expect((await dms(w.member.id)).map((r) => [notificationOf(r), r.status])).toEqual([[n1.id, 'sent']]);
    expect(fakeSlackCalls.some((c) => c.workspaceId === w.team.id && c.method === 'chat.postMessage' && c.body.channel === 'U0OLDACCOUNT')).toBe(true);
    // Cancelar el pedido deja el vínculo como estaba.
    expect((await call(w.as(w.member), () => route.DELETE(new Request('http://x/api/track/notify-prefs/slack?pending=1', { method: 'DELETE' })))).status).toBe(200);
    expect(await requestRow(w.member.id, w.team.id)).toBeUndefined();
    expect((await getSlackLink(w.member.id, w.team.id))?.slack_user_id).toBe('U0OLDACCOUNT');
    // Lo vuelve a pedir y confirma: ahora es la cuenta nueva; un DM encolado para la anterior no le llega a la nueva.
    await connectSlackDm(w.team.id, w.member.id);
    await confirmSlackDmLink(w.team.id, w.member.id, lastConfirmDm(w.team.id, request.slack_user_id).token);
    const fresh = (await getSlackLink(w.member.id, w.team.id))!;
    expect(fresh.slack_user_id).toBe(request.slack_user_id);
    expect(fresh.linked_at).not.toBe(old.linked_at);
    const n2 = await notify(w.member.id, issue, 'assigned');
    await expect(runSlackDm(w.team.id, { notificationId: n2.id, userId: w.member.id, linkedAt: old.linked_at })).rejects.toThrow('link_changed');
    await expect(runSlackDm(w.team.id, { notificationId: n2.id, userId: w.member.id, linkedAt: fresh.linked_at })).resolves.toBeUndefined();
  });

  it('si el DM de confirmación no sale, el vínculo de antes queda como estaba', async () => {
    const keys = ['SLACK_FAKE', 'SLACK_CLIENT_ID', 'SLACK_CLIENT_SECRET', 'SLACK_SIGNING_SECRET'] as const;
    const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    Object.assign(process.env, { SLACK_FAKE: '', SLACK_CLIENT_ID: 'test-client', SLACK_CLIENT_SECRET: 'test-secret', SLACK_SIGNING_SECRET: 'test-signing' });
    vi.stubGlobal('fetch', async (url: string | URL) => {
      if (String(url).endsWith('/users.lookupByEmail')) return Response.json({ ok: true, user: { id: 'U0NEWACCOUNT', name: 'new', profile: { display_name: 'new' } } });
      return Response.json({ ok: false, error: 'internal_error' });
    });
    try {
      const w = await workspace('dcf');
      await getDb()
        .prepare('INSERT INTO track_slack_links (user_id, workspace_id, slack_team_id, slack_user_id, slack_handle) VALUES (?, ?, ?, ?, ?)')
        .run(w.member.id, w.team.id, w.slackTeam, 'U0OLDACCOUNT', 'old');
      await setSlackDmPrefs(w.member.id, { enabled: true }, past());
      expect(await connectSlackDm(w.team.id, w.member.id)).toEqual({ ok: false, reason: 'slack_error' });
      expect((await getSlackLink(w.member.id, w.team.id))?.slack_user_id).toBe('U0OLDACCOUNT');
      expect(await requestRow(w.member.id, w.team.id)).toBeUndefined();
      expect((await prefsRow(w.member.id))?.slack_enabled).toBe(1);
    } finally {
      vi.unstubAllGlobals();
      for (const k of keys) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    }
  });

  it('cancelar borra el pedido y su link ya no sirve; pedirlo muchas veces tiene tope', async () => {
    const w = await workspace('dcd');
    const member = w.as(w.member);
    await call(member, () => route.POST(req('POST', {})));
    const slackUser = (await requestRow(w.member.id, w.team.id))!.slack_user_id;
    const token = lastConfirmDm(w.team.id, slackUser).token;
    const cancelled = await call(member, () => route.DELETE(new Request('http://x/api/track/notify-prefs/slack?pending=1', { method: 'DELETE' })));
    expect(cancelled.body).toMatchObject({ link: null, pending: null, enabled: false });
    expect(await requestRow(w.member.id, w.team.id)).toBeUndefined();
    expect((await call(member, () => confirmRoute.POST(confirmReq({ token })))).status).toBe(404);

    // Tope por persona (por minuto y por hora): no se le puede llenar el Slack de DMs a nadie.
    const other = await workspace('dcl');
    const statuses: number[] = [];
    for (let i = 0; i < 18; i++) statuses.push((await call(other.as(other.member), () => route.POST(req('POST', {})))).status);
    expect(statuses).toContain(429);
    const sentTo = (await requestRow(other.member.id, other.team.id))!.slack_user_id;
    expect(confirmDms(other.team.id, sentTo)).toHaveLength(statuses.filter((st) => st === 200).length);
  });
});

describe('Slack DMs: envío', () => {
  it('tipos: sale lo elegido y no lo demás; lo de antes de prenderlo no sale', async () => {
    const w = await workspace('dmt');
    const issue = await issueIn(w.project.id, w.owner.id);
    const old = await notify(w.member.id, issue, 'assigned');
    await getDb().prepare('UPDATE notifications SET created_at = ? WHERE id = ?').run(new Date(Date.now() - 5 * 60_000).toISOString(), old.id);
    await linkAndConfirm(w.team.id, w.member.id, past());
    await setSlackDmPrefs(w.member.id, { types: ['assigned'] });
    const assigned = await notify(w.member.id, issue, 'assigned');
    const comment = await notify(w.member.id, issue, 'comment', 'track_comment');
    await sendSlackNotifications({ now: later() });
    const rows = await dms(w.member.id);
    expect(rows.map(notificationOf)).toEqual([assigned.id]);
    expect(rows[0]).toMatchObject({ workspace_id: w.team.id, status: 'sent' });
    expect(rows.map(notificationOf)).not.toContain(comment.id);
    expect(rows.map(notificationOf)).not.toContain(old.id);
  });

  it('una edición masiva: como mucho 30 DMs por minuto y la asignación va primero', async () => {
    const w = await workspace('dmb');
    const issue = await issueIn(w.project.id, w.owner.id);
    await linkAndConfirm(w.team.id, w.member.id, past());
    for (let i = 0; i < 45; i++) await notify(w.member.id, issue, 'status_change');
    const assigned = await notify(w.member.id, issue, 'assigned');
    await sendSlackNotifications({ now: later(), budgetMs: 60_000 });
    const rows = await dms(w.member.id);
    expect(rows).toHaveLength(30);
    expect(rows.map(notificationOf)[0]).toBe(assigned.id);
    // Lo que quedó afuera no se manda en el próximo minuto (sigue en la bandeja).
    await sendSlackNotifications({ now: new Date(later().getTime() + 60_000) });
    expect(await dms(w.member.id)).toHaveLength(30);
  });

  it('volver a vincularse arranca de ahora: lo de mientras estaba desvinculada no llega de golpe', async () => {
    const w = await workspace('dmr');
    const issue = await issueIn(w.project.id, w.owner.id);
    await linkAndConfirm(w.team.id, w.member.id, past());
    // El workspace desconecta Slack: el vínculo se borra pero los DMs siguen prendidos.
    await getDb().prepare('DELETE FROM track_slack_links WHERE user_id = ?').run(w.member.id);
    const old = await notify(w.member.id, issue, 'assigned');
    await getDb().prepare('UPDATE notifications SET created_at = ? WHERE id = ?').run(new Date(Date.now() - 30 * 60_000).toISOString(), old.id);
    await sendSlackNotifications({ now: later() });
    await linkAndConfirm(w.team.id, w.member.id);
    await sendSlackNotifications({ now: later() });
    expect((await dms(w.member.id)).map(notificationOf)).not.toContain(old.id);
  });

  it('vincular pide JSON (un formulario de otra página no puede)', async () => {
    const w = await workspace('dmj');
    const form = new Request('http://x/api/track/notify-prefs/slack', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'locale=es' });
    expect((await call(w.as(w.member), () => route.POST(form))).status).toBe(415);
    expect(await getSlackLink(w.member.id, w.team.id)).toBeUndefined();
  });

  it('confirmar pide JSON de verdad y desde esta app: el truco del tipo text/plain y otro sitio no confirman', async () => {
    const w = await workspace('dmo');
    const member = w.as(w.member);
    expect((await call(member, () => route.POST(req('POST', { locale: 'en' })))).status).toBe(200);
    const pending = (await requestRow(w.member.id, w.team.id))!;
    const token = lastConfirmDm(w.team.id, pending.slack_user_id).token;
    const send = (headers: Record<string, string>) =>
      new Request('http://x/api/track/notify-prefs/slack/confirm', { method: 'POST', headers, body: JSON.stringify({ token }) });
    const refused: Array<Record<string, string>> = [
      { 'content-type': 'text/plain; application/json' },
      { 'content-type': 'application/json', origin: 'https://elsewhere.example' },
      { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' },
    ];
    const statuses = [];
    for (const headers of refused) statuses.push((await call(member, () => confirmRoute.POST(send(headers)))).status);
    expect(statuses).toEqual([415, 403, 403]);
    expect(await getSlackLink(w.member.id, w.team.id)).toBeUndefined();
    // Desde la propia app (mismo host), sí.
    const ok = await call(member, () => confirmRoute.POST(send({ 'content-type': 'application/json', origin: 'http://x', 'sec-fetch-site': 'same-origin' })));
    expect(ok.status).toBe(200);
    expect((await getSlackLink(w.member.id, w.team.id))?.slack_user_id).toBe(pending.slack_user_id);
  });

  it('dos corridas a la vez mandan cada aviso una sola vez', async () => {
    const w = await workspace('dmc');
    const issue = await issueIn(w.project.id, w.owner.id);
    await linkAndConfirm(w.team.id, w.member.id, past());
    const a = await notify(w.member.id, issue, 'assigned');
    const b = await notify(w.member.id, issue, 'mention', 'track_comment');
    const at = later();
    await Promise.all([sendSlackNotifications({ now: at }), sendSlackNotifications({ now: at }), sendSlackNotifications({ now: at })]);
    await sendSlackNotifications({ now: new Date(at.getTime() + 60_000) });
    const rows = await dms(w.member.id);
    expect(rows.map(notificationOf).sort()).toEqual([a.id, b.id].sort());
    expect(rows.every((r) => r.status === 'sent')).toBe(true);
  });

  it('un team que pasó a privado: no hay DM (ni al encolar ni al reintentar)', async () => {
    const w = await workspace('dmp');
    const issue = await issueIn(w.project.id, w.owner.id);
    await linkAndConfirm(w.team.id, w.member.id, past());
    const n = await notify(w.member.id, issue, 'assigned');
    await getDb().prepare("UPDATE track_projects SET visibility = 'private' WHERE id = ?").run(w.project.id);
    await sendSlackNotifications({ now: later() });
    expect(await dms(w.member.id)).toHaveLength(0);
    // Si ya estaba en la cola, al mandarse se vuelve a mirar.
    await expect(runSlackDm(w.team.id, { notificationId: n.id, userId: w.member.id })).rejects.toThrow('not_visible');
  });

  it('una persona en dos workspaces: cada aviso por el Slack de su workspace, nunca por el otro', async () => {
    const a = await workspace('dmra');
    const b = await workspace('dmrb');
    const person = a.member;
    await addMember(b.team.id, person.id, 'member');
    await linkAndConfirm(a.team.id, person.id, past());
    await linkAndConfirm(b.team.id, person.id, past());
    const issueA = await issueIn(a.project.id, a.owner.id, 'Alpha thing');
    const issueB = await issueIn(b.project.id, b.owner.id, 'Beta thing');
    const nA = await notify(person.id, issueA, 'assigned');
    const nB = await notify(person.id, issueB, 'assigned');
    await sendSlackNotifications({ now: later() });
    const rows = await dms(person.id);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => notificationOf(r) === nA.id)?.workspace_id).toBe(a.team.id);
    expect(rows.find((r) => notificationOf(r) === nB.id)?.workspace_id).toBe(b.team.id);
    expect(rows.every((r) => r.status === 'sent')).toBe(true);
    // El bot de B no manda lo de A aunque se lo pidan.
    await expect(runSlackDm(b.team.id, { notificationId: nA.id, userId: person.id })).rejects.toBeInstanceOf(IntegrationSkip);
    await expect(runSlackDm(b.team.id, { notificationId: nA.id, userId: person.id })).rejects.toThrow('other_workspace');

    // Vinculada solo en B: lo de A ya no sale por ningún lado.
    await disconnectSlackDm(a.team.id, person.id);
    expect((await prefsRow(person.id))?.slack_enabled).toBe(1);
    // El cron de arriba corrió "10 s en el futuro": los avisos nuevos van después de su cursor.
    const nA2 = await notify(person.id, issueA, 'assigned');
    const nB2 = await notify(person.id, issueB, 'assigned');
    await getDb().prepare('UPDATE notifications SET created_at = ? WHERE id IN (?, ?)').run(new Date(Date.now() + 7_000).toISOString(), nA2.id, nB2.id);
    await sendSlackNotifications({ now: new Date(Date.now() + 20_000) });
    const after = await dms(person.id);
    expect(after.map(notificationOf)).not.toContain(nA2.id);
    expect(after.find((r) => notificationOf(r) === nB2.id)?.workspace_id).toBe(b.team.id);
  });

  it('sin vínculo o con Slack desconectado: no sale', async () => {
    const w = await workspace('dmu');
    const issue = await issueIn(w.project.id, w.owner.id);
    // Prendido a mano pero sin cuenta vinculada.
    await setSlackDmPrefs(w.owner.id, { enabled: true }, past());
    await notify(w.owner.id, issue, 'assigned');
    // Vinculado y después el admin desconecta Slack: el vínculo se va con él.
    await linkAndConfirm(w.team.id, w.member.id, past());
    await disconnectSlack(w.team.id);
    expect(await getSlackLink(w.member.id, w.team.id)).toBeUndefined();
    await notify(w.member.id, issue, 'assigned');
    await sendSlackNotifications({ now: later() });
    expect(await dms(w.owner.id)).toHaveLength(0);
    expect(await dms(w.member.id)).toHaveLength(0);
    // Un vínculo que quedó sin la conexión del workspace se descarta al mandarse.
    await getDb()
      .prepare("INSERT INTO track_slack_links (user_id, workspace_id, slack_team_id, slack_user_id, slack_handle) VALUES (?, ?, 'TX', 'UX', 'x')")
      .run(w.member.id, w.team.id);
    const n = await notify(w.member.id, issue, 'assigned');
    await expect(runSlackDm(w.team.id, { notificationId: n.id, userId: w.member.id })).rejects.toThrow('slack_not_connected');
  });

  it('otro Slack conectado al workspace: los vínculos del anterior se borran', async () => {
    const w = await workspace('dms');
    await linkAndConfirm(w.team.id, w.member.id);
    // Y un pendiente del Slack anterior tampoco queda.
    await connectSlackDm(w.team.id, w.owner.id);
    const ownerSlack = (await requestRow(w.owner.id, w.team.id))!.slack_user_id;
    const token = lastConfirmDm(w.team.id, ownerSlack).token;
    await saveSlackConnection(w.team.id, { teamId: 'TOTHER1', teamName: 'Other', botToken: 'xoxb-test', botUserId: 'UB', installedBy: w.owner.id });
    expect(await getSlackLink(w.member.id, w.team.id)).toBeUndefined();
    expect(await requestRow(w.owner.id, w.team.id)).toBeUndefined();
    expect(await confirmSlackDmLink(w.team.id, w.owner.id, token)).toEqual({ ok: false, reason: 'invalid' });
  });

  it('la cuenta guardada ya no está (user_not_found): se busca de nuevo; si no aparece, se desvincula y se apaga', async () => {
    const w = await workspace('dmk', { memberLabel: 'dmk-noslack' });
    const issue = await issueIn(w.project.id, w.owner.id, 'Secret roadmap item');
    // Vinculada antes (cuando Slack la encontraba); hoy su cuenta no existe.
    await getDb()
      .prepare('INSERT INTO track_slack_links (user_id, workspace_id, slack_team_id, slack_user_id, slack_handle) VALUES (?, ?, ?, ?, ?)')
      .run(w.member.id, w.team.id, w.slackTeam, 'UGONE1', 'gone');
    // Una fila como las de antes de la confirmación (sin status) cuenta como activa.
    expect((await getSlackLink(w.member.id, w.team.id))?.slack_user_id).toBe('UGONE1');
    await setSlackDmPrefs(w.member.id, { enabled: true }, past());
    await notify(w.member.id, issue, 'assigned');
    await sendSlackNotifications({ now: later() });
    const rows = await dms(w.member.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('skipped');
    expect(rows[0].last_error).toBe('channel_not_found');
    expect(await getSlackLink(w.member.id, w.team.id)).toBeUndefined();
    expect((await prefsRow(w.member.id))?.slack_enabled).toBe(0);
    // El log de la integración (lo ven los admins) solo tiene el nombre del error.
    const log = await listIntegrationEvents(w.team.id, 'slack', 20);
    const entry = log.find((e) => e.kind === 'dm');
    expect(entry?.ok).toBe(false);
    expect(entry?.summary).toContain('channel_not_found');
    for (const e of log) {
      expect(e.summary).not.toContain('UGONE1');
      expect(e.summary).not.toContain('Secret roadmap');
      expect(e.summary).not.toContain(w.member.email);
    }
  });

  it('la cuenta guardada cambió de id: no se le manda a la cuenta nueva sin que la persona lo confirme (se desvincula)', async () => {
    const w = await workspace('dmi');
    const issue = await issueIn(w.project.id, w.owner.id);
    await getDb()
      .prepare('INSERT INTO track_slack_links (user_id, workspace_id, slack_team_id, slack_user_id, slack_handle) VALUES (?, ?, ?, ?, ?)')
      .run(w.member.id, w.team.id, w.slackTeam, 'UGONE2', 'old');
    await setSlackDmPrefs(w.member.id, { enabled: true }, past());
    await notify(w.member.id, issue, 'assigned');
    await sendSlackNotifications({ now: later() });
    const rows = await dms(w.member.id);
    expect(rows.map((r) => r.status)).toEqual(['skipped']);
    expect(await getSlackLink(w.member.id, w.team.id)).toBeUndefined();
    // Vuelve a vincularse desde Ajustes: la persona tiene que confirmar la cuenta nueva con su sesión antes de recibir nada.
    expect(await connectSlackDm(w.team.id, w.member.id)).toEqual({ ok: true, status: 'pending' });
    expect(await getSlackLink(w.member.id, w.team.id)).toBeUndefined();
    const fresh = (await requestRow(w.member.id, w.team.id))!;
    expect(fresh.slack_user_id).toMatch(/^U[0-9A-F]{10}$/);
    expect(await confirmSlackDmLink(w.team.id, w.member.id, lastConfirmDm(w.team.id, fresh.slack_user_id).token)).toEqual({ ok: true });
    expect((await getSlackLink(w.member.id, w.team.id))?.slack_user_id).toBe(fresh.slack_user_id);
  });

  it('cuenta desactivada en Slack o persona que pasó a invitada: se desvincula', async () => {
    const gone = await workspace('dmz', { memberLabel: 'dmz-slackgone' });
    const issue = await issueIn(gone.project.id, gone.owner.id);
    await getDb()
      .prepare('INSERT INTO track_slack_links (user_id, workspace_id, slack_team_id, slack_user_id, slack_handle) VALUES (?, ?, ?, ?, ?)')
      .run(gone.member.id, gone.team.id, gone.slackTeam, 'UGONE3', 'gone');
    await setSlackDmPrefs(gone.member.id, { enabled: true }, past());
    await notify(gone.member.id, issue, 'assigned');
    await sendSlackNotifications({ now: later() });
    expect((await dms(gone.member.id)).map((r) => r.status)).toEqual(['skipped']);
    expect(await getSlackLink(gone.member.id, gone.team.id)).toBeUndefined();
    // Y una cuenta desactivada no se puede vincular.
    expect(await connectSlackDm(gone.team.id, gone.member.id)).toEqual({ ok: false, reason: 'no_match' });

    const w = await workspace('dmq');
    const issue2 = await issueIn(w.project.id, w.owner.id);
    await linkAndConfirm(w.team.id, w.member.id, past());
    await setGuest(w.team.id, w.member.email, [w.project.id], w.owner.id);
    await notify(w.member.id, issue2, 'assigned');
    await sendSlackNotifications({ now: later() });
    expect((await dms(w.member.id)).map((r) => r.status)).toEqual(['skipped']);
    expect(await getSlackLink(w.member.id, w.team.id)).toBeUndefined();
  });

  it('con el Slack de verdad: el email va en el cuerpo, el DM a la cuenta por id con el botón, y el log no guarda el DM', async () => {
    const keys = ['SLACK_FAKE', 'SLACK_CLIENT_ID', 'SLACK_CLIENT_SECRET', 'SLACK_SIGNING_SECRET'] as const;
    const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    process.env.SLACK_FAKE = '';
    process.env.SLACK_CLIENT_ID = 'test-client';
    process.env.SLACK_CLIENT_SECRET = 'test-secret';
    process.env.SLACK_SIGNING_SECRET = 'test-signing';
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      if (String(url).endsWith('/users.lookupByEmail')) return Response.json({ ok: true, user: { id: 'U0TEST', name: 'sam', profile: { display_name: 'sam' } } });
      if (String(url).endsWith('/chat.postMessage')) return Response.json({ ok: true, channel: 'D0TEST', ts: '1.000001' });
      if (String(url).endsWith('/chat.update')) return Response.json({ ok: true, channel: 'D0TEST', ts: '1.000001' });
      return Response.json({ ok: false, error: 'unknown_method' });
    });
    try {
      const w = await workspace('dmr');
      const issue = await issueIn(w.project.id, w.owner.id, 'Billing page is slow');
      expect(await connectSlackDm(w.team.id, w.member.id, { now: past(), locale: 'es' })).toEqual({ ok: true, status: 'pending' });
      // Un solo DM, el de confirmación, a la cuenta por id: el link a Track y nada del issue.
      const asks = calls.filter((c) => c.url.endsWith('/chat.postMessage'));
      expect(asks).toHaveLength(1);
      const ask = JSON.parse(String(asks[0].init?.body)) as { channel: string; text: string; blocks: Blocks };
      expect(ask.channel).toBe('U0TEST');
      expect(JSON.stringify(ask)).not.toContain('Billing page');
      const yes = ask.blocks.find((b) => b.type === 'actions')!.elements![0];
      expect(yes.text?.text).toBe('Confirmar en Track');
      const token = /#slack-confirm=([A-Za-z0-9_-]{43})$/.exec(String(yes.url))?.[1] ?? '';
      const pre = await notify(w.member.id, issue, 'assigned');
      await sendSlackNotifications({ now: later() });
      expect(calls.filter((c) => c.url.endsWith('/chat.postMessage'))).toHaveLength(1);
      expect(await dms(w.member.id)).toHaveLength(0);
      expect(await confirmSlackDmLink(w.team.id, w.member.id, token, { now: past(), locale: 'es' })).toEqual({ ok: true });
      const update = calls.find((c) => c.url.endsWith('/chat.update'));
      const answer = JSON.parse(String(update?.init?.body)) as { channel: string; ts: string; text: string; blocks: Blocks };
      expect(answer).toMatchObject({ channel: 'D0TEST', ts: '1.000001' });
      expect(answer.text).toContain('Confirmado');
      expect(answer.blocks.some((b) => b.type === 'actions')).toBe(false);
      await getDb().prepare('UPDATE notifications SET read_at = ? WHERE id = ?').run(new Date().toISOString(), pre.id);
      const n = await notify(w.member.id, issue, 'assigned');
      await sendSlackNotifications({ now: new Date(Date.now() + 20_000) });
      const lookup = calls.find((c) => c.url.endsWith('/users.lookupByEmail'));
      expect(lookup?.url).not.toContain('@');
      expect(lookup?.init?.method).toBe('POST');
      expect(String(lookup?.init?.body)).toContain(`email=${encodeURIComponent(w.member.email)}`);
      const post = calls.filter((c) => c.url.endsWith('/chat.postMessage')).at(-1);
      const body = JSON.parse(String(post?.init?.body)) as { channel: string; text: string; blocks: Array<{ type: string; elements?: Array<{ url?: string; text?: { text: string } }> }> };
      expect(body.channel).toBe('U0TEST');
      expect(body.text).toContain('Billing page is slow');
      const button = body.blocks.find((b) => b.type === 'actions')?.elements?.[0];
      expect(button?.text?.text).toBe('Abrir en Track');
      expect(button?.url).toMatch(new RegExp(`/es/app/track/issues/${issue.id}$`));
      expect((await dms(w.member.id)).map((r) => [notificationOf(r), r.status])).toEqual([[n.id, 'sent']]);
      const log = await listIntegrationEvents(w.team.id, 'slack', 20);
      expect(log.filter((e) => /postMessage|chat\.update|dm|lookup/.test(e.kind))).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
      for (const k of keys) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    }
  });
});

describe('Slack DMs: el mensaje y los tipos', () => {
  it('tipos de aviso: casillas de Track; lo demás no va por Slack', () => {
    expect(dmCategory({ type: 'assigned', source_type: 'track_issue' })).toBe('assigned');
    expect(dmCategory({ type: 'mention', source_type: 'track_comment' })).toBe('mentions');
    expect(dmCategory({ type: 'comment', source_type: 'track_plan' })).toBe('comments');
    expect(dmCategory({ type: 'status_change', source_type: 'track_issue' })).toBe('status');
    expect(dmCategory({ type: 'track_reminder', source_type: 'track_issue' })).toBe('reminders');
    expect(dmCategory({ type: 'issue_update', source_type: 'track_sla' })).toBe('reminders');
    expect(dmCategory({ type: 'issue_update', source_type: 'track_issue' })).toBeNull();
    expect(dmCategory({ type: 'mention', source_type: 'groups_chat' })).toBeNull();
    expect(dmCategory({ type: 'mention', source_type: 'docs_comment' })).toBeNull();
  });

  it('Block Kit: línea, detalle como texto plano y botón al issue en el idioma de la persona', () => {
    const msg = slackDmMessage(
      {
        id: 'n1',
        type: 'assigned',
        source_type: 'track_issue',
        source_id: 'i1',
        title: 'x',
        body: 'Old <title>',
        href: '/app/track/issues/i1',
        meta: JSON.stringify({ actorName: 'Ana', issueIdentifier: 'WEB-7' }),
        created_at: new Date().toISOString(),
      },
      'pt',
      { title: 'New & <improved>' },
    );
    expect(msg.text).toContain('WEB-7');
    expect(msg.text).toContain('New &amp; &lt;improved&gt;');
    // El cuerpo va como texto plano: lo que escribió otra persona no se vuelve formato, link ni mención.
    const section = msg.blocks[0] as { text: { type: string; text: string } };
    expect(section.text.type).toBe('plain_text');
    expect(section.text.text).toContain('New & <improved>');
    const actions = msg.blocks[1] as { elements: Array<{ url: string; text: { text: string } }> };
    expect(actions.elements[0].text.text).toBe('Abrir no Track');
    expect(actions.elements[0].url).toMatch(/\/pt\/app\/track\/issues\/i1$/);
    const sla = slackDmMessage(
      { id: 'n2', type: 'issue_update', source_type: 'track_sla', source_id: 'i1', title: 'x', body: 't', href: '/app/track/issues/i1', meta: JSON.stringify({ issueIdentifier: 'WEB-7', kind: 'sla_breach' }), created_at: '' },
      'en',
    );
    expect((sla.blocks[0] as { text: { text: string } }).text.text).toContain('SLA breached: WEB-7');
  });
});
