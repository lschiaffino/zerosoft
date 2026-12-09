/**
 * Track: el aviso de una vista suscripta también por DM de Slack
 * (lib/track-view-subscriptions.ts, lib/track-slack-dm.ts y
 * /api/track/view-subscriptions). Sale solo si esa suscripción pide Slack, a
 * quien la pidió, una vez aunque el issue entre a varias vistas, nunca a quien
 * hizo el cambio, y al mandarse se vuelve a mirar: la suscripción (apagada o
 * borrada), el vínculo y que la persona todavía vea el issue. Datos
 * inventados; el Slack es el falso (SLACK_FAKE): nada sale a Slack.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SessionUser } from '@/lib/session';
import type { UserRow } from '@/lib/db';
import { getDb } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createIssue, createIssueView, createProject, deleteIssueView, updateIssue } from '@/lib/track-data';
import { setViewShared } from '@/lib/track-ux';
import { fakeSlackCalls, saveSlackConnection } from '@/lib/track-slack';
import { confirmSlackDmLink, connectSlackDm, dmCategory, getSlackLink, runSlackDm, sendSlackNotifications } from '@/lib/track-slack-dm';
import { listViewSubscriptions, slackViewSubscriptions, subscribeToView, unsubscribeFromView } from '@/lib/track-view-subscriptions';
import slackColumnMigration from '@/lib/schema/migration-files/20261209_0236_track_view_subscriptions_slack';
import { makeUser } from './helpers';

process.env.SLACK_FAKE = '1';

// Los avisos de vistas salen en after() (lib/track-events): se juntan y se esperan.
const pending = vi.hoisted(() => ({ jobs: [] as Array<Promise<unknown>> }));
const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (task: () => Promise<void>) => {
    pending.jobs.push(task().catch(() => {}));
  },
}));
vi.mock('@/lib/events', () => ({ emitEvent: async () => {} }));

const route = await import('@/app/api/track/view-subscriptions/route');

async function flush() {
  while (pending.jobs.length) await Promise.all(pending.jobs.splice(0));
}

const rand = () => crypto.randomUUID().slice(0, 6);
const later = () => new Date(Date.now() + 10_000);
const past = () => new Date(Date.now() - 60_000);
const URGENT = { match: 'and', rules: [{ field: 'priority', op: 'is', values: ['urgent'] }] };
const HIGH = { match: 'and', rules: [{ field: 'priority', op: 'is', values: ['urgent', 'high'] }] };

const post = (body: unknown) =>
  new NextRequest('http://x/api/track/view-subscriptions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }) as never;

/** Un workspace (equipo) con dueño y miembro, un team de Track, Slack conectado y una vista del miembro. */
async function workspace(label: string) {
  const owner = await makeUser(`${label}-owner`);
  const member = await makeUser(`${label}-member`);
  const team = await createTeam(owner.id, 'Acme');
  await addMember(team.id, member.id, 'member');
  const project = await createProject(owner.id, team.id, { name: 'Alpha', slug: `s${rand()}` });
  await saveSlackConnection(team.id, { teamId: `T${rand().toUpperCase()}`, teamName: 'Acme Slack', botToken: 'xoxb-test', botUserId: 'UB', installedBy: owner.id });
  const view = await createIssueView(project.id, member.id, { name: 'Urgentes', viewType: 'list', filters: URGENT, sort: 'manual' } as never);
  const as = (u: UserRow): SessionUser =>
    (u.id === owner.id ? { ...owner, team, role: 'owner', apps: '*' } : { ...owner, actingUser: u, team, role: 'member', apps: '*' }) as unknown as SessionUser;
  const scope = { teamId: team.id, ownerId: owner.id, workspaceId: team.id };
  return { owner, member, team, project, view, as, scope };
}

