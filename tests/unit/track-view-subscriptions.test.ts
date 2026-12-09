import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createIssue, createIssueView, createProject, deleteIssueView, updateIssue } from '@/lib/track-data';
import { setViewShared } from '@/lib/track-ux';
import { createListView } from '@/lib/track-list-views';
import { setProjectVisibility } from '@/lib/track-access';
import { listViewSubscriptions, rowMatches, subscribeToView, viewListOptions } from '@/lib/track-view-subscriptions';
import { inboxReason } from '@/lib/notification-inbox-filter';
import { addMember, createTeam } from '@/lib/teams';
import { ensureWorkspace } from '@/lib/workspace';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';

// Los avisos salen en after() (lib/track-events): se juntan y se esperan.
const pending = vi.hoisted(() => ({ jobs: [] as Array<Promise<unknown>> }));
const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role?: string }) => u.role === 'owner' || u.role === 'admin',
}));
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

const post = (body: unknown) =>
  new NextRequest('http://x/api/track/view-subscriptions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }) as never;

const URGENT = { match: 'and', rules: [{ field: 'priority', op: 'is', values: ['urgent'] }] };

async function setup() {
  const owner = await makeUser('vsown');
  const dev = await makeUser('vsdev');
  const outsider = await makeUser('vsout');
  const t = await createTeam(owner.id, 'Views team');
  await addMember(t.id, dev.id);
  const project = await createProject(owner.id, t.id, { name: `VS ${crypto.randomUUID().slice(0, 6)}` });
  const as = (u: { id: string; email: string }, teamId = t.id) => ({ ...u, team: { id: teamId }, workspace: { id: teamId }, role: 'member' });
  return { owner, dev, outsider, team: t, project, as };
}

async function viewNotices(userId: string, issueId?: string) {
  return (await getDb()
    .prepare(`SELECT type, title, meta, source_id FROM notifications WHERE user_id = ? AND type = 'track_view' ${issueId ? 'AND source_id = ?' : ''} ORDER BY created_at`)
    .all(...(issueId ? [userId, issueId] : [userId]))) as Array<{ type: string; title: string; meta: string; source_id: string }>;
}

describe('Track: opciones de una vista guardada', () => {
  it('una vista de team filtra por su team, sus reglas, la búsqueda, sub-issues y completados', () => {
    const opts = viewListOptions(
      { kind: 'team', teamProjectId: 'p1', filters: JSON.stringify({ ...URGENT, q: 'login', subIssues: 'hide', completed: 'none', groupBy: 'status' }) },
      'u1',
    );
    expect(opts).toMatchObject({ projectId: 'p1', q: 'login', topLevel: true, completed: 'none' });
    expect(opts?.filter?.rules).toEqual([{ field: 'priority', op: 'is', values: ['urgent'] }]);
  });

  it('las listas: Issues, My issues de quien sigue la vista, y la pestaña de un project', () => {
    expect(viewListOptions({ kind: 'list', listKey: 'workspace-issues', filters: {} }, 'u1')).toMatchObject({ filter: { rules: [] } });
    expect(viewListOptions({ kind: 'list', listKey: 'mine:assigned', filters: {} }, 'u1')?.mine).toEqual({ userId: 'u1', tab: 'assigned' });
    expect(viewListOptions({ kind: 'list', listKey: 'plan:abc', filters: {} }, 'u1')?.planId).toBe('abc');
    expect(viewListOptions({ kind: 'list', listKey: 'mine:nope', filters: {} }, 'u1')).toBeNull();
    expect(viewListOptions({ kind: 'list', listKey: 'otra', filters: {} }, 'u1')).toBeNull();
    expect(viewListOptions({ kind: 'team', teamProjectId: null, filters: {} }, 'u1')).toBeNull();
  });

  it('las vistas viejas (statusId, priority sueltos) también se entienden', () => {
    const opts = viewListOptions({ kind: 'team', teamProjectId: 'p1', filters: { priority: ['high'] } }, 'u1');
    expect(opts?.filter?.rules).toEqual([{ field: 'priority', op: 'is', values: ['high'] }]);
  });

  it('el motivo en la bandeja es "entró a la vista"', () => {
    expect(inboxReason({ type: 'track_view', source_type: 'track_issue', meta: {} })).toBe('view');
  });

  it('una fila armada con los valores de antes se evalúa con el mismo WHERE', async () => {
    expect(await rowMatches({ id: 'x', priority: 'urgent' }, 'i.priority = ?', ['urgent'])).toBe(true);
    expect(await rowMatches({ id: 'x', priority: 'low' }, 'i.priority = ?', ['urgent'])).toBe(false);
  });
});

describe('Track: suscribirse a una vista', () => {
  it('avisa cuando un issue entra a la vista (alta o cambio), una vez y nunca a quien lo cambió', async () => {
    const s = await setup();
    const view = await createIssueView(s.project.id, s.dev.id, { name: 'Urgentes', viewType: 'list', filters: URGENT, sort: 'manual' } as never);
    session.user = s.as(s.dev);
    const res = await route.POST(post({ kind: 'team', viewId: view.id, subscribed: true }));
    expect(res.status).toBe(200);
    expect(await listViewSubscriptions(s.dev.id)).toEqual([{ kind: 'team', viewId: view.id, slack: false }]);

    // Alta que entra.
    const a = await createIssue(s.project.id, s.owner.id, { title: 'Se cayó el login', priority: 'urgent' });
    await flush();
    const first = await viewNotices(s.dev.id, a.id);
    expect(first).toHaveLength(1);
    expect(JSON.parse(first[0].meta)).toMatchObject({ viewId: view.id, viewName: 'Urgentes', issueIdentifier: a.identifier });

    // Alta que no entra, después cambia y entra.
    const b = await createIssue(s.project.id, s.owner.id, { title: 'Detalle', priority: 'low' });
    await flush();
    expect(await viewNotices(s.dev.id, b.id)).toHaveLength(0);
    await updateIssue(b.id, { priority: 'urgent' }, s.owner.id);
    await flush();
    expect(await viewNotices(s.dev.id, b.id)).toHaveLength(1);

    // Ya estaba adentro: otro cambio no vuelve a avisar.
    await updateIssue(b.id, { title: 'Detalle importante' }, s.owner.id);
    await flush();
    expect(await viewNotices(s.dev.id, b.id)).toHaveLength(1);

    // Quien hizo el cambio no recibe el aviso de su propia vista.
    const c = await createIssue(s.project.id, s.dev.id, { title: 'Lo cargo yo', priority: 'urgent' });
    await flush();
    expect(await viewNotices(s.dev.id, c.id)).toHaveLength(0);
  });

  it('sale y vuelve a entrar: avisa de nuevo solo si el aviso anterior ya se leyó', async () => {
    const s = await setup();
    const view = await createIssueView(s.project.id, s.dev.id, { name: 'Urgentes', viewType: 'list', filters: URGENT, sort: 'manual' } as never);
    await subscribeToView('team', view.id, s.dev.id, { teamId: s.team.id, ownerId: s.owner.id, workspaceId: s.team.id });
    const issue = await createIssue(s.project.id, s.owner.id, { title: 'Ida y vuelta', priority: 'urgent' });
    await flush();
    await updateIssue(issue.id, { priority: 'low' }, s.owner.id);
    await updateIssue(issue.id, { priority: 'urgent' }, s.owner.id);
    await flush();
    expect(await viewNotices(s.dev.id, issue.id)).toHaveLength(1);
    await getDb().prepare("UPDATE notifications SET read_at = datetime('now') WHERE user_id = ? AND source_id = ?").run(s.dev.id, issue.id);
    await updateIssue(issue.id, { priority: 'low' }, s.owner.id);
    await updateIssue(issue.id, { priority: 'urgent' }, s.owner.id);
    await flush();
    expect(await viewNotices(s.dev.id, issue.id)).toHaveLength(2);
  });

  it('respeta lo que ve cada persona: un team privado sin acceso no avisa', async () => {
    const s = await setup();
    const view = await createIssueView(s.project.id, s.owner.id, { name: 'Urgentes', viewType: 'list', filters: URGENT, sort: 'manual' } as never);
    await setViewShared(view.id, true);
    await subscribeToView('team', view.id, s.dev.id, { teamId: s.team.id, ownerId: s.owner.id, workspaceId: s.team.id });
    await setProjectVisibility(s.project.id, 'private', s.owner.id);
    const issue = await createIssue(s.project.id, s.owner.id, { title: 'Secreto', priority: 'urgent' });
    await flush();
    expect(await viewNotices(s.dev.id, issue.id)).toHaveLength(0);
  });

  it('una vista personal de otro no se puede seguir, y alguien de afuera tampoco sigue las del team', async () => {
    const s = await setup();
    const view = await createIssueView(s.project.id, s.owner.id, { name: 'Mía', viewType: 'list', filters: URGENT, sort: 'manual' } as never);
    session.user = s.as(s.dev);
    expect((await route.POST(post({ kind: 'team', viewId: view.id, subscribed: true }))).status).toBe(404);
    await setViewShared(view.id, true);
    expect((await route.POST(post({ kind: 'team', viewId: view.id, subscribed: true }))).status).toBe(200);
    const other = await createTeam(s.outsider.id, 'Otro');
    session.user = s.as(s.outsider, other.id);
    expect((await route.POST(post({ kind: 'team', viewId: view.id, subscribed: true }))).status).toBe(404);
  });

  it('una suscripción a una vista que dejó de ser compartida o se borró no avisa', async () => {
    const s = await setup();
    const view = await createIssueView(s.project.id, s.owner.id, { name: 'Urgentes', viewType: 'list', filters: URGENT, sort: 'manual' } as never);
    await setViewShared(view.id, true);
    await subscribeToView('team', view.id, s.dev.id, { teamId: s.team.id, ownerId: s.owner.id, workspaceId: s.team.id });
    await setViewShared(view.id, false);
    const a = await createIssue(s.project.id, s.owner.id, { title: 'Uno', priority: 'urgent' });
    await flush();
    expect(await viewNotices(s.dev.id, a.id)).toHaveLength(0);
    await deleteIssueView(view.id);
    expect(await listViewSubscriptions(s.dev.id)).toEqual([]);
  });

  it('vistas de la página Issues compartidas con el workspace, y dejar de seguir', async () => {
    const s = await setup();
    const view = await createListView(s.owner.id, s.team.id, 'workspace-issues', { name: 'Urgentes', viewType: 'list', filters: URGENT, sort: 'manual', shared: true }, s.team.id);
    session.user = s.as(s.dev);
    expect((await route.POST(post({ kind: 'list', viewId: view.id, subscribed: true }))).status).toBe(200);
    const a = await createIssue(s.project.id, s.owner.id, { title: 'Entra', priority: 'urgent' });
    await flush();
    expect(await viewNotices(s.dev.id, a.id)).toHaveLength(1);
    expect((await route.POST(post({ kind: 'list', viewId: view.id, subscribed: false }))).status).toBe(200);
    const b = await createIssue(s.project.id, s.owner.id, { title: 'Ya no', priority: 'urgent' });
    await flush();
    expect(await viewNotices(s.dev.id, b.id)).toHaveLength(0);
  });

  it('en un workspace nuevo (Track cuelga del owner, sin equipo de antes de 128) también avisa a quien es parte', async () => {
    const owner = await makeUser('vsnown');
    const dev = await makeUser('vsndev');
    const outsider = await makeUser('vsnout');
    const ficha = await ensureWorkspace(owner.id);
    await addMember(ficha.id, dev.id);
    const project = await createProject(owner.id, null, { name: `VSN ${crypto.randomUUID().slice(0, 6)}` });
    const view = await createListView(owner.id, '', 'workspace-issues', { name: 'Urgentes', viewType: 'list', filters: URGENT, sort: 'manual', shared: true }, ficha.id);
    // Dev trabaja en el workspace del owner: la sesión es la del owner, con dev como quien actúa.
    session.user = { ...owner, actingUser: dev, team: null, workspace: { id: ficha.id }, role: 'member' };
    expect((await route.POST(post({ kind: 'list', viewId: view.id, subscribed: true }))).status).toBe(200);
    const a = await createIssue(project.id, owner.id, { title: 'Entra', priority: 'urgent' });
    await flush();
    expect(await viewNotices(dev.id, a.id)).toHaveLength(1);
    expect(JSON.parse((await viewNotices(dev.id, a.id))[0].meta)).toMatchObject({ viewId: view.id });

    // Alguien de afuera con una suscripción armada a mano no recibe nada.
    await subscribeToView('list', view.id, outsider.id, { teamId: null, ownerId: owner.id, workspaceId: ficha.id });
    const b = await createIssue(project.id, owner.id, { title: 'Otro', priority: 'urgent' });
    await flush();
    expect(await viewNotices(dev.id, b.id)).toHaveLength(1);
    expect(await viewNotices(outsider.id, b.id)).toHaveLength(0);
  });
});
