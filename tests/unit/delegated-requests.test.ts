import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb, type UserRow } from '@/lib/db';
import { addMember, resolveWorkspace, setMemberCapabilities } from '@/lib/teams';
import { ensureWorkspace } from '@/lib/workspace';
import { blockedAppsFor } from '@/lib/workspace-apps';
import { askForApp, pendingRequests } from '@/lib/workspace-access-request';
import { loadDirectory } from '@/lib/workspace-directory';
import { inviteAppsOf, peopleAppsOf } from '@/lib/capabilities';
import { makeUser } from './helpers';

/**
 * Quien gestiona una app sin ser admin (`<app>.people`): recibe y responde los
 * pedidos de acceso de members a esa app, y ve, reenvía y revoca las
 * invitaciones delegadas que hizo. Nada de otras apps, de admins ni de
 * invitaciones ajenas.
 */
const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', async () => {
  const roles = await vi.importActual<typeof import('@/lib/roles')>('@/lib/roles');
  return {
    getCurrentUser: async () => session.user,
    realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
    isWorkspaceAdmin: (u: { role: string }) => roles.can(u, 'workspace.edit'),
  };
});

const accessRoute = await import('@/app/api/teams/access-request/route');
const invites = await import('@/app/api/teams/invites/route');
const inviteRoute = await import('@/lib/routes/teams/invites/[id]/route');

beforeEach(() => {
  session.user = null;
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
});

async function load(id: string): Promise<UserRow> {
  return (await getDb().prepare('SELECT * FROM users WHERE id = ?').get(id)) as UserRow;
}

async function actAs(owner: UserRow, person: UserRow) {
  const workspace = await ensureWorkspace(owner.id);
  if (person.id === owner.id) {
    session.user = { ...(await load(owner.id)), role: 'owner', apps: '*', caps: [], blockedApps: [], team: null, workspace };
    return;
  }
  await getDb().prepare('UPDATE users SET active_team_id = ? WHERE id = ?').run(workspace.id, person.id);
  const real = await load(person.id);
  const r = await resolveWorkspace(real);
  const blockedApps = await blockedAppsFor({ ownerId: r.owner.id, personId: person.id, role: r.role, email: real.email });
  session.user = { ...(await load(r.owner.id)), actingUser: real, role: r.role, apps: r.apps, caps: r.caps, blockedApps, team: null, workspace: r.workspace };
}

const json = (method: string, body?: unknown) => ({ method, headers: { 'content-type': 'application/json' }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
const deny = (body: unknown) => accessRoute.DELETE(new NextRequest('http://localhost/api/teams/access-request', json('DELETE', body)) as never);
const post = (body: unknown) => invites.POST(new NextRequest('http://localhost/api/teams/invites', json('POST', body)) as never);
const list = () => invites.GET(new NextRequest('http://localhost/api/teams/invites') as never);
const onInvite = (id: string, method: 'POST' | 'DELETE', body: unknown = {}) =>
  inviteRoute[method](new NextRequest(`http://localhost/api/teams/invites/${id}`, json(method, body)) as never, { params: Promise.resolve({ id }) });

async function cast() {
  const owner = await makeUser('own');
  const team = await ensureWorkspace(owner.id);
  const admin = await makeUser('adm');
  const lea = await makeUser('lea');
  const max = await makeUser('max');
  const ivy = await makeUser('ivy');
  await addMember(team.id, admin.id, 'admin');
  await addMember(team.id, lea.id, 'member', { apps: ['groups', 'crm'] });
  await addMember(team.id, max.id, 'member', { apps: [] });
  await addMember(team.id, ivy.id, 'member', { apps: ['crm'] });
  await setMemberCapabilities(team.id, lea.id, ['lines.people']);
  return { owner, team, admin, lea, max, ivy };
}

async function noticesFor(userId: string) {
  return (await getDb().prepare("SELECT href FROM notifications WHERE user_id = ? AND type = 'workspace_access'").all(userId)) as Array<{ href: string }>;
}

describe('pedidos de acceso', () => {
  it('le llegan a quien gestiona la app (con su lista en Miembros), no por otras apps ni pedidos de admins', async () => {
    const c = await cast();
    const team = await ensureWorkspace(c.owner.id);
    await askForApp(team, { id: c.max.id, name: 'Max', email: 'max@x.io', role: 'member' }, 'groups');
    const mine = await noticesFor(c.lea.id);
    expect(mine.length).toBe(1);
    expect(mine[0].href).toContain('#delegated-access-groups');
    await askForApp(team, { id: c.max.id, name: 'Max', email: 'max@x.io', role: 'member' }, 'crm');
    expect((await noticesFor(c.lea.id)).length).toBe(1);
    await askForApp(team, { id: c.admin.id, name: 'Adm', email: 'adm@x.io', role: 'admin' }, 'groups');
    expect((await noticesFor(c.lea.id)).length).toBe(1);
    // Sin Lines en uso, el permiso no vale: no le llega.
    await getDb().prepare('UPDATE team_members SET apps = ? WHERE team_id = ? AND user_id = ?').run('["crm"]', c.team.id, c.lea.id);
    await askForApp(team, { id: c.ivy.id, name: 'Ivy', email: 'ivy@x.io', role: 'member' }, 'groups');
    expect((await noticesFor(c.lea.id)).length).toBe(1);
  });

  it('la directorio de quien gestiona trae solo pedidos de members por su app', async () => {
    const c = await cast();
    const team = await ensureWorkspace(c.owner.id);
    await askForApp(team, { id: c.max.id, name: 'Max', email: 'max@x.io', role: 'member' }, 'groups');
    await askForApp(team, { id: c.max.id, name: 'Max', email: 'max@x.io', role: 'member' }, 'crm');
    await actAs(c.owner, c.lea);
    const dir = await loadDirectory(team, 'member', 'http://localhost', ['groups', 'crm'], c.lea.id, { peopleApps: peopleAppsOf(session.user as never), inviteApps: inviteAppsOf(session.user as never) });
    expect(dir.members.find((m) => m.userId === c.max.id)?.requestedApps).toEqual(['groups']);
    // Un member sin capacidades no ve pedidos.
    const plain = await loadDirectory(team, 'member', 'http://localhost', ['crm'], c.ivy.id);
    expect(plain.members.every((m) => m.requestedApps.length === 0)).toBe(true);
  });

  it('rechaza solo por su app, solo de members y nunca a sí misma; un member sin el permiso, 403', async () => {
    const c = await cast();
    const team = await ensureWorkspace(c.owner.id);
    await askForApp(team, { id: c.max.id, name: 'Max', email: 'max@x.io', role: 'member' }, 'groups');
    await askForApp(team, { id: c.max.id, name: 'Max', email: 'max@x.io', role: 'member' }, 'crm');
    await askForApp(team, { id: c.admin.id, name: 'Adm', email: 'adm@x.io', role: 'admin' }, 'groups');
    await actAs(c.owner, c.lea);
    expect((await deny({ personId: c.admin.id, workspaceId: c.team.id })).status).toBe(403);
    expect((await deny({ personId: c.lea.id, workspaceId: c.team.id })).status).toBe(403);
    expect((await deny({ personId: c.max.id, workspaceId: 'other' })).status).toBe(409);
    const res = await deny({ personId: c.max.id, workspaceId: c.team.id });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { denied: string[] }).denied).toEqual(['groups']);
    expect((await pendingRequests(c.team.id)).get(c.max.id)).toEqual(['crm']);
    const log = (await getDb().prepare("SELECT 1 AS x FROM workspace_audit WHERE team_id = ? AND action = 'request.deny'").all(c.team.id)) as unknown[];
    expect(log.length).toBe(1);
    // Ya no queda nada suyo por responder.
    expect((await deny({ personId: c.max.id, workspaceId: c.team.id })).status).toBe(404);
    await actAs(c.owner, c.ivy);
    expect((await deny({ personId: c.max.id, workspaceId: c.team.id })).status).toBe(403);
    session.user = null;
    expect((await deny({ personId: c.max.id, workspaceId: c.team.id })).status).toBe(401);
  });
});