/** Vincula la cuenta de Slack como lo haría la persona: pide el vínculo y confirma el link del DM con su sesión. */
async function linkAndConfirm(workspaceId: string, userId: string) {
  const now = past();
  expect(await connectSlackDm(workspaceId, userId, { now })).toEqual({ ok: true, status: 'pending' });
  const req = (await getDb().prepare('SELECT slack_user_id FROM track_slack_link_requests WHERE user_id = ? AND workspace_id = ?').get(userId, workspaceId)) as {
    slack_user_id: string;
  };
  const confirm = fakeSlackCalls
    .filter((c) => c.workspaceId === workspaceId && c.method === 'chat.postMessage' && c.body.channel === req.slack_user_id)
    .map((c) => JSON.stringify(c.body.blocks ?? []))
    .map((b) => /#slack-confirm=([A-Za-z0-9_-]+)/.exec(b)?.[1] ?? '')
    .filter(Boolean)
    .pop();
  expect(await confirmSlackDmLink(workspaceId, userId, confirm ?? '', { now })).toEqual({ ok: true });
  return req.slack_user_id;
}

async function viewNotices(userId: string, issueId: string) {
  return (await getDb()
    .prepare("SELECT id, meta FROM notifications WHERE user_id = ? AND type = 'track_view' AND source_id = ? ORDER BY created_at")
    .all(userId, issueId)) as Array<{ id: string; meta: string }>;
}

async function dms(userId: string) {
  return (await getDb()
    .prepare(
      "SELECT id, workspace_id, status, payload FROM track_integration_outbox WHERE provider = 'slack' AND kind = 'dm' AND json_extract(payload, '$.userId') = ? ORDER BY created_at, rowid",
    )
    .all(userId)) as Array<{ id: string; workspace_id: string; status: string; payload: string }>;
}

const notificationOf = (row: { payload: string }) => (JSON.parse(row.payload) as { notificationId: string }).notificationId;

/** Lo que el Slack falso recibió como DM a esa cuenta (sin los de confirmar el vínculo). */
const dmTexts = (workspaceId: string, slackUserId: string) =>
  fakeSlackCalls
    .filter((c) => c.workspaceId === workspaceId && c.method === 'chat.postMessage' && c.body.channel === slackUserId)
    .filter((c) => !JSON.stringify(c.body.blocks ?? []).includes('track_dm_confirm'))
    .map((c) => String(c.body.text));

afterEach(() => {
  session.user = null;
});

describe('Vistas suscriptas por Slack: qué se elige', () => {
  it('el aviso de una vista es la categoría "views", solo de issues', () => {
    expect(dmCategory({ type: 'track_view', source_type: 'track_issue' })).toBe('views');
    expect(dmCategory({ type: 'track_view', source_type: 'track_comment' })).toBeNull();
    expect(dmCategory({ type: 'track_view', source_type: 'crm_deal' })).toBeNull();
  });

  it('la API prende y apaga Slack por vista; suscribirse de nuevo sin decir nada lo deja como estaba; dejar de seguir lo borra', async () => {
    const w = await workspace('vss-api');
    session.user = w.as(w.member);
    let res = await route.POST(post({ kind: 'team', viewId: w.view.id, subscribed: true }));
    expect(await res.json()).toMatchObject({ subscribed: true, slack: false });
    res = await route.POST(post({ kind: 'team', viewId: w.view.id, subscribed: true, slack: true }));
    expect(await res.json()).toMatchObject({ subscribed: true, slack: true });
    expect(await listViewSubscriptions(w.member.id)).toEqual([{ kind: 'team', viewId: w.view.id, slack: true }]);
    await route.POST(post({ kind: 'team', viewId: w.view.id, subscribed: true }));
    expect((await slackViewSubscriptions(w.member.id)).size).toBe(1);
    await route.POST(post({ kind: 'team', viewId: w.view.id, subscribed: false }));
    await route.POST(post({ kind: 'team', viewId: w.view.id, subscribed: true }));
    expect(await listViewSubscriptions(w.member.id)).toEqual([{ kind: 'team', viewId: w.view.id, slack: false }]);
    // Tipo equivocado: 400, nada cambia.
    expect((await route.POST(post({ kind: 'team', viewId: w.view.id, subscribed: true, slack: 'yes' }))).status).toBe(400);
  });

  it('prender Slack en una vista ajena no compartida: 404 y no queda nada', async () => {
    const w = await workspace('vss-404');
    const mine = await createIssueView(w.project.id, w.owner.id, { name: 'Del dueño', viewType: 'list', filters: URGENT, sort: 'manual' } as never);
    session.user = w.as(w.member);
    expect((await route.POST(post({ kind: 'team', viewId: mine.id, subscribed: true, slack: true }))).status).toBe(404);
    expect(await slackViewSubscriptions(w.member.id)).toEqual(new Set());
  });

  it('GET dice si los DMs de Slack están listos para la persona en este workspace', async () => {
    const w = await workspace('vss-ready');
    session.user = w.as(w.member);
    expect(await (await route.GET()).json()).toMatchObject({ slackReady: false });
    await linkAndConfirm(w.team.id, w.member.id);
    expect(await (await route.GET()).json()).toMatchObject({ slackReady: true });
  });

  it('la migración agrega la columna apagada y se puede correr dos veces', async () => {
    const { createClient } = await import('@libsql/client');
    const os = await import('os');
    const path = await import('path');
    const client = createClient({ url: `file:${path.join(os.tmpdir(), `mig-${crypto.randomUUID()}.db`)}` });
    await client.executeMultiple(`
      CREATE TABLE track_view_subscriptions (view_kind TEXT NOT NULL, view_id TEXT NOT NULL, user_id TEXT NOT NULL, scope_team_id TEXT,
        owner_id TEXT, workspace_id TEXT, created_at TEXT NOT NULL, PRIMARY KEY (view_kind, view_id, user_id));
      INSERT INTO track_view_subscriptions (view_kind, view_id, user_id, created_at) VALUES ('team', 'v1', 'u1', '2026-12-08');
    `);
    await slackColumnMigration.up(client);
    await slackColumnMigration.up(client);
    expect((await client.execute('SELECT view_id, slack FROM track_view_subscriptions')).rows.map((r) => [r.view_id, r.slack])).toEqual([['v1', 0]]);
    client.close();
    // La base de las pruebas ya la tiene (corre todas las migraciones).
    const cols = (await getDb().prepare('PRAGMA table_info(track_view_subscriptions)').all()) as Array<{ name: string }>;
    expect(cols.map((c) => c.name)).toContain('slack');
  });
});

describe('Vistas suscriptas por Slack: envío', () => {
  it('con Slack prendido en la vista: un DM con la línea y el título del issue; sin Slack, solo la bandeja', async () => {
    const w = await workspace('vss-send');
    const slackUser = await linkAndConfirm(w.team.id, w.member.id);
    await subscribeToView('team', w.view.id, w.member.id, w.scope, { slack: true });
    const issue = await createIssue(w.project.id, w.owner.id, { title: 'Checkout caido', priority: 'urgent' });
    await flush();
    const notes = await viewNotices(w.member.id, issue.id);
    expect(notes).toHaveLength(1);
    await sendSlackNotifications({ now: later() });
    const rows = await dms(w.member.id);
    expect(rows.map(notificationOf)).toEqual([notes[0].id]);
    expect(rows[0]).toMatchObject({ workspace_id: w.team.id, status: 'sent' });
    const texts = dmTexts(w.team.id, slackUser);
    expect(texts.some((t) => t.includes(issue.identifier) && t.includes('Checkout caido'))).toBe(true);

    // Apagado en la vista: el aviso sigue en la bandeja, sin DM.
    await subscribeToView('team', w.view.id, w.member.id, w.scope, { slack: false });
    const other = await createIssue(w.project.id, w.owner.id, { title: 'Otro', priority: 'urgent' });
    await flush();
    expect(await viewNotices(w.member.id, other.id)).toHaveLength(1);
    await sendSlackNotifications({ now: later() });
    expect((await dms(w.member.id)).map(notificationOf)).toEqual([notes[0].id]);
  });

  it('no depende de las casillas de los ajustes, pero sí de tener los DMs prendidos', async () => {
    const w = await workspace('vss-types');
    await linkAndConfirm(w.team.id, w.member.id);
    await getDb().prepare('UPDATE track_notify_prefs SET slack_types = ? WHERE user_id = ?').run(JSON.stringify(['assigned']), w.member.id);
    await subscribeToView('team', w.view.id, w.member.id, w.scope, { slack: true });
    const a = await createIssue(w.project.id, w.owner.id, { title: 'Uno', priority: 'urgent' });
    await flush();
    await sendSlackNotifications({ now: later() });
    expect(await dms(w.member.id)).toHaveLength(1);
    expect(notificationOf((await dms(w.member.id))[0])).toBe((await viewNotices(w.member.id, a.id))[0].id);

    await getDb().prepare('UPDATE track_notify_prefs SET slack_enabled = 0 WHERE user_id = ?').run(w.member.id);
    await createIssue(w.project.id, w.owner.id, { title: 'Dos', priority: 'urgent' });
    await flush();
    await sendSlackNotifications({ now: later() });
    expect(await dms(w.member.id)).toHaveLength(1);
  });

  it('sin cuenta de Slack vinculada: la vista con Slack no manda nada (queda en la bandeja)', async () => {
    const w = await workspace('vss-nolink');
    await subscribeToView('team', w.view.id, w.member.id, w.scope, { slack: true });
    const issue = await createIssue(w.project.id, w.owner.id, { title: 'Sin vinculo', priority: 'urgent' });
    await flush();
    expect(await viewNotices(w.member.id, issue.id)).toHaveLength(1);
    await sendSlackNotifications({ now: later() });
    expect(await dms(w.member.id)).toHaveLength(0);
  });

  it('el issue entra a dos vistas (una con Slack): un aviso y un DM, nunca dos', async () => {
    const w = await workspace('vss-two');
    await linkAndConfirm(w.team.id, w.member.id);
    const second = await createIssueView(w.project.id, w.member.id, { name: 'Altas', viewType: 'list', filters: HIGH, sort: 'manual' } as never);
    // La primera (más vieja) sin Slack, la segunda con Slack: el aviso que queda es el de Slack.
    await subscribeToView('team', w.view.id, w.member.id, w.scope);
    await subscribeToView('team', second.id, w.member.id, w.scope, { slack: true });
    const issue = await createIssue(w.project.id, w.owner.id, { title: 'En las dos', priority: 'urgent' });
    await flush();
    const notes = await viewNotices(w.member.id, issue.id);
    expect(notes).toHaveLength(1);
    expect(JSON.parse(notes[0].meta)).toMatchObject({ viewId: second.id });
    await sendSlackNotifications({ now: later() });
    await sendSlackNotifications({ now: later() });
    expect((await dms(w.member.id)).map(notificationOf)).toEqual([notes[0].id]);
  });

  it('quien hizo el cambio no recibe DM de su propia vista', async () => {
    const w = await workspace('vss-actor');
    await linkAndConfirm(w.team.id, w.member.id);
    await subscribeToView('team', w.view.id, w.member.id, w.scope, { slack: true });
    const issue = await createIssue(w.project.id, w.member.id, { title: 'Lo cargo yo', priority: 'low' });
    await updateIssue(issue.id, { priority: 'urgent' }, w.member.id);
    await flush();
    await sendSlackNotifications({ now: later() });
    expect(await dms(w.member.id)).toHaveLength(0);
  });

  it('al mandarse se vuelve a mirar: Slack apagado en la vista, la vista borrada o el issue que ya no ve no salen', async () => {
    const w = await workspace('vss-recheck');
    await linkAndConfirm(w.team.id, w.member.id);
    await subscribeToView('team', w.view.id, w.member.id, w.scope, { slack: true });
    const issue = await createIssue(w.project.id, w.owner.id, { title: 'Encolado', priority: 'urgent' });
    await flush();
    const n = (await viewNotices(w.member.id, issue.id))[0];
    const linkedAt = (await getSlackLink(w.member.id, w.team.id))!.linked_at;
    const payload = { notificationId: n.id, userId: w.member.id, linkedAt };

    await subscribeToView('team', w.view.id, w.member.id, w.scope, { slack: false });
    await expect(runSlackDm(w.team.id, payload)).rejects.toThrow('type_off');
    await subscribeToView('team', w.view.id, w.member.id, w.scope, { slack: true });

    await unsubscribeFromView('team', w.view.id, w.member.id);
    await expect(runSlackDm(w.team.id, payload)).rejects.toThrow('type_off');
    await subscribeToView('team', w.view.id, w.member.id, w.scope, { slack: true });

    // El team pasó a privado sin la persona: nada sale a Slack con el título.
    await getDb().prepare("UPDATE track_projects SET visibility = 'private' WHERE id = ?").run(w.project.id);
    await expect(runSlackDm(w.team.id, payload)).rejects.toThrow('not_visible');
    await sendSlackNotifications({ now: later() });
    expect(await dms(w.member.id)).toHaveLength(0);

    // Borrar la vista borra la suscripción (y con ella el Slack).
    await getDb().prepare("UPDATE track_projects SET visibility = 'workspace' WHERE id = ?").run(w.project.id);
    await deleteIssueView(w.view.id);
    expect(await slackViewSubscriptions(w.member.id)).toEqual(new Set());
    await expect(runSlackDm(w.team.id, payload)).rejects.toThrow('type_off');
  });

  it('una vista compartida que dejó de serlo no avisa ni manda DM', async () => {
    const w = await workspace('vss-unshare');
    await linkAndConfirm(w.team.id, w.member.id);
    const shared = await createIssueView(w.project.id, w.owner.id, { name: 'Del team', viewType: 'list', filters: URGENT, sort: 'manual' } as never);
    await setViewShared(shared.id, true);
    session.user = w.as(w.member);
    expect((await route.POST(post({ kind: 'team', viewId: shared.id, subscribed: true, slack: true }))).status).toBe(200);
    await setViewShared(shared.id, false);
    const issue = await createIssue(w.project.id, w.owner.id, { title: 'Ya no', priority: 'urgent' });
    await flush();
    expect(await viewNotices(w.member.id, issue.id)).toHaveLength(0);
    await sendSlackNotifications({ now: later() });
    expect(await dms(w.member.id)).toHaveLength(0);
  });
});
