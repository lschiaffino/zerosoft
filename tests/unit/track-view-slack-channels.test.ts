/**
 * Track: una vista guardada publica en un canal de Slack cuando entra un issue
 * nuevo (lib/track-view-slack-channels.ts y /api/track/view-channels), como en
 * Linear. Lo elige el dueño de la vista o un admin; solo salen issues de teams
 * abiertos a todo el workspace (de un team privado, nada, ni el título); se
 * vuelve a mirar al mandarlo; quitar el canal o desconectar Slack lo corta.
 * Además, el caso borde del DM: un aviso sin leer del mismo issue desde una
 * vista sin Slack no deja salir el DM cuando entra a otra vista con Slack.
 * Datos inventados; el Slack es el falso (SLACK_FAKE): nada sale a Slack.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SessionUser } from '@/lib/session';
import type { UserRow } from '@/lib/db';
import { getDb } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createIssue, createIssueView, createProject, deleteIssueView, updateIssue } from '@/lib/track-data';
import { createListView } from '@/lib/track-list-views';
import { setViewShared } from '@/lib/track-ux';
import { setProjectVisibility } from '@/lib/track-access';
import { disconnectSlack, fakeSlackCalls, saveSlackConnection } from '@/lib/track-slack';
import { confirmSlackDmLink, connectSlackDm, sendSlackNotifications } from '@/lib/track-slack-dm';
import { subscribeToView } from '@/lib/track-view-subscriptions';
import { getViewChannel, runViewChannelPost } from '@/lib/track-view-slack-channels';
import channelsMigration from '@/lib/schema/migration-files/20261209_0640_track_view_slack_channels';
import { makeUser } from './helpers';

process.env.SLACK_FAKE = '1';

// Los avisos de vistas y la cola de Slack salen en after() (lib/track-events): se juntan y se esperan.
const pending = vi.hoisted(() => ({ jobs: [] as Array<Promise<unknown>> }));
const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
  isWorkspaceAdmin: (u: { role?: string }) => u.role === 'owner' || u.role === 'admin',
}));
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (task: () => Promise<void>) => {
    pending.jobs.push(task().catch(() => {}));
  },
}));
vi.mock('@/lib/events', () => ({ emitEvent: async () => {} }));

const route = await import('@/app/api/track/view-channels/route');

async function flush() {
  while (pending.jobs.length) await Promise.all(pending.jobs.splice(0));
}

const rand = () => crypto.randomUUID().slice(0, 6);
const URGENT = { match: 'and', rules: [{ field: 'priority', op: 'is', values: ['urgent'] }] };
const HIGH = { match: 'and', rules: [{ field: 'priority', op: 'is', values: ['urgent', 'high'] }] };

const req = (method: string, body?: unknown, query = '') =>
  new NextRequest(`http://x/api/track/view-channels${query}`, {
    method,
    ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  }) as never;

/** Un workspace (equipo) con dueño (admin) y miembro, un team abierto, Slack conectado y una vista del miembro. */
async function workspace(label: string) {
  const owner = await makeUser(`${label}-owner`);
  const member = await makeUser(`${label}-member`);
  const other = await makeUser(`${label}-other`);
  const team = await createTeam(owner.id, 'Acme');
  await addMember(team.id, member.id, 'member');
  await addMember(team.id, other.id, 'member');
  const project = await createProject(owner.id, team.id, { name: 'Alpha', slug: `s${rand()}` });
  await saveSlackConnection(team.id, { teamId: `T${rand().toUpperCase()}`, teamName: 'Acme Slack', botToken: 'xoxb-test', botUserId: 'UB', installedBy: owner.id });
  const view = await createIssueView(project.id, member.id, { name: 'Urgentes', viewType: 'list', filters: URGENT, sort: 'manual' } as never);
  const as = (u: UserRow): SessionUser =>
    (u.id === owner.id ? { ...owner, team, role: 'owner', apps: '*' } : { ...owner, actingUser: u, team, role: 'member', apps: '*' }) as unknown as SessionUser;
  const scope = { teamId: team.id, ownerId: owner.id, workspaceId: team.id };
  return { owner, member, other, team, project, view, as, scope };
}

/** Lo que el Slack falso recibió como mensaje en ese canal de ese workspace. */
const channelPosts = (workspaceId: string, channel: string) =>
  fakeSlackCalls.filter((c) => c.workspaceId === workspaceId && c.method === 'chat.postMessage' && c.body.channel === channel).map((c) => String(c.body.text));