describe('invitaciones delegadas propias', () => {
  async function delegatedInvite(c: Awaited<ReturnType<typeof cast>>, email: string) {
    await actAs(c.owner, c.lea);
    const body = (await (await post({ emails: email, apps: ['groups'] })).json()) as { results: Array<{ inviteId: string }> };
    return body.results[0].inviteId;
  }

  it('las ve, las reenvía y las revoca; las ajenas, ni verlas', async () => {
    const c = await cast();
    const mine = await delegatedInvite(c, 'p1@dr-test.io');
    await actAs(c.owner, c.admin);
    const adminBody = (await (await post({ emails: 'p2@dr-test.io', apps: ['crm'] })).json()) as { results: Array<{ inviteId: string }> };
    const theirs = adminBody.results[0].inviteId;
    await actAs(c.owner, c.lea);
    const rows = ((await (await list()).json()) as { rows: Array<{ id: string; canRevoke: boolean; canAllowAnyEmail: boolean }> }).rows;
    expect(rows.map((r) => r.id)).toEqual([mine]);
    expect(rows[0].canAllowAnyEmail).toBe(false);
    expect((await onInvite(theirs, 'DELETE')).status).toBe(403);
    expect((await onInvite(theirs, 'POST')).status).toBe(403);
    expect((await onInvite(mine, 'POST', { allowAnyEmail: true })).status).toBe(403);
    expect((await onInvite(mine, 'POST', { action: 'approve' })).status).toBe(403);
    expect((await onInvite(mine, 'POST')).status).toBe(200);
    const row = (await getDb().prepare('SELECT invited_by, delegated, status FROM team_invites WHERE id = ?').get(mine)) as { invited_by: string; delegated: number; status: string };
    expect(row).toMatchObject({ invited_by: c.lea.id, delegated: 1, status: 'pending' });
    expect((await onInvite(mine, 'DELETE')).status).toBe(200);
    expect(((await getDb().prepare('SELECT status FROM team_invites WHERE id = ?').get(mine)) as { status: string }).status).toBe('revoked');
    expect(((await getDb().prepare('SELECT status FROM team_invites WHERE id = ?').get(theirs)) as { status: string }).status).toBe('pending');
  });

  it('sin el permiso: no reenvía (sí puede revocar lo suyo); un member sin nada no ve invitaciones', async () => {
    const c = await cast();
    const mine = await delegatedInvite(c, 'p3@dr-test.io');
    await setMemberCapabilities(c.team.id, c.lea.id, []);
    await actAs(c.owner, c.lea);
    expect((await onInvite(mine, 'POST')).status).toBe(403);
    expect((await onInvite(mine, 'DELETE')).status).toBe(200);
    await actAs(c.owner, c.ivy);
    expect(((await (await list()).json()) as { rows: unknown[] }).rows).toEqual([]);
    expect((await onInvite(mine, 'DELETE')).status).toBe(403);
  });
});
