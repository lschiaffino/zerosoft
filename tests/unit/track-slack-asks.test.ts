/**
 * Track: pedidos desde Slack (Asks) con el Slack falso. Ajustes del team (solo
 * dueños y admins, nada desde otro workspace, un invitado o un token
 * delegado), pedidos por reacción y por el atajo con el modal (plantilla con
 * campos), quién figura como autor (solo con la cuenta verificada y si ve el
 * team), un reclamo por mensaje, nada de canales sin configurar, de otro
 * Slack o privados sin el bot, y los avisos al hilo (cambios de estado,
 * aceptado en triage) que se cortan si el issue pasa a un team privado.
 *
 * Un canal es de un solo workspace (aunque varios conecten el mismo Slack, y
 * filas viejas repetidas no mandan pedidos a ninguno); un canal privado lo
 * prende un admin vinculado que está en el canal y deja de tomar pedidos si
 * esa persona sale, se desvincula o deja de ser admin; invitados y gente de
 * afuera no se vuelven personas de zerosoft por su email; el log no guarda
 * textos; y un pedido marcado como duplicado no pasa su hilo al original.
 * Datos inventados.
 */
import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb, type UserRow } from '@/lib/db';
import { realUserId, type SessionUser } from '@/lib/session';
import { addMember, createTeam, setMemberRole } from '@/lib/teams';
import {
  createIssue,
  createIssueComment,
  createProject,
  getIssue,
  getProject,
  listIssueComments,
  listStatuses,
  moveIssueToTeam,
  updateIssue,
  updateProject,
} from '@/lib/track-data';
import { runAsTrackViewer, setGuest, setProjectVisibility } from '@/lib/track-access';
import { setTeamRole } from '@/lib/track-team-roles';
import { createTemplate } from '@/lib/track-templates';
import { resolveTriage } from '@/lib/track-bulk';
import { createTriageRule } from '@/lib/track-triage';
import { listIntegrationEvents, runOutboxItem } from '@/lib/track-integrations';
import { markIssueDuplicate, unmarkIssueDuplicate } from '@/lib/track-duplicates';
import { runAsDelegated } from '@/lib/mcp/identity';
import {
  disconnectSlack,
  fakeSlackCalls,
  fakeSlackFailures,
  fakeSlackMembers,
  fakeSlackMessages,
  fakeSlackScopes,
  forgetSlackCaches,
  handleSlackCommand,
  handleSlackEvent,
  handleSlackInteraction,
  saveSlackConnection,
  saveChannelSub,
  slackMemberChannels,
  slackOnTrackEvent,
} from '@/lib/track-slack';
import { askChannelPauses, askThreadsFor, handleAskSubmission, listAskChannels, normalizeEmoji, saveAskChannel, slackTextToPlain } from '@/lib/track-slack-asks';
import { makeUser } from './helpers';

process.env.SLACK_FAKE = '1';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

const route = await import('@/app/api/track/integrations/slack/asks/route');

