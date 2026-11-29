/**
 * Track: avisos personales por DM de Slack (lib/track-slack-dm.ts y
 * /api/track/notify-prefs/slack). Acceso por mirada (anónimo, token delegado,
 * otro workspace, invitada, miembro, dueño) y envío: tipos elegidos, dos
 * corridas del cron a la vez, un team que pasó a privado, una persona en dos
 * workspaces (cada aviso por el Slack de su workspace), sin vínculo, Slack
 * desconectado, búsqueda sin cuenta y cuenta que ya no está. Datos inventados;
 * el Slack es el falso (SLACK_FAKE), salvo una prueba con fetch simulado.
 */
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
import { disconnectSlack, saveSlackConnection } from '@/lib/track-slack';
import {
  connectSlackDm,
  disconnectSlackDm,
  dmCategory,
  getSlackLink,
  runSlackDm,
  sendSlackNotifications,
  setSlackDmPrefs,
  slackDmMessage,
} from '@/lib/track-slack-dm';
import { makeUser } from './helpers';

process.env.SLACK_FAKE = '1';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

const route = await import('@/app/api/track/notify-prefs/slack/route');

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

afterEach(() => {
  session.user = null;
});

describe('Slack DMs: quién puede vincular y ver', () => {
  it('anónimo y token delegado: 401 en todo', async () => {
    const w = await workspace('dma');
    for (const run of [() => route.GET(), () => route.POST(req('POST', {})), () => route.PUT(req('PUT', { enabled: false })), () => route.DELETE()]) {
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

    const linked = await call(member, () => route.POST(req('POST', { locale: 'es' })));
    expect(linked.status).toBe(200);
    expect(linked.body.enabled).toBe(true);
    expect((linked.body.link as { handle: string }).handle).toBe(w.member.email.split('@')[0].slice(0, 21));
    const link = await getSlackLink(w.member.id, w.team.id);
    expect(link?.slack_team_id).toBe(w.slackTeam);
    expect(link?.slack_user_id).toMatch(/^U[0-9A-F]{10}$/);

    const typed = await call(member, () => route.PUT(req('PUT', { types: ['assigned', 'mentions'] })));
    expect(typed.status).toBe(200);
    expect(typed.body.types).toEqual(['assigned', 'mentions']);
    expect((await call(member, () => route.PUT(req('PUT', { types: [] })))).status).toBe(400);
    expect((await call(member, () => route.PUT(req('PUT', { types: ['everything'] })))).status).toBe(400);

    // El dueño mira el mismo workspace: no ve la cuenta del miembro.
    const ownerView = await call(w.as(w.owner), () => route.GET());
    expect(ownerView.body.link).toBeNull();
    expect(JSON.stringify(ownerView.body)).not.toContain(link!.slack_user_id);
    expect(ownerView.body.email).toBe(w.owner.email);

    const off = await call(member, () => route.DELETE());
    expect(off.status).toBe(200);
    expect(off.body).toMatchObject({ link: null, enabled: false });
    expect(await getSlackLink(w.member.id, w.team.id)).toBeUndefined();
    expect((await prefsRow(w.member.id))?.slack_enabled).toBe(0);
  });

  it('dueño: se vincula igual; prender sin vínculo es 409', async () => {
    const w = await workspace('dmo');
    const owner = w.as(w.owner);
    expect((await call(owner, () => route.PUT(req('PUT', { enabled: true })))).status).toBe(409);
    const linked = await call(owner, () => route.POST(req('POST', {})));
    expect(linked.status).toBe(200);
    expect(linked.body.enabled).toBe(true);
    expect(await getSlackLink(w.owner.id, w.team.id)).toBeDefined();
    const off = await call(owner, () => route.PUT(req('PUT', { enabled: false })));
    expect(off.body).toMatchObject({ enabled: false });
    expect(await getSlackLink(w.owner.id, w.team.id)).toBeDefined();
  });

  it('otro workspace: no ve el Slack ajeno ni toca vínculos de otros', async () => {
    const w = await workspace('dmx');
    await connectSlackDm(w.team.id, w.member.id);
    const stranger = await makeUser('dmx-stranger');
    const asStranger = { ...stranger, role: 'owner', apps: '*' } as unknown as SessionUser;
    const view = await call(asStranger, () => route.GET());
    expect(view.status).toBe(200);
    expect(view.body).toMatchObject({ available: false, reason: 'not_connected', teamName: null, link: null });
    expect(JSON.stringify(view.body)).not.toContain('Acme Slack');
    expect((await call(asStranger, () => route.POST(req('POST', {})))).status).toBe(409);
    expect((await call(asStranger, () => route.DELETE())).status).toBe(200);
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
    expect(view.body).toMatchObject({ available: false, reason: 'guest', link: null });
    expect(JSON.stringify(view.body)).not.toContain('Acme Slack');
    expect((await call(guest, () => route.POST(req('POST', {})))).status).toBe(403);
    expect((await call(guest, () => route.PUT(req('PUT', { enabled: true })))).status).toBe(403);
    expect(await getSlackLink(w.member.id, w.team.id)).toBeUndefined();
  });

  it('sin cuenta de Slack con su email: lo dice y no prende nada', async () => {
    const w = await workspace('dmn', { memberLabel: 'dmn-noslack' });
    const res = await call(w.as(w.member), () => route.POST(req('POST', {})));
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('no_match');
    expect(res.body.state).toMatchObject({ available: true, link: null, enabled: false, email: w.member.email });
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

describe('Slack DMs: envío', () => {
  it('tipos: sale lo elegido y no lo demás; lo de antes de prenderlo no sale', async () => {
    const w = await workspace('dmt');
    const issue = await issueIn(w.project.id, w.owner.id);
    const old = await notify(w.member.id, issue, 'assigned');
    await getDb().prepare('UPDATE notifications SET created_at = ? WHERE id = ?').run(new Date(Date.now() - 5 * 60_000).toISOString(), old.id);
    expect((await connectSlackDm(w.team.id, w.member.id, { now: past() })).ok).toBe(true);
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
    expect((await connectSlackDm(w.team.id, w.member.id, { now: past() })).ok).toBe(true);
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
    expect((await connectSlackDm(w.team.id, w.member.id, { now: past() })).ok).toBe(true);
    // El workspace desconecta Slack: el vínculo se borra pero los DMs siguen prendidos.
    await getDb().prepare('DELETE FROM track_slack_links WHERE user_id = ?').run(w.member.id);
    const old = await notify(w.member.id, issue, 'assigned');
    await getDb().prepare('UPDATE notifications SET created_at = ? WHERE id = ?').run(new Date(Date.now() - 30 * 60_000).toISOString(), old.id);
    await sendSlackNotifications({ now: later() });
    expect((await connectSlackDm(w.team.id, w.member.id)).ok).toBe(true);
    await sendSlackNotifications({ now: later() });
    expect((await dms(w.member.id)).map(notificationOf)).not.toContain(old.id);
  });

  it('vincular pide JSON (un formulario de otra página no puede)', async () => {
    const w = await workspace('dmj');
    const form = new Request('http://x/api/track/notify-prefs/slack', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'locale=es' });
    expect((await call(w.as(w.member), () => route.POST(form))).status).toBe(415);
    expect(await getSlackLink(w.member.id, w.team.id)).toBeUndefined();
  });

  it('dos corridas a la vez mandan cada aviso una sola vez', async () => {
    const w = await workspace('dmc');
    const issue = await issueIn(w.project.id, w.owner.id);
    await connectSlackDm(w.team.id, w.member.id, { now: past() });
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
    await connectSlackDm(w.team.id, w.member.id, { now: past() });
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
    expect((await connectSlackDm(a.team.id, person.id, { now: past() })).ok).toBe(true);
    expect((await connectSlackDm(b.team.id, person.id, { now: past() })).ok).toBe(true);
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
    await connectSlackDm(w.team.id, w.member.id, { now: past() });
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
    await connectSlackDm(w.team.id, w.member.id);
    await saveSlackConnection(w.team.id, { teamId: 'TOTHER1', teamName: 'Other', botToken: 'xoxb-test', botUserId: 'UB', installedBy: w.owner.id });
    expect(await getSlackLink(w.member.id, w.team.id)).toBeUndefined();
  });

  it('la cuenta guardada ya no está (user_not_found): se busca de nuevo; si no aparece, se desvincula y se apaga', async () => {
    const w = await workspace('dmk', { memberLabel: 'dmk-noslack' });
    const issue = await issueIn(w.project.id, w.owner.id, 'Secret roadmap item');
    // Vinculada antes (cuando Slack la encontraba); hoy su cuenta no existe.
    await getDb()
      .prepare('INSERT INTO track_slack_links (user_id, workspace_id, slack_team_id, slack_user_id, slack_handle) VALUES (?, ?, ?, ?, ?)')
      .run(w.member.id, w.team.id, w.slackTeam, 'UGONE1', 'gone');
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
    // Vuelve a vincularse desde Ajustes (ve a qué cuenta) y ahí sí sale.
    expect(await connectSlackDm(w.team.id, w.member.id)).toEqual({ ok: true });
    expect((await getSlackLink(w.member.id, w.team.id))?.slack_user_id).toMatch(/^U[0-9A-F]{10}$/);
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
    await connectSlackDm(w.team.id, w.member.id, { now: past() });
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
      if (String(url).endsWith('/chat.postMessage')) return Response.json({ ok: true, ts: '1.000001' });
      return Response.json({ ok: false, error: 'unknown_method' });
    });
    try {
      const w = await workspace('dmr');
      const issue = await issueIn(w.project.id, w.owner.id, 'Billing page is slow');
      expect(await connectSlackDm(w.team.id, w.member.id, { now: past(), locale: 'es' })).toEqual({ ok: true });
      const n = await notify(w.member.id, issue, 'assigned');
      await sendSlackNotifications({ now: later() });
      const lookup = calls.find((c) => c.url.endsWith('/users.lookupByEmail'));
      expect(lookup?.url).not.toContain('@');
      expect(lookup?.init?.method).toBe('POST');
      expect(String(lookup?.init?.body)).toContain(`email=${encodeURIComponent(w.member.email)}`);
      const post = calls.find((c) => c.url.endsWith('/chat.postMessage'));
      const body = JSON.parse(String(post?.init?.body)) as { channel: string; text: string; blocks: Array<{ type: string; elements?: Array<{ url?: string; text?: { text: string } }> }> };
      expect(body.channel).toBe('U0TEST');
      expect(body.text).toContain('Billing page is slow');
      const button = body.blocks.find((b) => b.type === 'actions')?.elements?.[0];
      expect(button?.text?.text).toBe('Abrir en Track');
      expect(button?.url).toMatch(new RegExp(`/es/app/track/issues/${issue.id}$`));
      expect((await dms(w.member.id)).map((r) => [notificationOf(r), r.status])).toEqual([[n.id, 'sent']]);
      const log = await listIntegrationEvents(w.team.id, 'slack', 20);
      expect(log.filter((e) => /postMessage|dm|lookup/.test(e.kind))).toHaveLength(0);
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