async function viewPosts(workspaceId: string) {
  return (await getDb()
    .prepare("SELECT id, status, payload FROM track_integration_outbox WHERE workspace_id = ? AND provider = 'slack' AND kind = 'view_post' ORDER BY created_at, rowid")
    .all(workspaceId)) as Array<{ id: string; status: string; payload: string }>;
}

afterEach(() => {
  session.user = null;
});

describe('Canal de Slack de una vista: quién lo elige', () => {
  it('el dueño elige un canal de la instalación; GET lo muestra; quitarlo lo borra', async () => {
    const w = await workspace('vch-owner');
    session.user = w.as(w.member);
    const get = await (await route.GET(req('GET'))).json();
    expect(get).toMatchObject({ connected: true, admin: false, rows: [] });
    const options = await (await route.GET(req('GET', undefined, '?options=1'))).json();
    // Al dueño de una vista no admin: solo los públicos.
    expect(options.channels.map((c: { id: string }) => c.id)).toEqual(['C_ENG', 'C_GENERAL']);

    const res = await route.POST(req('POST', { kind: 'team', viewId: w.view.id, channelId: 'C_ENG', locale: 'es' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ channelId: 'C_ENG', channelName: 'eng' });
    expect(await getViewChannel('team', w.view.id)).toMatchObject({ channelId: 'C_ENG', channelName: 'eng', workspaceId: w.team.id });
    expect((await (await route.GET(req('GET'))).json()).rows).toEqual([{ kind: 'team', viewId: w.view.id, channelId: 'C_ENG', channelName: 'eng' }]);

    // Un canal que no está en la instalación (o privado, para quien no es admin): 400.
    expect((await route.POST(req('POST', { kind: 'team', viewId: w.view.id, channelId: 'C_NOPE' }))).status).toBe(400);
    expect((await route.POST(req('POST', { kind: 'team', viewId: w.view.id, channelId: 'C_PRIVATE' }))).status).toBe(400);
    expect((await getViewChannel('team', w.view.id))?.channelId).toBe('C_ENG');

    const del = await route.DELETE(req('DELETE', undefined, `?kind=team&viewId=${w.view.id}`));
    expect(del.status).toBe(200);
    expect(await getViewChannel('team', w.view.id)).toBeNull();
    expect((await route.DELETE(req('DELETE', undefined, `?kind=team&viewId=${w.view.id}`))).status).toBe(404);
  });

  it('otra persona del workspace no lo cambia (403 en una vista compartida, 404 si no la ve); un admin sí', async () => {
    const w = await workspace('vch-perm');
    session.user = w.as(w.other);
    // Sin compartir: no la ve.
    expect((await route.POST(req('POST', { kind: 'team', viewId: w.view.id, channelId: 'C_ENG' }))).status).toBe(404);
    await setViewShared(w.view.id, true);
    expect((await route.POST(req('POST', { kind: 'team', viewId: w.view.id, channelId: 'C_ENG' }))).status).toBe(403);
    expect(await getViewChannel('team', w.view.id)).toBeNull();

    session.user = w.as(w.owner);
    expect((await route.POST(req('POST', { kind: 'team', viewId: w.view.id, channelId: 'C_GENERAL' }))).status).toBe(200);
    session.user = w.as(w.other);
    expect((await route.DELETE(req('DELETE', undefined, `?kind=team&viewId=${w.view.id}`))).status).toBe(403);
    expect((await getViewChannel('team', w.view.id))?.channelId).toBe('C_GENERAL');
    // Quien no se loguea: 401.
    session.user = null;
    expect((await route.GET(req('GET'))).status).toBe(401);
  });

  it('una vista de un team privado no puede tener canal', async () => {
    const w = await workspace('vch-privview');
    await setProjectVisibility(w.project.id, 'private', w.member.id);
    session.user = w.as(w.member);
    const res = await route.POST(req('POST', { kind: 'team', viewId: w.view.id, channelId: 'C_ENG' }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'private_team' });
  });

  it('sin Slack conectado: GET dice que no, no hay canales para elegir y elegir uno da 409', async () => {
    const w = await workspace('vch-off');
    await disconnectSlack(w.team.id);
    session.user = w.as(w.member);
    expect(await (await route.GET(req('GET'))).json()).toMatchObject({ connected: false, rows: [] });
    expect((await route.GET(req('GET', undefined, '?options=1'))).status).toBe(409);
    expect((await route.POST(req('POST', { kind: 'team', viewId: w.view.id, channelId: 'C_ENG' }))).status).toBe(409);
  });
});

describe('Canal de Slack de una vista: qué se publica', () => {
  it('un issue nuevo que entra a la vista se publica en el canal (una vez); uno que no entra, no', async () => {
    const w = await workspace('vch-post');
    session.user = w.as(w.member);
    await route.POST(req('POST', { kind: 'team', viewId: w.view.id, channelId: 'C_ENG' }));
    const issue = await createIssue(w.project.id, w.owner.id, { title: 'Checkout caido', priority: 'urgent' });
    const low = await createIssue(w.project.id, w.owner.id, { title: 'Detalle menor', priority: 'low' });
    await flush();
    const posts = channelPosts(w.team.id, 'C_ENG');
    expect(posts).toHaveLength(1);
    expect(posts[0]).toContain(issue.identifier);
    expect(posts[0]).toContain('Checkout caido');
    expect(posts[0]).toContain('Urgentes');
    expect(posts.some((t) => t.includes(low.identifier))).toBe(false);
    // La cola guarda solo ids, nunca el título.
    const rows = await viewPosts(w.team.id);
    expect(rows.every((r) => r.status === 'sent' && !r.payload.includes('Checkout'))).toBe(true);

    // Cambiarlo para que entre también publica; seguir adentro no repite.
    await updateIssue(low.id, { priority: 'urgent' }, w.owner.id);
    await flush();
    await updateIssue(low.id, { title: 'Detalle menor (urgente)' }, w.owner.id);
    await flush();
    expect(channelPosts(w.team.id, 'C_ENG').filter((t) => t.includes(low.identifier))).toHaveLength(1);
  });

  it('el mensaje sale en el idioma de quien eligió el canal', async () => {
    const w = await workspace('vch-locale');
    session.user = w.as(w.member);
    await route.POST(req('POST', { kind: 'team', viewId: w.view.id, channelId: 'C_GENERAL', locale: 'es' }));
    await createIssue(w.project.id, w.owner.id, { title: 'En castellano', priority: 'urgent' });
    await flush();
    expect(channelPosts(w.team.id, 'C_GENERAL')[0]).toContain('Entró a la vista');
  });

  it('dos vistas con el mismo canal: un solo mensaje por cambio', async () => {
    const w = await workspace('vch-two');
    const second = await createIssueView(w.project.id, w.member.id, { name: 'Altas', viewType: 'list', filters: HIGH, sort: 'manual' } as never);
    session.user = w.as(w.member);
    await route.POST(req('POST', { kind: 'team', viewId: w.view.id, channelId: 'C_ENG' }));
    await route.POST(req('POST', { kind: 'team', viewId: second.id, channelId: 'C_ENG' }));
    const issue = await createIssue(w.project.id, w.owner.id, { title: 'En las dos', priority: 'urgent' });
    await flush();
    expect(channelPosts(w.team.id, 'C_ENG').filter((t) => t.includes(issue.identifier))).toHaveLength(1);
  });

  it('un issue de un team privado no sale, ni el título, aunque el dueño de la vista lo vea', async () => {
    const w = await workspace('vch-private');
    const secret = await createProject(w.owner.id, w.team.id, { name: 'Secreto', slug: `p${rand()}` });
    await setProjectVisibility(secret.id, 'private', w.owner.id);
    // Una vista de Issues (todo el workspace) del admin, que sí ve el team privado.
    const view = await createListView(w.owner.id, w.team.id, 'workspace-issues', { name: 'Todo urgente', viewType: 'list', filters: URGENT, sort: 'manual', shared: false } as never, w.team.id);
    session.user = w.as(w.owner);
    expect((await route.POST(req('POST', { kind: 'list', viewId: view.id, channelId: 'C_ENG' }))).status).toBe(200);

    const hidden = await createIssue(secret.id, w.member.id, { title: 'Despidos marzo', priority: 'urgent' });
    await flush();
    expect(await viewPosts(w.team.id)).toHaveLength(0);
    expect(channelPosts(w.team.id, 'C_ENG').some((t) => t.includes('Despidos') || t.includes(hidden.identifier))).toBe(false);

    // Uno del team abierto, sí.
    const open = await createIssue(w.project.id, w.member.id, { title: 'Abierto', priority: 'urgent' });
    await flush();
    expect(channelPosts(w.team.id, 'C_ENG').some((t) => t.includes(open.identifier))).toBe(true);
  });

  it('al mandarse se vuelve a mirar: team que pasó a privado, canal quitado o cambiado, vista borrada', async () => {
    const w = await workspace('vch-recheck');
    session.user = w.as(w.member);
    await route.POST(req('POST', { kind: 'team', viewId: w.view.id, channelId: 'C_ENG' }));
    const issue = await createIssue(w.project.id, w.owner.id, { title: 'Encolado', priority: 'urgent' });
    await flush();
    const before = channelPosts(w.team.id, 'C_ENG').length;
    const payload = { viewKind: 'team', viewId: w.view.id, channel: 'C_ENG', issueId: issue.id };

    await getDb().prepare("UPDATE track_projects SET visibility = 'private' WHERE id = ?").run(w.project.id);
    await expect(runViewChannelPost(w.team.id, payload)).rejects.toThrow('not_visible');
    await getDb().prepare("UPDATE track_projects SET visibility = 'workspace' WHERE id = ?").run(w.project.id);

    // Otro workspace no publica con este canal.
    await expect(runViewChannelPost('otro-workspace', payload)).rejects.toThrow('view_channel_off');

    await route.POST(req('POST', { kind: 'team', viewId: w.view.id, channelId: 'C_GENERAL' }));
    await expect(runViewChannelPost(w.team.id, payload)).rejects.toThrow('view_channel_off');

    await route.DELETE(req('DELETE', undefined, `?kind=team&viewId=${w.view.id}`));
    await expect(runViewChannelPost(w.team.id, payload)).rejects.toThrow('view_channel_off');
    const after = await createIssue(w.project.id, w.owner.id, { title: 'Sin canal', priority: 'urgent' });
    await flush();
    expect(fakeSlackCalls.some((c) => c.workspaceId === w.team.id && c.method === 'chat.postMessage' && String(c.body.text).includes(after.identifier))).toBe(false);
    expect(channelPosts(w.team.id, 'C_ENG')).toHaveLength(before);

    // Borrar la vista borra su canal.
    await route.POST(req('POST', { kind: 'team', viewId: w.view.id, channelId: 'C_ENG' }));
    await deleteIssueView(w.view.id);
    expect(await getViewChannel('team', w.view.id)).toBeNull();
  });

  it('desconectar Slack borra los canales de las vistas y no se publica nada', async () => {
    const w = await workspace('vch-disc');
    session.user = w.as(w.member);
    await route.POST(req('POST', { kind: 'team', viewId: w.view.id, channelId: 'C_ENG' }));
    await disconnectSlack(w.team.id);
    expect(await getViewChannel('team', w.view.id)).toBeNull();
    await createIssue(w.project.id, w.owner.id, { title: 'Sin Slack', priority: 'urgent' });
    await flush();
    expect(await viewPosts(w.team.id)).toHaveLength(0);
  });

  it('la vista de alguien que dejó el workspace no publica', async () => {
    const w = await workspace('vch-left');
    session.user = w.as(w.member);
    await route.POST(req('POST', { kind: 'team', viewId: w.view.id, channelId: 'C_ENG' }));
    await getDb().prepare('DELETE FROM team_members WHERE team_id = ? AND user_id = ?').run(w.team.id, w.member.id);
    await createIssue(w.project.id, w.owner.id, { title: 'Ya no esta', priority: 'urgent' });
    await flush();
    expect(await viewPosts(w.team.id)).toHaveLength(0);
  });
});

describe('DM de una vista suscripta: caso borde', () => {
  it('con un aviso sin leer del issue desde una vista sin Slack, entrar a otra vista con Slack no manda DM', async () => {
    const w = await workspace('vch-dedupe');
    // Vincula la cuenta de Slack del miembro (pide el vínculo y confirma el link del DM con su sesión).
    const now = new Date(Date.now() - 60_000);
    expect(await connectSlackDm(w.team.id, w.member.id, { now })).toEqual({ ok: true, status: 'pending' });
    const pendingReq = (await getDb().prepare('SELECT slack_user_id FROM track_slack_link_requests WHERE user_id = ? AND workspace_id = ?').get(w.member.id, w.team.id)) as {
      slack_user_id: string;
    };
    const token = fakeSlackCalls
      .filter((c) => c.workspaceId === w.team.id && c.method === 'chat.postMessage' && c.body.channel === pendingReq.slack_user_id)
      .map((c) => /#slack-confirm=([A-Za-z0-9_-]+)/.exec(JSON.stringify(c.body.blocks ?? []))?.[1] ?? '')
      .filter(Boolean)
      .pop();
    expect(await confirmSlackDmLink(w.team.id, w.member.id, token ?? '', { now })).toEqual({ ok: true });

    // Vista "Altas" sin Slack; vista "Urgentes" con Slack.
    const high = await createIssueView(w.project.id, w.member.id, { name: 'Altas', viewType: 'list', filters: { match: 'and', rules: [{ field: 'priority', op: 'is', values: ['high'] }] }, sort: 'manual' } as never);
    await subscribeToView('team', high.id, w.member.id, w.scope);
    await subscribeToView('team', w.view.id, w.member.id, w.scope, { slack: true });

    const issue = await createIssue(w.project.id, w.owner.id, { title: 'Sube de a poco', priority: 'high' });
    await flush();
    const first = (await getDb().prepare("SELECT id, meta FROM notifications WHERE user_id = ? AND type = 'track_view' AND source_id = ?").all(w.member.id, issue.id)) as Array<{ id: string; meta: string }>;
    expect(first).toHaveLength(1);
    expect(JSON.parse(first[0].meta)).toMatchObject({ viewId: high.id });

    // Sin leer ese aviso, el issue pasa a urgente y entra a la vista con Slack: no hay aviso nuevo ni DM.
    await updateIssue(issue.id, { priority: 'urgent' }, w.owner.id);
    await flush();
    const after = (await getDb().prepare("SELECT id FROM notifications WHERE user_id = ? AND type = 'track_view' AND source_id = ?").all(w.member.id, issue.id)) as Array<{ id: string }>;
    expect(after.map((n) => n.id)).toEqual([first[0].id]);
    await sendSlackNotifications({ now: new Date(Date.now() + 10_000) });
    const dms = await getDb()
      .prepare("SELECT id FROM track_integration_outbox WHERE provider = 'slack' AND kind = 'dm' AND json_extract(payload, '$.userId') = ?")
      .all(w.member.id);
    expect(dms).toHaveLength(0);

    // Control: otro issue que entra directo a la vista con Slack sí sale por DM.
    const direct = await createIssue(w.project.id, w.owner.id, { title: 'Urgente directo', priority: 'urgent' });
    await flush();
    // La corrida de arriba adelantó el cursor de la persona a su "ahora" de prueba: se vuelve a mirar todo.
    await getDb().prepare('UPDATE track_notify_prefs SET slack_cursor_at = NULL WHERE user_id = ?').run(w.member.id);
    await sendSlackNotifications({ now: new Date(Date.now() + 20_000) });
    const sent = (await getDb()
      .prepare("SELECT json_extract(payload, '$.notificationId') AS n FROM track_integration_outbox WHERE provider = 'slack' AND kind = 'dm' AND json_extract(payload, '$.userId') = ?")
      .all(w.member.id)) as Array<{ n: string }>;
    const directNote = (await getDb().prepare("SELECT id FROM notifications WHERE user_id = ? AND type = 'track_view' AND source_id = ?").get(w.member.id, direct.id)) as { id: string };
    expect(sent.map((r) => r.n)).toEqual([directNote.id]);
  });
});

describe('Migración', () => {
  it('crea la tabla y se puede correr dos veces', async () => {
    const { createClient } = await import('@libsql/client');
    const os = await import('os');
    const path = await import('path');
    const client = createClient({ url: `file:${path.join(os.tmpdir(), `mig-${crypto.randomUUID()}.db`)}` });
    await channelsMigration.up(client);
    await channelsMigration.up(client);
    const cols = (await client.execute('PRAGMA table_info(track_view_slack_channels)')).rows.map((r) => String(r.name));
    expect(cols).toEqual(expect.arrayContaining(['view_kind', 'view_id', 'workspace_id', 'channel_id', 'channel_name', 'locale']));
    client.close();
  });
});