const URL_ = '/api/track/integrations/slack/asks';
const req = (url: string, method = 'GET', body?: unknown) =>
  new NextRequest(`http://x${url}`, { method, headers: body === undefined ? undefined : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

let tsN = 0;
const nextTs = () => `1800000${String(++tsN).padStart(3, '0')}.000100`;
const rand = () => crypto.randomUUID().slice(0, 6);

async function setup(label: string) {
  const owner = await makeUser(`${label}-owner`);
  const lead = await makeUser(`${label}-lead`);
  const dev = await makeUser(`${label}-dev`);
  const team = await createTeam(owner.id, 'Acme');
  for (const u of [lead, dev]) await addMember(team.id, u.id, 'member');
  const web = await createProject(owner.id, team.id, { name: 'Web', slug: `w${rand()}` });
  await updateProject(web.id, { triageEnabled: true });
  await setTeamRole(web.id, lead.id, 'owner', owner.id);
  const slackTeam = `T${rand()}`;
  await saveSlackConnection(team.id, { teamId: slackTeam, teamName: 'Acme', botToken: 'xoxb-test', botUserId: 'UB', installedBy: owner.id });
  const as = (u: UserRow): SessionUser =>
    (u.id === owner.id ? { ...owner, team, role: 'owner', apps: '*' } : { ...owner, actingUser: u, team, role: 'member', apps: '*' }) as unknown as SessionUser;
  return { owner, lead, dev, team, web, slackTeam, as };
}

async function call(user: SessionUser | null, run: () => Promise<Response | undefined>): Promise<{ status: number; body: Record<string, unknown> }> {
  session.user = user;
  const res = user ? await runAsTrackViewer(realUserId(user), run, 'app') : await run();
  if (!res) throw new Error('la ruta no respondió');
  return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

async function askRows(workspaceId: string) {
  return (await getDb().prepare('SELECT * FROM track_slack_asks WHERE workspace_id = ? ORDER BY created_at').all(workspaceId)) as Array<{
    issue_id: string;
    channel_id: string;
    thread_ts: string;
    via: string;
    requester_slack_id: string;
    requester_user_id: string | null;
  }>;
}

const react = (slackTeam: string, channel: string, ts: string, reaction = 'ticket') =>
  handleSlackEvent({ type: 'event_callback', team_id: slackTeam, event: { type: 'reaction_added', user: 'UREACTOR', reaction, item: { type: 'message', channel, ts } } });

const posts = (workspaceId: string) =>
  fakeSlackCalls.filter((c) => c.workspaceId === workspaceId && c.method === 'chat.postMessage').map((c) => c.body as { channel: string; thread_ts?: string; text: string });

const views = (workspaceId: string) => fakeSlackCalls.filter((c) => c.workspaceId === workspaceId && c.method === 'views.open');

/** La cuenta de Slack de una persona, vinculada desde Track (confirmada o no). */
async function linkSlack(userId: string, workspaceId: string, slackTeam: string, slackUserId: string, confirmed = true) {
  await getDb()
    .prepare(
      `INSERT INTO track_slack_links (user_id, workspace_id, slack_team_id, slack_user_id, slack_handle, confirmed_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, workspace_id) DO UPDATE SET slack_team_id = excluded.slack_team_id, slack_user_id = excluded.slack_user_id, confirmed_at = excluded.confirmed_at`,
    )
    .run(userId, workspaceId, slackTeam, slackUserId, 'someone', confirmed ? new Date().toISOString() : null);
}

/** Quiénes están en un canal (lo que ve users.conversations en el Slack falso); se olvida lo que se sabía. */
function members(channelId: string, slackUserIds: string[]) {
  // Al final de la lista: users.conversations los devuelve en ese orden.
  fakeSlackMembers.delete(channelId);
  fakeSlackMembers.set(channelId, slackUserIds);
  forgetSlackCaches();
}

/** Motivos de los pedidos (o de los hilos) que no se tomaron: lo único que queda en el log, sin el canal. */
const skips = async (workspaceId: string, kind = 'ask_skipped') =>
  (await listIntegrationEvents(workspaceId, 'slack', 200)).filter((e) => e.kind === kind).map((e) => e.summary.split(' · ')[0]);

/** Manda lo que quedó en la cola de Slack del workspace (como el cron). */
async function flushOutbox(workspaceId: string) {
  const rows = (await getDb().prepare("SELECT id FROM track_integration_outbox WHERE workspace_id = ? AND provider = 'slack' AND status = 'pending'").all(workspaceId)) as Array<{
    id: string;
  }>;
  for (const r of rows) await runOutboxItem(r.id);
}

describe('Asks: helpers', () => {
  it('normaliza el emoji y el texto de Slack', () => {
    expect(normalizeEmoji(':ticket:')).toBe('ticket');
    expect(normalizeEmoji('Thumbsup::skin-tone-3')).toBe('thumbsup');
    expect(normalizeEmoji('no spaces')).toBeNull();
    expect(normalizeEmoji('')).toBeNull();
    expect(slackTextToPlain('Hi <@U123> see <https://x.test/a|the doc> in <#C1|eng> &amp; <!here>')).toBe('Hi @U123 see the doc (https://x.test/a) in #eng & @here');
  });
});

describe('Asks: ajustes del team', () => {
  it('solo el dueño del team y los admins; nada desde otro workspace, un compañero, un invitado ni un token delegado', async () => {
    const s = await setup('ask-route');
    const stranger = await makeUser('ask-route-stranger');
    const strangerTeam = await createTeam(stranger.id, 'Other');
    const guest = await makeUser('ask-route-guest');
    await addMember(s.team.id, guest.id, 'member');
    await setGuest(s.team.id, guest.email, [s.web.id], s.owner.id);
    const asStranger = { ...stranger, team: strangerTeam, role: 'owner', apps: '*' } as unknown as SessionUser;
    const list = () => route.GET(req(`${URL_}?projectId=${s.web.id}`));

    expect((await call(null, list)).status).toBe(401);
    expect((await call(asStranger, list)).status).toBe(404);
    expect((await call(s.as(s.dev), list)).status).toBe(403);
    expect((await call(s.as(guest), list)).status).toBe(403);
    const lead = await call(s.as(s.lead), list);
    expect(lead.status).toBe(200);
    // El dueño del team ve solo canales públicos.
    expect(JSON.stringify(lead.body.channels)).toContain('C_ENG');
    expect(JSON.stringify(lead.body.channels)).not.toContain('C_PRIVATE');
    // Los ajustes dicen si a la conexión le falta reactions:read (el emoji no crea pedidos hasta reconectar).
    expect(lead.body.reactions).toBe(true);
    fakeSlackScopes.set(s.team.id, ['commands', 'chat:write', 'channels:read', 'users:read']);
    expect((await call(s.as(s.lead), list)).body.reactions).toBe(false);
    fakeSlackScopes.delete(s.team.id);

    const form = await createTemplate(s.web, { name: 'Access request', fields: [{ id: 'why', label: 'Why', type: 'text', required: true }] });
    const other = await createProject(s.owner.id, s.team.id, { name: 'Ops', slug: `o${rand()}` });
    const otherTpl = await createTemplate(other, { name: 'Ops form', fields: [{ id: 'x', label: 'X', type: 'text', required: false }] });
    const add = (body: Record<string, unknown>) => () => route.POST(req(URL_, 'POST', { projectId: s.web.id, ...body }));

    expect((await call(null, add({ channelId: 'C_ENG' }))).status).toBe(401);
    expect((await call(asStranger, add({ channelId: 'C_ENG' }))).status).toBe(404);
    expect((await call(s.as(s.dev), add({ channelId: 'C_ENG' }))).status).toBe(403);
    expect((await call(s.as(guest), add({ channelId: 'C_ENG' }))).status).toBe(403);
    expect((await call(s.as(s.lead), add({ channelId: 'C_PRIVATE' }))).body.error).toBe('invalid_channel');
    expect((await call(s.as(s.lead), add({ channelId: 'C_ENG', emoji: 'two words' }))).body.error).toBe('invalid_emoji');
    expect((await call(s.as(s.lead), add({ channelId: 'C_ENG', templateId: otherTpl.id }))).body.error).toBe('invalid_template');
    // Un token delegado (MCP) no cambia adónde van los pedidos, aunque sea del dueño del team.
    const delegated = await runAsDelegated({ real: s.lead, pinnedTeamId: s.team.id, apiPath: URL_ }, () => call(s.as(s.lead), add({ channelId: 'C_ENG' })));
    expect(delegated.status).toBe(403);
    expect(await listAskChannels(s.team.id, s.web.id)).toHaveLength(0);

    // Configurar canales anda otra vez (sin la pausa).
    const ok = await call(s.as(s.lead), add({ channelId: 'C_ENG', emoji: ':ticket:', templateId: form.id }));
    expect(ok.status).toBe(200);
    const saved = (await listAskChannels(s.team.id, s.web.id))[0];
    expect(saved).toMatchObject({ channelId: 'C_ENG', channelName: 'eng', emoji: 'ticket', templateName: 'Access request' });
    // El admin ve y elige un canal privado donde está el bot solo si vinculó y confirmó su cuenta de Slack y está en
    // el canal (sin eso, ni el nombre del canal).
    const notListed = { status: 400, body: { error: 'invalid_channel' } };
    const privateListed = async () => JSON.stringify((await call(s.as(s.owner), list)).body.channels).includes('C_PRIVATE');
    expect(await privateListed()).toBe(false);
    expect(await call(s.as(s.owner), add({ channelId: 'C_PRIVATE' }))).toMatchObject(notListed);
    await linkSlack(s.owner.id, s.team.id, s.slackTeam, 'UOWNERPRIV', false);
    members('C_PRIVATE', ['USOMEONE', 'UOWNERPRIV']);
    expect(await privateListed()).toBe(false);
    expect(await call(s.as(s.owner), add({ channelId: 'C_PRIVATE' }))).toMatchObject(notListed);
    await linkSlack(s.owner.id, s.team.id, s.slackTeam, 'UOWNERPRIV');
    members('C_PRIVATE', ['USOMEONE']);
    expect(await privateListed()).toBe(false);
    expect(await call(s.as(s.owner), add({ channelId: 'C_PRIVATE' }))).toMatchObject(notListed);
    members('C_PRIVATE', ['USOMEONE', 'UOWNERPRIV']);
    expect(await privateListed()).toBe(true);
    expect((await call(s.as(s.owner), add({ channelId: 'C_PRIVATE' }))).status).toBe(200);
    // Ya configurado, si el admin sale del canal no lo puede volver a guardar, y los ajustes lo muestran en pausa.
    members('C_PRIVATE', ['USOMEONE']);
    expect(await call(s.as(s.owner), add({ channelId: 'C_PRIVATE', emoji: 'eyes' }))).toMatchObject({ status: 409, body: { error: 'private_needs_member' } });
    const paused = ((await call(s.as(s.owner), list)).body.asks as Array<{ channelId: string; paused: string | null }>).map((a) => [a.channelId, a.paused]);
    expect(paused).toEqual([
      ['C_ENG', null],
      ['C_PRIVATE', 'configurer'],
    ]);
    members('C_PRIVATE', ['USOMEONE', 'UOWNERPRIV']);
    // El dueño del team (no admin del workspace) no cambia un canal privado que ya estaba.
    expect((await call(s.as(s.lead), add({ channelId: 'C_PRIVATE', emoji: 'eyes' }))).body.error).toBe('invalid_channel');
    // El mismo canal no va a dos teams.
    const taken = await call(s.as(s.owner), () => route.POST(req(URL_, 'POST', { projectId: other.id, channelId: 'C_ENG' })));
    expect(taken).toMatchObject({ status: 409, body: { error: 'channel_taken' } });
    // Leer sí, con un token delegado del dueño del team.
    const delegatedRead = await runAsDelegated({ real: s.lead, pinnedTeamId: s.team.id, apiPath: URL_ }, () => call(s.as(s.lead), list));
    expect(delegatedRead.status).toBe(200);

    const del = (id: string) => () => route.DELETE(req(`${URL_}?id=${id}`, 'DELETE'));
    expect((await call(asStranger, del(saved.id))).status).toBe(404);
    expect((await call(s.as(s.dev), del(saved.id))).status).toBe(403);
    expect((await runAsDelegated({ real: s.lead, pinnedTeamId: s.team.id, apiPath: URL_ }, () => call(s.as(s.lead), del(saved.id)))).status).toBe(403);
    expect((await call(s.as(s.lead), del(saved.id))).status).toBe(200);
    expect((await listAskChannels(s.team.id, s.web.id)).map((c) => c.channelId)).toEqual(['C_PRIVATE']);

    // Un team privado que el compañero no ve: como si no existiera.
    await setProjectVisibility(s.web.id, 'private', s.owner.id);
    expect((await call(s.as(s.dev), list)).status).toBe(404);
    // Desconectar Slack se lleva los canales con pedidos.
    await disconnectSlack(s.team.id);
    expect(await listAskChannels(s.team.id, s.web.id)).toHaveLength(0);
  });
});

describe('Asks: pedidos desde Slack', () => {
  it('reacción: entra a triage a nombre de la integración, con quien pidió, un solo issue y el hilo avisado', async () => {
    const s = await setup('ask-react');
    await saveAskChannel(s.team.id, s.web, { channelId: 'C_ENG', channelName: 'eng', emoji: 'ticket', templateId: null, actorId: s.lead.id });
    await saveChannelSub(s.team.id, { projectId: (await createProject(s.owner.id, s.team.id, { name: 'Other', slug: `x${rand()}` })).id, channelId: 'C_GENERAL', channelName: 'general', events: ['issue_created', 'status_changed', 'comment_created'] });
    const ts = nextTs();
    fakeSlackMessages.set(`C_ENG:${ts}`, { user: 'UEXT_A', text: 'Export to CSV fails\nIt times out after a minute' });

    // Otro emoji, un canal sin pedidos y otro Slack: nada.
    await react(s.slackTeam, 'C_ENG', ts, 'eyes');
    await react(s.slackTeam, 'C_GENERAL', ts);
    await react(`T${rand()}`, 'C_ENG', ts);
    expect(await askRows(s.team.id)).toHaveLength(0);

    await react(s.slackTeam, 'C_ENG', ts);
    await react(s.slackTeam, 'C_ENG', ts);
    const rows = await askRows(s.team.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ channel_id: 'C_ENG', thread_ts: ts, via: 'emoji', requester_slack_id: 'UEXT_A', requester_user_id: null });
    const issue = (await getIssue(rows[0].issue_id))!;
    expect(issue).toMatchObject({ title: 'Export to CSV fails', source: 'slack', triage: 1, creator_id: s.lead.id, project_id: s.web.id });
    expect(issue.description).toContain('Requested in Slack by Outside Requester');
    expect(issue.description).toContain('It times out after a minute');
    const ref = (await getDb().prepare("SELECT external_id, meta FROM track_external_refs WHERE issue_id = ? AND provider = 'slack_thread'").get(issue.id)) as {
      external_id: string;
      meta: string;
    };
    expect(ref.external_id).toBe(`C_ENG:${ts}`);
    expect(JSON.parse(ref.meta)).toEqual({ ask: true });
    // El acuse va al hilo de donde vino, nombrando a quien pidió por su cuenta de Slack.
    const receipt = posts(s.team.id).find((p) => p.thread_ts === ts && p.channel === 'C_ENG');
    expect(receipt?.text).toContain('<@UEXT_A>');
    expect(receipt?.text).toContain(issue.identifier);
    // Lo que entra al log no lleva el texto del mensaje ni el nombre de quien pidió.
    const inbound = (await listIntegrationEvents(s.team.id, 'slack', 50)).filter((e) => e.direction === 'in');
    expect(inbound.some((e) => e.kind === 'ask_emoji')).toBe(true);
    expect(inbound.map((e) => e.summary).join(' ')).not.toMatch(/Outside Requester|times out/);

    // Un comentario y un cambio de estado van al hilo del pedido; nada del issue sale a otro canal.
    const comment = await createIssueComment(issue.id, s.lead.id, { body: 'Looking into it' });
    expect(await slackOnTrackEvent(s.team.id, { type: 'comment.created', issueId: issue.id, commentId: comment.id, actorId: s.lead.id, body: 'Looking into it' }, { via: 'app' }, issue, s.web)).toBe(1);
    const prog = (await listStatuses(s.web.id)).find((x) => x.category === 'in_progress')!;
    const after = (await updateIssue(issue.id, { statusId: prog.id }, s.lead.id))!;
    expect(await slackOnTrackEvent(s.team.id, { type: 'issue.updated', before: issue, after, changes: ['statusId'] }, { via: 'app' }, after, s.web)).toBe(1);
    const outbox = (await getDb().prepare("SELECT payload FROM track_integration_outbox WHERE workspace_id = ? AND provider = 'slack'").all(s.team.id)) as Array<{ payload: string }>;
    const sent = [...outbox.map((o) => JSON.parse(o.payload) as { channel: string; text: string }), ...posts(s.team.id)];
    expect(sent.some((p) => p.channel === 'C_ENG' && p.text.includes(`is now ${prog.name}`))).toBe(true);
    expect(sent.filter((p) => p.channel !== 'C_ENG').some((p) => p.text.includes(issue.identifier))).toBe(false);

    // La respuesta de alguien de afuera en el hilo entra como comentario firmado por la integración, con su nombre.
    await handleSlackEvent({ type: 'event_callback', team_id: s.slackTeam, event: { type: 'message', channel: 'C_ENG', thread_ts: ts, ts: `${ts}1`, user: 'UEXT_A', text: 'Thanks' } });
    expect((await listIssueComments(issue.id)).map((c) => c.body)).toContain('Outside Requester (Slack): Thanks');
  });

  it('autor: la persona verificada que ve el team; si no (sin verificar, sin acceso o invitada), la integración', async () => {
    const s = await setup('ask-who');
    await saveAskChannel(s.team.id, s.web, { channelId: 'C_ENG', channelName: 'eng', emoji: 'ticket', templateId: null, actorId: s.lead.id });
    const unverified = await makeUser('unverified');
    await addMember(s.team.id, unverified.id, 'member');
    const guest = await makeUser('ask-who-guest');
    await addMember(s.team.id, guest.id, 'member');
    await setGuest(s.team.id, guest.email, [s.web.id], s.owner.id);
    // En el Slack falso, un id con "@" devuelve ese email (confirmado salvo que diga "unverified").
    const byAuthor = async (author: string) => {
      const ts = nextTs();
      fakeSlackMessages.set(`C_ENG:${ts}`, { user: author, text: `Request ${ts}` });
      await react(s.slackTeam, 'C_ENG', ts);
      const row = (await askRows(s.team.id)).find((r) => r.thread_ts === ts)!;
      return { row, issue: (await getIssue(row.issue_id))! };
    };
    const member = await byAuthor(s.dev.email);
    expect(member.issue.creator_id).toBe(s.dev.id);
    expect(member.row.requester_user_id).toBe(s.dev.id);
    expect(member.issue.description).not.toContain('Requested in Slack by');
    expect((await byAuthor(unverified.email)).issue.creator_id).toBe(s.lead.id);
    expect((await byAuthor(guest.email)).issue.creator_id).toBe(s.lead.id);
    // Team privado que dev no ve: la integración (el dueño del team sigue adentro).
    await setProjectVisibility(s.web.id, 'private', s.owner.id);
    const priv = await byAuthor(s.dev.email);
    expect(priv.issue.creator_id).toBe(s.lead.id);
    expect(priv.row.requester_user_id).toBeNull();
  });

  it('nada de un canal privado sin el bot, ni de un mensaje de un bot', async () => {
    const s = await setup('ask-priv');
    // Lo prendió un admin vinculado y en el canal (la fila, como quedó); después sacaron al bot.
    await linkSlack(s.owner.id, s.team.id, s.slackTeam, 'UOWNERNOBOT');
    members('C_PRIVNOBOT', ['UOWNERNOBOT']);
    await getDb()
      .prepare('INSERT INTO track_slack_ask_channels (id, workspace_id, project_id, channel_id, channel_name, emoji, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(crypto.randomUUID(), s.team.id, s.web.id, 'C_PRIVNOBOT', 'secret', 'ticket', s.owner.id);
    await saveAskChannel(s.team.id, s.web, { channelId: 'C_ENG', channelName: 'eng', emoji: 'ticket', templateId: null, actorId: s.owner.id });
    const ts = nextTs();
    fakeSlackMessages.set(`C_PRIVNOBOT:${ts}`, { user: 'UEXT_P', text: 'Hidden' });
    await react(s.slackTeam, 'C_PRIVNOBOT', ts);
    const botTs = nextTs();
    fakeSlackMessages.set(`C_ENG:${botTs}`, { bot_id: 'B1', text: 'Deploy finished' });
    await react(s.slackTeam, 'C_ENG', botTs);
    expect(await askRows(s.team.id)).toHaveLength(0);
    // El atajo en el canal privado sin el bot solo avisa (no lee nada).
    await handleSlackInteraction({ type: 'message_action', callback_id: 'track_ask', trigger_id: 'tr', team: { id: s.slackTeam }, user: { id: 'UEXT_P' }, channel: { id: 'C_PRIVNOBOT' }, message: { ts, text: 'Hidden' } });
    const view = fakeSlackCalls.filter((c) => c.workspaceId === s.team.id && c.method === 'views.open').at(-1)?.body.view as { callback_id?: string; blocks: unknown[] };
    expect(view.callback_id).toBeUndefined();
    expect(JSON.stringify(view.blocks)).toContain('private channel');
    expect(JSON.stringify(view.blocks)).not.toContain('Hidden');
    expect(await skips(s.team.id)).toContain('bot_not_in_channel');
    // Los ajustes lo muestran en pausa (falta el bot en el canal).
    const asks = (await call(s.as(s.owner), () => route.GET(req(`${URL_}?projectId=${s.web.id}`)))).body.asks as Array<{ channelId: string; paused: string | null }>;
    expect(asks.find((a) => a.channelId === 'C_PRIVNOBOT')?.paused).toBe('channel');
    expect(asks.find((a) => a.channelId === 'C_ENG')?.paused).toBeNull();
  });

  it('atajo: modal con los campos de la plantilla, validación, envío y un pedido por mensaje', async () => {
    const s = await setup('ask-modal');
    const tpl = await createTemplate(s.web, {
      name: 'Bug',
      priority: 'high',
      fields: [
        { id: 'where', label: 'Where', type: 'select', required: true, options: ['Web', 'iOS'] },
        { id: 'steps', label: 'Steps', type: 'textarea', required: true },
        { id: 'blocked', label: 'Blocks me', type: 'checkbox', required: false },
      ],
    });
    await saveAskChannel(s.team.id, s.web, { channelId: 'C_ENG', channelName: 'eng', emoji: null, templateId: tpl.id, actorId: s.lead.id });
    const ts = nextTs();
    await handleSlackInteraction({
      type: 'message_action',
      callback_id: 'track_ask',
      trigger_id: 'tr1',
      team: { id: s.slackTeam },
      user: { id: 'UEXT_M' },
      channel: { id: 'C_ENG' },
      message: { ts, text: 'Checkout button does nothing\nOn Safari' },
    });
    const opened = fakeSlackCalls.filter((c) => c.workspaceId === s.team.id && c.method === 'views.open').at(-1)!.body.view as {
      callback_id: string;
      private_metadata: string;
      blocks: Array<{ block_id?: string; element?: { initial_value?: string } }>;
    };
    expect(opened.callback_id).toBe('track_ask_modal');
    expect(opened.blocks.map((b) => b.block_id).filter(Boolean)).toEqual(['title', 'f_where', 'f_steps', 'f_blocked', 'details']);
    expect(opened.blocks.find((b) => b.block_id === 'title')?.element?.initial_value).toBe('Checkout button does nothing');

    const submit = (values: Record<string, unknown>, meta = opened.private_metadata, team = s.slackTeam) =>
      handleSlackInteraction({ type: 'view_submission', team: { id: team }, user: { id: 'UEXT_M' }, view: { callback_id: 'track_ask_modal', private_metadata: meta, state: { values } as never } });
    const base = { title: { value: { value: 'Checkout button does nothing' } }, details: { value: { value: 'On Safari' } } };
    const missing = (await submit(base)) as { response_action: string; errors: Record<string, string> };
    expect(missing.response_action).toBe('errors');
    expect(Object.keys(missing.errors).sort()).toEqual(['f_steps', 'f_where']);

    // Metadata de otro workspace o de un canal que ya no recibe pedidos: no crea nada.
    const meta = JSON.parse(opened.private_metadata) as Record<string, string>;
    const full = { ...base, f_where: { value: { selected_option: { value: '1' } } }, f_steps: { value: { value: '1. Add item\n2. Pay' } }, f_blocked: { value: { selected_options: [{ value: 'yes' }] } } };
    expect(((await submit(full, JSON.stringify({ ...meta, w: 'someone-else' }))) as { response_action: string }).response_action).toBe('errors');
    expect(((await submit(full, opened.private_metadata, `T${rand()}`)) as { response_action: string }).response_action).toBe('errors');
    expect(await askRows(s.team.id)).toHaveLength(0);

    expect(await submit(full)).toEqual({ response_action: 'clear' });
    const again = (await submit(full)) as { errors: Record<string, string> };
    expect(again.errors.title).toMatch(/already/);
    const rows = await askRows(s.team.id);
    expect(rows).toHaveLength(1);
    const issue = (await getIssue(rows[0].issue_id))!;
    expect(issue).toMatchObject({ priority: 'high', triage: 1, creator_id: s.lead.id });
    expect(issue.description).toContain('**Where**\niOS');
    expect(issue.description).toContain('1. Add item');
    expect(issue.description).toContain('- [x] Blocks me');

    // Alguien sin cuenta que usa "Create Track issue" en un canal con pedidos: el modal del pedido.
    await handleSlackInteraction({ type: 'message_action', callback_id: 'create_issue', trigger_id: 'tr2', team: { id: s.slackTeam }, user: { id: 'UEXT_N' }, channel: { id: 'C_ENG' }, message: { ts: nextTs(), text: 'x' } });
    expect((fakeSlackCalls.filter((c) => c.workspaceId === s.team.id && c.method === 'views.open').at(-1)!.body.view as { callback_id: string }).callback_id).toBe('track_ask_modal');
    // En un canal sin pedidos, el atajo de pedidos solo avisa.
    await handleSlackInteraction({ type: 'message_action', callback_id: 'track_ask', trigger_id: 'tr3', team: { id: s.slackTeam }, user: { id: 'UEXT_N' }, channel: { id: 'C_GENERAL' }, message: { ts: nextTs(), text: 'x' } });
    expect((fakeSlackCalls.filter((c) => c.workspaceId === s.team.id && c.method === 'views.open').at(-1)!.body.view as { callback_id?: string }).callback_id).toBeUndefined();
    // Un canal que dejó de recibir pedidos: el modal abierto ya no crea nada.
    await getDb().prepare('DELETE FROM track_slack_ask_channels WHERE workspace_id = ?').run(s.team.id);
    const meta2 = JSON.stringify({ ...meta, m: nextTs() });
    expect(((await submit(full, meta2)) as { response_action: string }).response_action).toBe('errors');
  });

  it('el hilo se entera de la aceptación en triage y deja de recibir si el issue pasa a un team privado', async () => {
    const s = await setup('ask-thread');
    await saveAskChannel(s.team.id, s.web, { channelId: 'C_ENG', channelName: 'eng', emoji: 'ticket', templateId: null, actorId: s.lead.id });
    const ts = nextTs();
    fakeSlackMessages.set(`C_ENG:${ts}`, { user: 'UEXT_T', text: 'Please add SSO' });
    await react(s.slackTeam, 'C_ENG', ts);
    const issue = (await getIssue((await askRows(s.team.id))[0].issue_id))!;

    const accepted = await resolveTriage(issue, { action: 'accept' }, s.lead.id);
    expect(accepted.ok).toBe(true);
    expect(posts(s.team.id).some((p) => p.thread_ts === ts && p.text.includes('was accepted'))).toBe(true);

    // Pasa a un team privado: nada del issue vuelve al hilo (ni comentarios ni estados).
    const secret = await createProject(s.owner.id, s.team.id, { name: 'Secret', slug: `s${rand()}` });
    await setProjectVisibility(secret.id, 'private', s.owner.id);
    const moved = (await moveIssueToTeam(issue.id, secret.id, s.owner.id))!;
    const secretRow = (await (await import('@/lib/track-data')).getProject(secret.id))!;
    expect((await askThreadsFor(s.team.id, moved, secretRow)).allowed).toHaveLength(0);
    expect(await slackOnTrackEvent(s.team.id, { type: 'comment.created', issueId: moved.id, commentId: 'c1', actorId: s.owner.id, body: 'Internal note' }, { via: 'app' }, moved, secretRow)).toBe(0);
    const done = (await listStatuses(secret.id)).find((x) => x.category === 'done')!;
    const doneIssue = (await updateIssue(moved.id, { statusId: done.id }, s.owner.id))!;
    expect(await slackOnTrackEvent(s.team.id, { type: 'issue.updated', before: moved, after: doneIssue, changes: ['statusId'] }, { via: 'app' }, doneIssue, secretRow)).toBe(0);

    // A un team abierto del workspace: vuelve a avisar.
    const ops = await createProject(s.owner.id, s.team.id, { name: 'Ops', slug: `p${rand()}` });
    const back = (await moveIssueToTeam(issue.id, ops.id, s.owner.id))!;
    const opsRow = (await (await import('@/lib/track-data')).getProject(ops.id))!;
    expect((await askThreadsFor(s.team.id, back, opsRow)).allowed).toEqual([{ channel: 'C_ENG', ts }]);
  });

  it('una regla de triage que lo mueve a un team privado: el acuse no nombra el issue y el hilo no recibe nada', async () => {
    const s = await setup('ask-rule');
    const secret = await createProject(s.owner.id, s.team.id, { name: 'Secret', slug: `s${rand()}` });
    await updateProject(secret.id, { triageEnabled: true });
    await setProjectVisibility(secret.id, 'private', s.owner.id);
    await createTriageRule(s.web.id, { name: 'Slack to Secret', conditions: [{ field: 'source', op: 'is', values: ['slack'] }], actions: { moveToProjectId: secret.id } }, s.owner.id);
    await saveAskChannel(s.team.id, s.web, { channelId: 'C_ENG', channelName: 'eng', emoji: 'ticket', templateId: null, actorId: s.owner.id });
    const ts = nextTs();
    fakeSlackMessages.set(`C_ENG:${ts}`, { user: 'UEXT_R', text: 'Rotate the keys' });
    await react(s.slackTeam, 'C_ENG', ts);
    const issue = (await getIssue((await askRows(s.team.id))[0].issue_id))!;
    expect(issue.project_id).toBe(secret.id);
    const receipt = posts(s.team.id).find((p) => p.thread_ts === ts)!;
    expect(receipt.text).toContain('<@UEXT_R>');
    expect(receipt.text).not.toContain(issue.identifier);
    expect(receipt.text).not.toContain('Rotate the keys');
    const secretRow = (await (await import('@/lib/track-data')).getProject(secret.id))!;
    expect((await askThreadsFor(s.team.id, issue, secretRow)).allowed).toHaveLength(0);
  });

  it('con otro workspace en el mismo Slack, un canal público también pide un admin vinculado y en el canal, y nunca va al otro', async () => {
    const s = await setup('ask-two');
    // Con un solo workspace, el dueño del team prende un canal público como siempre.
    expect(await saveAskChannel(s.team.id, s.web, { channelId: 'C_ENG', channelName: 'eng', emoji: 'ticket', templateId: null, actorId: s.lead.id })).toMatchObject({ ok: true });
    const ask = async (text: string) => {
      const ts = nextTs();
      fakeSlackMessages.set(`C_ENG:${ts}`, { user: 'UEXT_T', text });
      await react(s.slackTeam, 'C_ENG', ts);
      return ts;
    };
    const first = await ask('Search is slow');
    expect(await askRows(s.team.id)).toHaveLength(1);
    // Otro workspace conecta el mismo Slack: el canal que prendió alguien que no es admin queda en pausa.
    const otherOwner = await makeUser('ask-two-other');
    const otherTeam = await createTeam(otherOwner.id, 'Other');
    await saveSlackConnection(otherTeam.id, { teamId: s.slackTeam, teamName: 'Acme', botToken: 'xoxb-other', botUserId: 'UB2', installedBy: otherOwner.id });
    await ask('Paused request');
    expect(await askRows(s.team.id)).toHaveLength(1);
    expect(await askRows(otherTeam.id)).toHaveLength(0);
    expect(await skips(s.team.id)).toContain('configurer_not_admin');
    // Su hilo tampoco sincroniza: ni lo que sale ni lo que entra.
    const issue = (await getIssue((await askRows(s.team.id))[0].issue_id))!;
    expect(await slackOnTrackEvent(s.team.id, { type: 'comment.created', issueId: issue.id, commentId: 'c-two', actorId: s.lead.id, body: 'Internal' }, { via: 'app' }, issue, s.web)).toBe(0);
    await handleSlackEvent({ type: 'event_callback', team_id: s.slackTeam, event: { type: 'message', channel: 'C_ENG', thread_ts: first, ts: `${first}1`, user: 'UEXT_T', text: 'Paused reply' } });
    expect((await listIssueComments(issue.id)).map((c) => c.body).join(' ')).not.toContain('Paused reply');
    expect(await skips(s.team.id, 'ask_sync_skipped')).toContain('configurer_not_admin');
    // Guardarlo de nuevo: el dueño del team no puede; un admin, solo vinculado y en el canal.
    const input = { channelId: 'C_ENG', channelName: 'eng', emoji: 'ticket', templateId: null };
    expect(await saveAskChannel(s.team.id, s.web, { ...input, actorId: s.lead.id })).toEqual({ ok: false, error: 'shared_needs_admin' });
    expect(await saveAskChannel(s.team.id, s.web, { ...input, actorId: s.owner.id })).toEqual({ ok: false, error: 'shared_needs_member' });
    await linkSlack(s.owner.id, s.team.id, s.slackTeam, 'UTWOOWNER');
    expect(await saveAskChannel(s.team.id, s.web, { ...input, actorId: s.owner.id })).toEqual({ ok: false, error: 'shared_needs_member' });
    members('C_ENG', ['UTWOOWNER']);
    expect(await saveAskChannel(s.team.id, s.web, { ...input, actorId: s.owner.id })).toMatchObject({ ok: true });
    await ask('Back on');
    expect(await askRows(s.team.id)).toHaveLength(2);
    expect(await askRows(otherTeam.id)).toHaveLength(0);
    // El atajo abre el pedido con el bot del workspace dueño del canal, y el envío entra ahí.
    const askModals = (ws: string) => fakeSlackCalls.filter((c) => c.workspaceId === ws && c.method === 'views.open' && JSON.stringify(c.body).includes('track_ask_modal')).length;
    const [mine, theirs] = [askModals(s.team.id), askModals(otherTeam.id)];
    const ts2 = nextTs();
    await handleSlackInteraction({ type: 'message_action', callback_id: 'track_ask', trigger_id: 'tr2', team: { id: s.slackTeam }, user: { id: 'UEXT_T' }, channel: { id: 'C_ENG' }, message: { ts: ts2, text: 'Search is slow' } });
    expect(askModals(s.team.id)).toBe(mine + 1);
    expect(askModals(otherTeam.id)).toBe(theirs);
    // Un envío con el workspace cambiado al otro no entra.
    const meta = { w: s.team.id, c: (await listAskChannels(s.team.id, s.web.id))[0].id, ch: 'C_ENG', m: ts2, th: ts2 };
    const submit = (m: Record<string, string>) =>
      handleAskSubmission({
        type: 'view_submission',
        team: { id: s.slackTeam },
        user: { id: 'UEXT_T' },
        view: { callback_id: 'track_ask_modal', private_metadata: JSON.stringify(m), state: { values: { title: { value: { value: 'Search is slow' } } } } },
      } as never);
    expect(await submit({ ...meta, w: otherTeam.id })).toMatchObject({ response_action: 'errors' });
    expect(await askRows(otherTeam.id)).toHaveLength(0);
    expect(await submit(meta)).toEqual({ response_action: 'clear' });
    expect(await askRows(s.team.id)).toHaveLength(3);
    // Y el hilo viejo vuelve a sincronizar.
    expect(await slackOnTrackEvent(s.team.id, { type: 'comment.created', issueId: issue.id, commentId: 'c-two2', actorId: s.lead.id, body: 'Looking' }, { via: 'app' }, issue, s.web)).toBe(1);
    members('C_ENG', []);
  });
});

describe('Asks: un canal, un workspace', () => {
  it('otro workspace conectado al mismo Slack no puede prender un canal que ya tiene uno, y filas repetidas de antes no van a ninguno', async () => {
    const a = await setup('ask-own');
    const bOwner = await makeUser('ask-own-b');
    const bTeam = await createTeam(bOwner.id, 'Beta');
    const bWeb = await createProject(bOwner.id, bTeam.id, { name: 'Web', slug: `b${rand()}` });
    await updateProject(bWeb.id, { triageEnabled: true });
    await saveSlackConnection(bTeam.id, { teamId: a.slackTeam, teamName: 'Acme', botToken: 'xoxb-b', botUserId: 'UB2', installedBy: bOwner.id });
    const asB = { ...bOwner, team: bTeam, role: 'owner', apps: '*' } as unknown as SessionUser;
    const input = { channelId: 'C_ENG', channelName: 'eng', emoji: 'ticket', templateId: null };
    // Con dos workspaces en el mismo Slack, cada dueño está vinculado y en los canales que configura.
    await linkSlack(a.owner.id, a.team.id, a.slackTeam, 'UOWNA');
    await linkSlack(bOwner.id, bTeam.id, a.slackTeam, 'UOWNB');
    members('C_ENG', ['UOWNA', 'UOWNB']);
    members('C_GENERAL', ['UOWNB']);

    expect(await saveAskChannel(a.team.id, a.web, { ...input, actorId: a.owner.id })).toMatchObject({ ok: true });
    expect(await saveAskChannel(bTeam.id, bWeb, { ...input, actorId: bOwner.id })).toEqual({ ok: false, error: 'channel_in_use' });
    // Por la ruta: 409 con un error que no dice cuál es el otro workspace.
    const res = await call(asB, () => route.POST(req(URL_, 'POST', { projectId: bWeb.id, channelId: 'C_ENG' })));
    expect(res).toMatchObject({ status: 409, body: { error: 'channel_in_use' } });
    expect(JSON.stringify(res.body)).not.toContain(a.team.id);
    expect(JSON.stringify(res.body)).not.toContain(a.web.id);
    expect(await listAskChannels(bTeam.id, bWeb.id)).toHaveLength(0);
    // Otro canal del mismo Slack sí.
    expect(await saveAskChannel(bTeam.id, bWeb, { ...input, channelId: 'C_GENERAL', actorId: bOwner.id })).toMatchObject({ ok: true });

    // La reacción va solo al workspace dueño del canal.
    const ts = nextTs();
    fakeSlackMessages.set(`C_ENG:${ts}`, { user: 'UEXT_O', text: 'Owned channel request' });
    await react(a.slackTeam, 'C_ENG', ts);
    expect((await askRows(a.team.id)).filter((r) => r.thread_ts === ts)).toHaveLength(1);
    expect(await askRows(bTeam.id)).toHaveLength(0);

    // Un modal abierto antes de que aparezca una fila repetida ya no crea nada.
    const modalTs = nextTs();
    await handleSlackInteraction({ type: 'message_action', callback_id: 'track_ask', trigger_id: 'tr-own', team: { id: a.slackTeam }, user: { id: 'UEXT_O' }, channel: { id: 'C_ENG' }, message: { ts: modalTs, text: 'From the modal' } });
    const opened = views(a.team.id).at(-1)!.body.view as { callback_id: string; private_metadata: string };
    expect(opened.callback_id).toBe('track_ask_modal');

    // Una fila repetida de antes de la regla (escrita directo): el canal no manda pedidos a ninguno.
    await getDb()
      .prepare('INSERT INTO track_slack_ask_channels (id, workspace_id, project_id, channel_id, channel_name, emoji, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(crypto.randomUUID(), bTeam.id, bWeb.id, 'C_ENG', 'eng', 'ticket', bOwner.id);
    const ts2 = nextTs();
    fakeSlackMessages.set(`C_ENG:${ts2}`, { user: 'UEXT_O', text: 'Request while repeated' });
    await react(a.slackTeam, 'C_ENG', ts2);
    expect((await askRows(a.team.id)).filter((r) => r.thread_ts === ts2)).toHaveLength(0);
    expect(await askRows(bTeam.id)).toHaveLength(0);
    const submitted = (await handleSlackInteraction({
      type: 'view_submission',
      team: { id: a.slackTeam },
      user: { id: 'UEXT_O' },
      view: { callback_id: 'track_ask_modal', private_metadata: opened.private_metadata, state: { values: { title: { value: { value: 'From the modal' } } } } as never },
    })) as { response_action: string };
    expect(submitted.response_action).toBe('errors');
    expect((await askRows(a.team.id)).filter((r) => r.thread_ts === modalTs)).toHaveLength(0);
    // El atajo tampoco abre nada, en ningún workspace.
    const viewsBefore = views(a.team.id).length + views(bTeam.id).length;
    await handleSlackInteraction({ type: 'message_action', callback_id: 'track_ask', trigger_id: 'tr-own2', team: { id: a.slackTeam }, user: { id: 'UEXT_O' }, channel: { id: 'C_ENG' }, message: { ts: nextTs(), text: 'x' } });
    expect(views(a.team.id).length + views(bTeam.id).length).toBe(viewsBefore);
    // Cada workspace ve solo el motivo en su log.
    expect(await skips(a.team.id)).toContain('channel_in_several_workspaces');
    expect(await skips(bTeam.id)).toContain('channel_in_several_workspaces');
    // Editar la fila repetida tampoco: el canal ya es del otro.
    expect(await saveAskChannel(bTeam.id, bWeb, { ...input, emoji: 'eyes', actorId: bOwner.id })).toEqual({ ok: false, error: 'channel_in_use' });

    // El hilo del pedido que ya existía tampoco sincroniza mientras tanto, en ninguna dirección.
    const owned = (await getIssue((await askRows(a.team.id)).find((r) => r.thread_ts === ts)!.issue_id))!;
    const commentOut = (id: string) =>
      slackOnTrackEvent(a.team.id, { type: 'comment.created', issueId: owned.id, commentId: id, actorId: a.owner.id, body: 'Note' }, { via: 'app' }, owned, a.web);
    expect(await commentOut('c-own1')).toBe(0);
    await handleSlackEvent({ type: 'event_callback', team_id: a.slackTeam, event: { type: 'message', channel: 'C_ENG', thread_ts: ts, ts: `${ts}1`, user: 'UEXT_O', text: 'Reply while repeated' } });
    expect((await listIssueComments(owned.id)).map((c) => c.body).join(' ')).not.toContain('Reply while repeated');
    expect(await skips(a.team.id, 'ask_sync_skipped')).toContain('channel_in_several_workspaces');
    // Los ajustes de los dos workspaces lo muestran en pausa.
    const pausedIn = async (as: SessionUser, projectId: string) =>
      ((await call(as, () => route.GET(req(`${URL_}?projectId=${projectId}`)))).body.asks as Array<{ channelId: string; paused: string | null }>).find(
        (x) => x.channelId === 'C_ENG',
      )?.paused;
    expect(await pausedIn(a.as(a.owner), a.web.id)).toBe('conflict');
    expect(await pausedIn(asB, bWeb.id)).toBe('conflict');

    // Cuando uno de los dos la quita, el canal vuelve a mandar pedidos al que quedó, y su hilo vuelve a sincronizar.
    await getDb().prepare("DELETE FROM track_slack_ask_channels WHERE workspace_id = ? AND channel_id = 'C_ENG'").run(bTeam.id);
    const ts3 = nextTs();
    fakeSlackMessages.set(`C_ENG:${ts3}`, { user: 'UEXT_O', text: 'Back to one' });
    await react(a.slackTeam, 'C_ENG', ts3);
    expect((await askRows(a.team.id)).filter((r) => r.thread_ts === ts3)).toHaveLength(1);
    expect(await commentOut('c-own2')).toBe(1);
    expect(await pausedIn(a.as(a.owner), a.web.id)).toBeNull();
    // Si el workspace dueño quita el canal de los pedidos, sus hilos dejan de sincronizar.
    await getDb().prepare("DELETE FROM track_slack_ask_channels WHERE workspace_id = ? AND channel_id = 'C_ENG'").run(a.team.id);
    expect(await commentOut('c-own3')).toBe(0);
    expect(await skips(a.team.id, 'ask_sync_skipped')).toContain('channel_not_configured');
    members('C_ENG', []);
    members('C_GENERAL', []);
  });
});

describe('Asks: canales privados', () => {
  it('lo prende un admin vinculado que está en el canal, y deja de tomar pedidos si sale, se desvincula o deja de ser admin', async () => {
    const s = await setup('ask-privcfg');
    const admin = await makeUser('ask-privcfg-admin');
    await addMember(s.team.id, admin.id, 'admin');
    const ch = `C_PRIV${rand().toUpperCase()}`;
    const save = (actorId: string) => saveAskChannel(s.team.id, s.web, { channelId: ch, channelName: 'private', emoji: 'ticket', templateId: null, actorId });
    const needsMember = { ok: false, error: 'private_needs_member' };
    // El admin está en muchos canales privados: el que importa llega en la segunda página de users.conversations.
    const fillers = Array.from({ length: 1200 }, (_, i) => `C_PRIVFILL${s.slackTeam}${i}`);
    for (const f of fillers) fakeSlackMembers.set(f, ['UPRIVADMIN']);

    // Sin cuenta vinculada, con una sin confirmar o sin estar en el canal: no.
    expect(await save(admin.id)).toEqual(needsMember);
    await linkSlack(admin.id, s.team.id, s.slackTeam, 'UPRIVADMIN', false);
    members(ch, ['UOTHER', 'UPRIVADMIN']);
    expect(await save(admin.id)).toEqual(needsMember);
    await linkSlack(admin.id, s.team.id, s.slackTeam, 'UPRIVADMIN');
    members(ch, ['UOTHER']);
    expect(await save(admin.id)).toEqual(needsMember);
    // Una cuenta de otro Slack (de una conexión anterior) tampoco cuenta.
    await linkSlack(admin.id, s.team.id, `T${rand()}`, 'UPRIVADMIN');
    members(ch, ['UOTHER', 'UPRIVADMIN']);
    expect(await save(admin.id)).toEqual(needsMember);
    // Alguien que no es admin, aunque esté vinculado y en el canal, no elige canales privados.
    await linkSlack(s.dev.id, s.team.id, s.slackTeam, 'UPRIVDEV');
    members(ch, ['UOTHER', 'UPRIVADMIN', 'UPRIVDEV']);
    expect(await save(s.dev.id)).toEqual({ ok: false, error: 'invalid_channel' });
    expect(await listAskChannels(s.team.id, s.web.id)).toHaveLength(0);

    // Si Slack pone un límite mientras se mira, no se guarda (y no se confunde con no estar en el canal).
    await linkSlack(admin.id, s.team.id, s.slackTeam, 'UPRIVADMIN');
    forgetSlackCaches();
    fakeSlackFailures.set('users.conversations', 'ratelimited');
    expect(await save(admin.id)).toEqual({ ok: false, error: 'slack_error' });
    fakeSlackFailures.delete('users.conversations');
    // (La lista de llamadas tiene tope: se vacía para contar.)
    fakeSlackCalls.length = 0;
    expect(await save(admin.id)).toMatchObject({ ok: true });
    // Una lista por cuenta, paginada, sin recorrer los miembros del canal.
    expect(fakeSlackCalls.filter((c) => c.workspaceId === s.team.id && c.method === 'users.conversations')).toHaveLength(2);
    expect(fakeSlackCalls.some((c) => c.workspaceId === s.team.id && c.method === 'conversations.members')).toBe(false);
    const cfg = (await getDb().prepare('SELECT created_by FROM track_slack_ask_channels WHERE workspace_id = ? AND channel_id = ?').get(s.team.id, ch)) as { created_by: string };
    expect(cfg.created_by).toBe(admin.id);

    const ask = async () => {
      const ts = nextTs();
      fakeSlackMessages.set(`${ch}:${ts}`, { user: 'UEXT_PRIV', text: 'Private channel request' });
      await react(s.slackTeam, ch, ts);
      return (await askRows(s.team.id)).filter((r) => r.thread_ts === ts).length;
    };
    const historyCalls = () => fakeSlackCalls.filter((c) => c.workspaceId === s.team.id && c.method === 'conversations.history').length;
    expect(await ask()).toBe(1);
    const firstRow = (await askRows(s.team.id))[0];
    const firstIssue = (await getIssue(firstRow.issue_id))!;
    const commentOut = (id: string) =>
      slackOnTrackEvent(s.team.id, { type: 'comment.created', issueId: firstIssue.id, commentId: id, actorId: s.owner.id, body: 'Note' }, { via: 'app' }, firstIssue, s.web);
    const replyIn = (n: number, text: string) =>
      handleSlackEvent({ type: 'event_callback', team_id: s.slackTeam, event: { type: 'message', channel: ch, thread_ts: firstRow.thread_ts, ts: `${firstRow.thread_ts}${n}`, user: 'UEXT_PRIV', text } });
    const commentsIn = async () => (await listIssueComments(firstIssue.id)).map((c) => c.body).join(' ');
    expect(await commentOut('c-p1')).toBe(1);

    // Sale del canal: nada (ni se lee el mensaje), el hilo del pedido de antes deja de sincronizar en las dos
    // direcciones y el log guarda solo el motivo.
    members(ch, ['UOTHER']);
    const read = historyCalls();
    expect(await ask()).toBe(0);
    expect(historyCalls()).toBe(read);
    expect(await skips(s.team.id)).toContain('configurer_not_member');
    expect(await commentOut('c-p2')).toBe(0);
    await replyIn(1, 'Reply after leaving');
    expect(await commentsIn()).not.toContain('Reply after leaving');
    expect(await skips(s.team.id, 'ask_sync_skipped')).toContain('configurer_not_member');
    members(ch, ['UOTHER', 'UPRIVADMIN']);
    expect(await ask()).toBe(1);
    expect(await commentOut('c-p3')).toBe(1);
    await replyIn(2, 'Reply when back');
    expect(await commentsIn()).toContain('Reply when back');

    // Un límite de Slack al mirar: falla cerrado con su propio motivo.
    forgetSlackCaches();
    fakeSlackFailures.set('users.conversations', 'ratelimited');
    expect(await ask()).toBe(0);
    expect(await skips(s.team.id)).toContain('slack_rate_limited');
    fakeSlackFailures.delete('users.conversations');
    forgetSlackCaches();

    // Se desvincula.
    await getDb().prepare('DELETE FROM track_slack_links WHERE user_id = ? AND workspace_id = ?').run(admin.id, s.team.id);
    expect(await ask()).toBe(0);
    expect(await skips(s.team.id)).toContain('configurer_not_linked');
    await linkSlack(admin.id, s.team.id, s.slackTeam, 'UPRIVADMIN');
    expect(await ask()).toBe(1);

    // Deja de ser admin: tampoco por el atajo ni por un modal abierto antes.
    const modalTs = nextTs();
    await handleSlackInteraction({ type: 'message_action', callback_id: 'track_ask', trigger_id: 'tr-p', team: { id: s.slackTeam }, user: { id: 'UEXT_PRIV' }, channel: { id: ch }, message: { ts: modalTs, text: 'Modal request' } });
    const opened = views(s.team.id).at(-1)!.body.view as { callback_id: string; private_metadata: string };
    expect(opened.callback_id).toBe('track_ask_modal');
    await setMemberRole(s.team.id, admin.id, 'member');
    expect(await ask()).toBe(0);
    expect(await skips(s.team.id)).toContain('configurer_not_admin');
    const submitted = (await handleSlackInteraction({
      type: 'view_submission',
      team: { id: s.slackTeam },
      user: { id: 'UEXT_PRIV' },
      view: { callback_id: 'track_ask_modal', private_metadata: opened.private_metadata, state: { values: { title: { value: { value: 'Modal request' } } } } as never },
    })) as { response_action: string };
    expect(submitted.response_action).toBe('errors');
    await handleSlackInteraction({ type: 'message_action', callback_id: 'track_ask', trigger_id: 'tr-p2', team: { id: s.slackTeam }, user: { id: 'UEXT_PRIV' }, channel: { id: ch }, message: { ts: nextTs(), text: 'Modal request' } });
    const notice = views(s.team.id).at(-1)!.body.view as { callback_id?: string; blocks: unknown[] };
    expect(notice.callback_id).toBeUndefined();
    expect(JSON.stringify(notice.blocks)).not.toContain('Modal request');

    // En el log, solo motivos: nada del mensaje.
    const log = (await listIntegrationEvents(s.team.id, 'slack', 200)).map((e) => e.summary).join('\n');
    expect(log).not.toMatch(/Private channel request|Modal request/);
    for (const reason of await skips(s.team.id)) expect(reason).toMatch(/^[a-z_]+$/);
    for (const f of fillers) fakeSlackMembers.delete(f);
  });

  it('mirar en qué canales está una cuenta: sin tiempo o con un error de Slack, no se sabe', async () => {
    const s = await setup('ask-members');
    members('C_PRIVTIME', ['UTIME']);
    // Sin tiempo, ni se llama a Slack (y nada queda colgado aunque después falle).
    fakeSlackCalls.length = 0;
    expect(await slackMemberChannels(s.team.id, 'UTIME', 'private', { deadline: Date.now() - 1 })).toEqual({ ok: false, reason: 'membership_check_timeout' });
    expect(fakeSlackCalls.filter((c) => c.method === 'users.conversations')).toHaveLength(0);
    fakeSlackFailures.set('users.conversations', 'internal_error');
    expect(await slackMemberChannels(s.team.id, 'UTIME', 'private')).toEqual({ ok: false, reason: 'membership_check_failed' });
    fakeSlackFailures.set('users.conversations', 'ratelimited');
    expect(await slackMemberChannels(s.team.id, 'UTIME', 'private')).toEqual({ ok: false, reason: 'slack_rate_limited' });
    fakeSlackFailures.delete('users.conversations');
    const ok = await slackMemberChannels(s.team.id, 'UTIME', 'private');
    expect(ok.ok && ok.channels.has('C_PRIVTIME')).toBe(true);
    // Se guarda un rato: la segunda vez no llama a Slack.
    fakeSlackCalls.length = 0;
    await slackMemberChannels(s.team.id, 'UTIME', 'private');
    expect(fakeSlackCalls.filter((c) => c.method === 'users.conversations')).toHaveLength(0);
  });

  it('un canal público que pasa a privado deja de tomar pedidos si quien lo prendió no está vinculado', async () => {
    const s = await setup('ask-toprivate');
    // Se prende como público y en Slack después pasa a privado (en el falso, el id con PRIV).
    const ch = `C_PUB${rand().toUpperCase()}`;
    expect(await saveAskChannel(s.team.id, s.web, { channelId: ch, channelName: 'open', emoji: 'ticket', templateId: null, actorId: s.lead.id })).toMatchObject({ ok: true });
    const priv = `${ch}PRIV`;
    await getDb().prepare('UPDATE track_slack_ask_channels SET channel_id = ? WHERE workspace_id = ? AND channel_id = ?').run(priv, s.team.id, ch);
    const ts = nextTs();
    fakeSlackMessages.set(`${priv}:${ts}`, { user: 'UEXT_TP', text: 'Now private' });
    await react(s.slackTeam, priv, ts);
    expect(await askRows(s.team.id)).toHaveLength(0);
    expect(await skips(s.team.id)).toContain('configurer_not_admin');
  });
});

describe('Asks: quién pide', () => {
  it('alguien de otro Slack, invitado o de afuera no se vuelve una persona de zerosoft por su email, ni en el pedido ni en el hilo', async () => {
    const s = await setup('ask-trust');
    await saveAskChannel(s.team.id, s.web, { channelId: 'C_ENG', channelName: 'eng', emoji: 'ticket', templateId: null, actorId: s.lead.id });
    const byAuthor = async (author: string) => {
      const ts = nextTs();
      fakeSlackMessages.set(`C_ENG:${ts}`, { user: author, text: `Request ${ts}` });
      await react(s.slackTeam, 'C_ENG', ts);
      const row = (await askRows(s.team.id)).find((r) => r.thread_ts === ts)!;
      return { ts, row, issue: (await getIssue(row.issue_id))! };
    };
    // En el falso, el prefijo dice qué es la cuenta y después va el email de una persona del workspace.
    let first: { ts: string; issue: { id: string } } | null = null;
    for (const kind of ['ext', 'restricted', 'ultra', 'stranger']) {
      const got = await byAuthor(`${kind}:${s.dev.email}`);
      expect(got.issue.creator_id, kind).toBe(s.lead.id);
      expect(got.row.requester_user_id, kind).toBeNull();
      expect(got.issue.description, kind).toContain('Requested in Slack by Guest User');
      first ??= got;
    }
    // El mismo email de alguien del Slack conectado, sí.
    const member = await byAuthor(s.dev.email);
    expect(member.issue.creator_id).toBe(s.dev.id);

    // En el hilo: la respuesta de un invitado entra a nombre de la integración, con su nombre.
    const reply = (user: string, n: number, text: string) =>
      handleSlackEvent({ type: 'event_callback', team_id: s.slackTeam, event: { type: 'message', channel: 'C_ENG', thread_ts: first!.ts, ts: `${first!.ts}${n}`, user, text } });
    await reply(`restricted:${s.dev.email}`, 1, 'Reply from a guest');
    await reply(`ext:${s.dev.email}`, 2, 'Reply from another org');
    await reply(s.dev.email, 3, 'Reply from the member');
    const comments = await listIssueComments(first!.issue.id);
    const byBody = (b: string) => comments.find((c) => c.body.endsWith(b))!;
    expect(byBody('Reply from a guest').body).toBe('Guest User (Slack): Reply from a guest');
    expect(byBody('Reply from a guest').user_id).not.toBe(s.dev.id);
    expect(byBody('Reply from another org').user_id).not.toBe(s.dev.id);
    expect(byBody('Reply from the member')).toMatchObject({ body: 'Reply from the member', user_id: s.dev.id });
  });
});

describe('Slack: quién usa /track y "Create Track issue"', () => {
  it('solo alguien del Slack conectado, que no es invitado ni de afuera, con el email confirmado, actúa como persona de zerosoft', async () => {
    const s = await setup('slack-who');
    const command = (user: string) => handleSlackCommand(new URLSearchParams({ team_id: s.slackTeam, user_id: user, text: 'Login fails on Safari' }));
    // También sin is_email_confirmed (si Slack no lo dice, no cuenta).
    for (const user of [`ext:${s.dev.email}`, `restricted:${s.dev.email}`, `ultra:${s.dev.email}`, `stranger:${s.dev.email}`, `noconfirm:${s.dev.email}`]) {
      expect((await command(user)).text, user).toMatch(/not a member/);
    }
    const unverified = await makeUser('slack-who-unverified');
    await addMember(s.team.id, unverified.id, 'member');
    expect((await command(unverified.email)).text).toMatch(/not a member/);
    expect((await command(s.dev.email)).text).toMatch(/^Created /);
    // "Create Track issue": un invitado de Slack no abre el modal de crear issue (en un canal sin pedidos, nada).
    const issueModals = () => views(s.team.id).filter((c) => (c.body.view as { callback_id?: string }).callback_id === 'track_create_issue_modal').length;
    const before = issueModals();
    await handleSlackInteraction({ type: 'message_action', callback_id: 'create_issue', trigger_id: 'tr-who', team: { id: s.slackTeam }, user: { id: `restricted:${s.dev.email}` }, channel: { id: 'C_GENERAL' }, message: { ts: nextTs(), text: 'x' } });
    expect(issueModals()).toBe(before);
    await handleSlackInteraction({ type: 'message_action', callback_id: 'create_issue', trigger_id: 'tr-who2', team: { id: s.slackTeam }, user: { id: s.dev.email }, channel: { id: 'C_GENERAL' }, message: { ts: nextTs(), text: 'x' } });
    expect(issueModals()).toBe(before + 1);
  });
});

describe('Asks: el log', () => {
  it('no guarda el texto de los mensajes, los títulos ni los comentarios', async () => {
    const s = await setup('ask-log');
    await saveAskChannel(s.team.id, s.web, { channelId: 'C_ENG', channelName: 'eng', emoji: 'ticket', templateId: null, actorId: s.lead.id });
    const ts = nextTs();
    fakeSlackMessages.set(`C_ENG:${ts}`, { user: 'UEXT_LOG', text: 'Quarterly numbers look off\nSee the attached sheet' });
    await react(s.slackTeam, 'C_ENG', ts);
    const issue = (await getIssue((await askRows(s.team.id))[0].issue_id))!;
    expect(issue.title).toBe('Quarterly numbers look off');
    // Un comentario que sale al hilo, una respuesta que entra, el atajo de "Create Track issue" y /track.
    const comment = await createIssueComment(issue.id, s.lead.id, { body: 'Checking with finance' });
    await slackOnTrackEvent(s.team.id, { type: 'comment.created', issueId: issue.id, commentId: comment.id, actorId: s.lead.id, body: 'Checking with finance' }, { via: 'app' }, issue, s.web);
    await flushOutbox(s.team.id);
    await handleSlackEvent({ type: 'event_callback', team_id: s.slackTeam, event: { type: 'message', channel: 'C_ENG', thread_ts: ts, ts: `${ts}9`, user: 'UEXT_LOG', text: 'Thanks for checking' } });
    await handleSlackInteraction({ type: 'message_action', callback_id: 'create_issue', trigger_id: 'tr-log', team: { id: s.slackTeam }, user: { id: s.dev.email }, channel: { id: 'C_GENERAL' }, message: { ts: nextTs(), text: 'Shortcut on a private matter' } });
    await handleSlackCommand(new URLSearchParams({ team_id: s.slackTeam, user_id: s.dev.email, text: 'Command with a confidential title' }));

    const events = await listIntegrationEvents(s.team.id, 'slack', 200);
    const log = events.map((e) => e.summary).join('\n');
    expect(events.some((e) => e.kind === 'chat.postMessage' && e.summary.includes('C_ENG'))).toBe(true);
    expect(events.some((e) => e.kind === 'thread_reply')).toBe(true);
    expect(events.some((e) => e.kind === 'command')).toBe(true);
    expect(log).not.toMatch(/Quarterly|attached sheet|Checking with finance|Thanks for checking|private matter|confidential title|Outside Requester/);
  });
});

describe('Asks: duplicados', () => {
  it('marcar el pedido como duplicado: el hilo no pasa al original, recibe un aviso y deja de sincronizar; deshacerlo lo vuelve a prender', async () => {
    const s = await setup('ask-dup');
    await saveAskChannel(s.team.id, s.web, { channelId: 'C_ENG', channelName: 'eng', emoji: 'ticket', templateId: null, actorId: s.lead.id });
    const ops = await createProject(s.owner.id, s.team.id, { name: 'Ops', slug: `d${rand()}` });
    const original = await createIssue(ops.id, s.owner.id, { title: 'Original issue' }, { source: 'app' });
    const opsRow = (await getProject(ops.id))!;
    const ts = nextTs();
    fakeSlackMessages.set(`C_ENG:${ts}`, { user: 'UEXT_DUP', text: 'Same problem again' });
    await react(s.slackTeam, 'C_ENG', ts);
    const dup = (await getIssue((await askRows(s.team.id))[0].issue_id))!;
    const threadRefs = async (issueId: string) =>
      ((await getDb().prepare("SELECT external_id FROM track_external_refs WHERE issue_id = ? AND provider = 'slack_thread'").all(issueId)) as Array<{ external_id: string }>).map(
        (r) => r.external_id,
      );

    expect((await runAsTrackViewer(s.owner.id, () => markIssueDuplicate(dup.id, original.id, s.owner.id), 'app')).ok).toBe(true);
    // El hilo sigue en el pedido, no en el original.
    expect(await threadRefs(dup.id)).toEqual([`C_ENG:${ts}`]);
    expect(await threadRefs(original.id)).toEqual([]);
    // Un solo aviso en el hilo, que no nombra al original.
    const notices = posts(s.team.id).filter((p) => p.thread_ts === ts && p.text.includes('marked as a duplicate'));
    expect(notices).toHaveLength(1);
    expect(notices[0].text).toContain(dup.identifier);
    expect(notices[0].text).not.toContain(original.identifier);
    expect(notices[0].text).not.toContain('Original issue');

    // Nada más sale al hilo: ni comentarios del original ni del pedido, ni cambios de estado.
    const note = await createIssueComment(original.id, s.owner.id, { body: 'Internal note on the original' });
    expect(await slackOnTrackEvent(s.team.id, { type: 'comment.created', issueId: original.id, commentId: note.id, actorId: s.owner.id, body: 'Internal note on the original' }, { via: 'app' }, (await getIssue(original.id))!, opsRow)).toBe(0);
    const dupNow = (await getIssue(dup.id))!;
    expect(await slackOnTrackEvent(s.team.id, { type: 'comment.created', issueId: dup.id, commentId: 'c-dup', actorId: s.owner.id, body: 'Closing' }, { via: 'app' }, dupNow, s.web)).toBe(0);
    const done = (await listStatuses(s.web.id)).find((x) => x.category === 'done')!;
    const doneDup = (await updateIssue(dup.id, { statusId: done.id }, s.owner.id))!;
    expect(await slackOnTrackEvent(s.team.id, { type: 'issue.updated', before: dupNow, after: doneDup, changes: ['statusId'] }, { via: 'app' }, doneDup, s.web)).toBe(0);
    // Y lo que se responde en el hilo no entra a ninguno de los dos.
    const reply = (n: number, text: string) =>
      handleSlackEvent({ type: 'event_callback', team_id: s.slackTeam, event: { type: 'message', channel: 'C_ENG', thread_ts: ts, ts: `${ts}${n}`, user: 'UEXT_DUP', text } });
    await reply(1, 'Any news?');
    expect((await listIssueComments(dup.id)).map((c) => c.body).join(' ')).not.toContain('Any news?');
    expect((await listIssueComments(original.id)).map((c) => c.body).join(' ')).not.toContain('Any news?');

    // Deshacer la marca: el hilo vuelve a sincronizar con el pedido.
    await updateIssue(dup.id, { statusId: dupNow.status_id }, s.owner.id);
    expect(await runAsTrackViewer(s.owner.id, () => unmarkIssueDuplicate(dup.id, s.owner.id), 'app')).toBe(true);
    const back = (await getIssue(dup.id))!;
    expect(await slackOnTrackEvent(s.team.id, { type: 'comment.created', issueId: dup.id, commentId: 'c-back', actorId: s.lead.id, body: 'Back on it' }, { via: 'app' }, back, s.web)).toBe(1);
    await reply(2, 'Still there');
    expect((await listIssueComments(dup.id)).map((c) => c.body)).toContain('Outside Requester (Slack): Still there');

    // El hilo de un pedido que una marca de antes dejó en el original: no recibe nada del original, ni le manda nada.
    await getDb().prepare("UPDATE track_external_refs SET issue_id = ? WHERE issue_id = ? AND provider = 'slack_thread'").run(original.id, dup.id);
    expect(await slackOnTrackEvent(s.team.id, { type: 'comment.created', issueId: original.id, commentId: 'c-old', actorId: s.owner.id, body: 'Another internal note' }, { via: 'app' }, (await getIssue(original.id))!, opsRow)).toBe(0);
    await reply(3, 'Moved thread reply');
    expect((await listIssueComments(original.id)).map((c) => c.body).join(' ')).not.toContain('Moved thread reply');
  });
});

describe('Asks: lo que sale al hilo se vuelve a mirar al mandarlo', () => {
  it('un aviso encolado no sale si el canal dejó de poder tomar pedidos; si Slack no contesta, se reintenta', async () => {
    const s = await setup('ask-send');
    const admin = await makeUser('ask-send-admin');
    await addMember(s.team.id, admin.id, 'admin');
    const ch = `C_PRIVSEND${rand().toUpperCase()}`;
    await linkSlack(admin.id, s.team.id, s.slackTeam, 'USENDADMIN');
    members(ch, ['USENDADMIN']);
    expect(await saveAskChannel(s.team.id, s.web, { channelId: ch, channelName: 'private', emoji: 'ticket', templateId: null, actorId: admin.id })).toMatchObject({ ok: true });
    const ts = nextTs();
    fakeSlackMessages.set(`${ch}:${ts}`, { user: 'UEXT_SEND', text: 'Send check request' });
    await react(s.slackTeam, ch, ts);
    const issue = (await getIssue((await askRows(s.team.id))[0].issue_id))!;
    const outbox = async () =>
      (await getDb().prepare("SELECT id, status, payload FROM track_integration_outbox WHERE workspace_id = ? AND provider = 'slack' ORDER BY created_at, rowid").all(s.team.id)) as Array<{
        id: string;
        status: string;
        payload: string;
      }>;
    const queue = async (commentId: string) => {
      expect(await slackOnTrackEvent(s.team.id, { type: 'comment.created', issueId: issue.id, commentId, actorId: s.owner.id, body: 'Note' }, { via: 'app' }, issue, s.web)).toBe(1);
      const row = (await outbox()).at(-1)!;
      // Marcado como aviso al hilo de un pedido.
      expect(JSON.parse(row.payload)).toMatchObject({ channel: ch, thread_ts: ts, ask: true });
      return row.id;
    };
    const statusOf = async (id: string) => (await outbox()).find((r) => r.id === id)!.status;
    const sentTo = () => fakeSlackCalls.filter((c) => c.workspaceId === s.team.id && c.method === 'chat.postMessage' && c.body.channel === ch).length;

    // Encolado mientras se podía; quien lo configuró sale del canal antes de mandarlo: no sale.
    const first = await queue('c-send1');
    members(ch, []);
    fakeSlackCalls.length = 0;
    await runOutboxItem(first);
    expect(await statusOf(first)).toBe('skipped');
    expect(sentTo()).toBe(0);
    const outSkips = (await listIntegrationEvents(s.team.id, 'slack', 200)).filter((e) => e.kind === 'ask_sync_skipped');
    expect(outSkips.some((e) => e.direction === 'out' && e.summary === `configurer_not_member · ${ch}`)).toBe(true);

    // Slack no contesta al mandarlo: queda para reintentar (no se descarta), y sale cuando contesta.
    members(ch, ['USENDADMIN']);
    const second = await queue('c-send2');
    forgetSlackCaches();
    fakeSlackFailures.set('conversations.info', 'internal_error');
    await runOutboxItem(second);
    expect(await statusOf(second)).toBe('pending');
    expect(sentTo()).toBe(0);
    fakeSlackFailures.delete('conversations.info');
    await runOutboxItem(second);
    expect(await statusOf(second)).toBe('sent');
    expect(sentTo()).toBe(1);

    // El canal se quita de los pedidos entre que se encola y se manda: tampoco sale.
    const third = await queue('c-send3');
    await getDb().prepare('DELETE FROM track_slack_ask_channels WHERE workspace_id = ? AND channel_id = ?').run(s.team.id, ch);
    await runOutboxItem(third);
    expect(await statusOf(third)).toBe('skipped');
    expect(sentTo()).toBe(1);
    members(ch, []);
  });

  it('un error de Slack que puede pasar no pausa el canal ni corta el hilo para siempre; un canal que no existe, sí', async () => {
    const s = await setup('ask-transient');
    await saveAskChannel(s.team.id, s.web, { channelId: 'C_ENG', channelName: 'eng', emoji: 'ticket', templateId: null, actorId: s.lead.id });
    const ts = nextTs();
    fakeSlackMessages.set(`C_ENG:${ts}`, { user: 'UEXT_TR', text: 'Transient check' });
    await react(s.slackTeam, 'C_ENG', ts);
    const issue = (await getIssue((await askRows(s.team.id))[0].issue_id))!;
    const channels = await listAskChannels(s.team.id, s.web.id);
    const syncLog = async () => (await listIntegrationEvents(s.team.id, 'slack', 200)).filter((e) => e.kind === 'ask_sync_skipped').length;

    // Un canal público con un solo workspace: lo que dijo Slack se guarda un rato (no se pregunta en cada aviso).
    forgetSlackCaches();
    fakeSlackCalls.length = 0;
    await askThreadsFor(s.team.id, issue, s.web);
    await askThreadsFor(s.team.id, issue, s.web);
    expect(fakeSlackCalls.filter((c) => c.method === 'conversations.info')).toHaveLength(1);

    // Slack no contesta: el aviso se encola igual (al mandarlo se vuelve a mirar), los ajustes no lo marcan en pausa
    // y no queda nada en el log; lo que entra por el hilo no entra (falla cerrado).
    forgetSlackCaches();
    fakeSlackFailures.set('conversations.info', 'internal_error');
    const before = await syncLog();
    expect((await askThreadsFor(s.team.id, issue, s.web)).allowed).toEqual([{ channel: 'C_ENG', ts }]);
    expect(await syncLog()).toBe(before);
    expect((await askChannelPauses(s.team.id, channels, new Map())).size).toBe(0);
    await handleSlackEvent({ type: 'event_callback', team_id: s.slackTeam, event: { type: 'message', channel: 'C_ENG', thread_ts: ts, ts: `${ts}1`, user: 'UEXT_TR', text: 'While Slack is down' } });
    expect((await listIssueComments(issue.id)).map((c) => c.body).join(' ')).not.toContain('While Slack is down');
    expect(await skips(s.team.id, 'ask_sync_skipped')).toContain('channel_check_failed');
    // Un límite al pedir un pedido nuevo tampoco crea nada.
    fakeSlackFailures.set('conversations.info', 'ratelimited');
    const ts2 = nextTs();
    await react(s.slackTeam, 'C_ENG', ts2);
    expect((await askRows(s.team.id)).filter((r) => r.thread_ts === ts2)).toHaveLength(0);

    // Slack dice que el canal no existe: eso sí es definitivo (en pausa, y el hilo deja de sincronizar).
    forgetSlackCaches();
    fakeSlackFailures.set('conversations.info', 'channel_not_found');
    expect((await askThreadsFor(s.team.id, issue, s.web)).allowed).toEqual([]);
    expect([...(await askChannelPauses(s.team.id, channels, new Map())).values()]).toEqual(['channel']);
    fakeSlackFailures.delete('conversations.info');
    forgetSlackCaches();
    // El log de lo que no sincronizó se anota una vez por hora por canal, motivo y dirección.
    const count = async () => (await listIntegrationEvents(s.team.id, 'slack', 200)).filter((e) => e.kind === 'ask_sync_skipped' && e.summary === 'channel_unavailable · C_ENG').length;
    expect(await count()).toBe(1);
    fakeSlackFailures.set('conversations.info', 'channel_not_found');
    await askThreadsFor(s.team.id, issue, s.web);
    forgetSlackCaches();
    await askThreadsFor(s.team.id, issue, s.web);
    expect(await count()).toBe(1);
    fakeSlackFailures.delete('conversations.info');
    forgetSlackCaches();
  });
});
