/**
 * Track: pedidos desde Slack (Asks) con el Slack falso. Ajustes del team (solo
 * dueños y admins, nada desde otro workspace, un invitado o un token
 * delegado), pedidos por reacción y por el atajo con el modal (plantilla con
 * campos), quién figura como autor (solo con la cuenta verificada y si ve el
 * team), un reclamo por mensaje, nada de canales sin configurar, de otro
 * Slack o privados sin el bot, y los avisos al hilo (cambios de estado,
 * aceptado en triage) que se cortan si el issue pasa a un team privado.
 * Datos inventados.
 */
import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb, type UserRow } from '@/lib/db';
import { realUserId, type SessionUser } from '@/lib/session';
import { addMember, createTeam } from '@/lib/teams';
import { createIssueComment, createProject, getIssue, listIssueComments, listStatuses, moveIssueToTeam, updateIssue, updateProject } from '@/lib/track-data';
import { runAsTrackViewer, setGuest, setProjectVisibility } from '@/lib/track-access';
import { setTeamRole } from '@/lib/track-team-roles';
import { createTemplate } from '@/lib/track-templates';
import { resolveTriage } from '@/lib/track-bulk';
import { createTriageRule } from '@/lib/track-triage';
import { listIntegrationEvents } from '@/lib/track-integrations';
import { runAsDelegated } from '@/lib/mcp/identity';
import {
  disconnectSlack,
  fakeSlackCalls,
  fakeSlackMessages,
  handleSlackEvent,
  handleSlackInteraction,
  saveSlackConnection,
  saveChannelSub,
  slackOnTrackEvent,
} from '@/lib/track-slack';
import { askThreadsFor, handleAskSubmission, listAskChannels, normalizeEmoji, saveAskChannel, slackTextToPlain } from '@/lib/track-slack-asks';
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

    const form = await createTemplate(s.web, { name: 'Access request', fields: [{ id: 'why', label: 'Why', type: 'text', required: true }] });
    const add = (body: Record<string, unknown>) => () => route.POST(req(URL_, 'POST', { projectId: s.web.id, ...body }));

    expect((await call(null, add({ channelId: 'C_ENG' }))).status).toBe(401);
    expect((await call(asStranger, add({ channelId: 'C_ENG' }))).status).toBe(404);
    expect((await call(s.as(s.dev), add({ channelId: 'C_ENG' }))).status).toBe(403);
    expect((await call(s.as(guest), add({ channelId: 'C_ENG' }))).status).toBe(403);
    // Un token delegado (MCP) no cambia adónde van los pedidos, aunque sea del dueño del team.
    const delegated = await runAsDelegated({ real: s.lead, pinnedTeamId: s.team.id, apiPath: URL_ }, () => call(s.as(s.lead), add({ channelId: 'C_ENG' })));
    expect(delegated.status).toBe(403);
    // Sumar o cambiar canales está en pausa: tampoco el dueño del team ni un admin.
    for (const body of [{ channelId: 'C_ENG' }, { channelId: 'C_ENG', emoji: ':ticket:', templateId: form.id }, { channelId: 'C_PRIVATE' }]) {
      expect(await call(s.as(s.lead), add(body))).toMatchObject({ status: 409, body: { error: 'asks_paused' } });
      expect(await call(s.as(s.owner), add(body))).toMatchObject({ status: 409, body: { error: 'asks_paused' } });
    }
    expect(await listAskChannels(s.team.id, s.web.id)).toHaveLength(0);

    // Los que ya estaban se pueden quitar.
    await saveAskChannel(s.team.id, s.web, { channelId: 'C_ENG', channelName: 'eng', emoji: 'ticket', templateId: form.id, actorId: s.lead.id });
    await saveAskChannel(s.team.id, s.web, { channelId: 'C_PRIVATE', channelName: 'private', emoji: null, templateId: null, actorId: s.owner.id });
    const saved = (await listAskChannels(s.team.id, s.web.id)).find((c) => c.channelId === 'C_ENG')!;
    expect(saved).toMatchObject({ channelId: 'C_ENG', channelName: 'eng', emoji: 'ticket', templateName: 'Access request' });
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
    await saveAskChannel(s.team.id, s.web, { channelId: 'C_PRIVNOBOT', channelName: 'secret', emoji: 'ticket', templateId: null, actorId: s.owner.id });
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

  it('con más de un workspace conectado al mismo Slack, los pedidos no van a ninguno', async () => {
    const s = await setup('ask-two');
    await saveAskChannel(s.team.id, s.web, { channelId: 'C_ENG', channelName: 'eng', emoji: 'ticket', templateId: null, actorId: s.lead.id });
    const ts = nextTs();
    fakeSlackMessages.set(`C_ENG:${ts}`, { user: 'UEXT_T', text: 'Search is slow' });
    // Otro workspace conecta el mismo Slack.
    const otherOwner = await makeUser('ask-two-other');
    const otherTeam = await createTeam(otherOwner.id, 'Other');
    await saveSlackConnection(otherTeam.id, { teamId: s.slackTeam, teamName: 'Acme', botToken: 'xoxb-other', botUserId: 'UB2', installedBy: otherOwner.id });
    await react(s.slackTeam, 'C_ENG', ts);
    expect(await askRows(s.team.id)).toHaveLength(0);
    expect(await askRows(otherTeam.id)).toHaveLength(0);
    // El atajo tampoco abre el pedido, y un envío que ya estaba abierto no entra.
    const askModals = () =>
      fakeSlackCalls.filter((c) => (c.workspaceId === s.team.id || c.workspaceId === otherTeam.id) && c.method === 'views.open' && JSON.stringify(c.body).includes('track_ask_modal')).length;
    const before = askModals();
    await handleSlackInteraction({ type: 'message_action', callback_id: 'track_ask', trigger_id: 'tr2', team: { id: s.slackTeam }, user: { id: 'UEXT_T' }, channel: { id: 'C_ENG' }, message: { ts, text: 'Search is slow' } });
    expect(askModals()).toBe(before);
    const submitted = await handleAskSubmission({
      type: 'view_submission',
      team: { id: s.slackTeam },
      user: { id: 'UEXT_T' },
      view: { callback_id: 'track_ask_modal', private_metadata: JSON.stringify({ w: s.team.id, c: (await listAskChannels(s.team.id, s.web.id))[0].id, ch: 'C_ENG', m: ts, th: ts }), state: { values: { title: { value: { value: 'Search is slow' } } } } },
    } as never);
    expect(submitted).toMatchObject({ response_action: 'errors' });
    expect(await askRows(s.team.id)).toHaveLength(0);
  });
});
