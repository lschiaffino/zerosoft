import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb, type UserRow } from '@/lib/db';
import { addMember, removeMember, resolveWorkspace, setMemberApps, setMemberCapabilities } from '@/lib/teams';
import { ensureWorkspace, getMembership } from '@/lib/workspace';
import { blockedAppsFor } from '@/lib/workspace-apps';
import { listPermissionSets } from '@/lib/permission-sets';
import { inviteAppsOf } from '@/lib/capabilities';
import { makeUser } from './helpers';

/**
 * Conjuntos de permisos (lib/permission-sets.ts, /api/teams/permission-sets):
 * quién los arma y asigna, el tope de un admin, a quién se pueden asignar, y
 * que sus capacidades lleguen a la sesión por la persona o por su equipo.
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

const route = await import('@/app/api/teams/permission-sets/route');
const invites = await import('@/app/api/teams/invites/route');
const memberRoute = await import('@/lib/routes/teams/members/[userId]/route');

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
  session.user =
    r.owner.id === person.id
      ? { ...real, role: r.role, apps: r.apps, caps: r.caps, blockedApps, team: null, workspace: r.workspace }
      : { ...(await load(r.owner.id)), actingUser: real, role: r.role, apps: r.apps, caps: r.caps, blockedApps, team: null, workspace: r.workspace };
}

const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', body?: unknown) => {
  const req = new NextRequest('http://localhost/api/teams/permission-sets', { method, headers: { 'content-type': 'application/json' }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }) as never;
  return method === 'GET' ? route.GET() : route[method](req);
};
const invite = (body: unknown) =>
  invites.POST(new NextRequest('http://localhost/api/teams/invites', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as never);
const patchMember = (id: string, body: unknown) =>
  memberRoute.PATCH(new NextRequest(`http://localhost/api/teams/members/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as never, {
    params: Promise.resolve({ userId: id }),
  });

async function cast() {
  const owner = await makeUser('own');
  const team = await ensureWorkspace(owner.id);
  const admin = await makeUser('adm');
  const lea = await makeUser('lea');
  const max = await makeUser('max');
  const guest = await makeUser('gst');
  await addMember(team.id, admin.id, 'admin');
  await addMember(team.id, lea.id, 'member', { apps: ['groups', 'crm'] });
  await addMember(team.id, max.id, 'member', { apps: ['crm'] });
  await addMember(team.id, guest.id, 'guest', { apps: [] });
  const grp = `grp-${crypto.randomUUID()}`;
  await getDb().prepare('INSERT INTO workspace_groups (id, workspace_id, name) VALUES (?, ?, ?)').run(grp, owner.id, 'Soporte');
  await getDb().prepare('INSERT INTO workspace_group_members (group_id, user_id) VALUES (?, ?)').run(grp, lea.id);
  return { owner, team, admin, lea, max, guest, grp };
}

async function makeSet(c: Awaited<ReturnType<typeof cast>>, caps: string[], assign?: { people: string[]; teams: string[] }) {
  await actAs(c.owner, c.owner);
  const res = await call('POST', { name: 'Soporte de Lines', caps });
  expect(res.status).toBe(201);
  const { set } = (await res.json()) as { set: { id: string } };
  if (assign) expect((await call('PATCH', { id: set.id, assign })).status).toBe(200);
  return set.id;
}

describe('quién toca los conjuntos', () => {
  it('anónimo 401; member y guest 403; admin y owner sí', async () => {
    const c = await cast();
    expect((await call('GET')).status).toBe(401);
    expect((await call('POST', { name: 'x', caps: [] })).status).toBe(401);
    await actAs(c.owner, c.lea);
    expect((await call('GET')).status).toBe(403);
    expect((await call('POST', { name: 'x', caps: ['lines.invite'] })).status).toBe(403);
    session.user = { ...session.user, actingUser: await load(c.guest.id), role: 'guest', apps: [] };
    expect((await call('POST', { name: 'x', caps: [] })).status).toBe(403);
    await actAs(c.owner, c.admin);
    expect((await call('POST', { name: 'Ventas', caps: ['crm.invite'] })).status).toBe(201);
    await actAs(c.owner, c.owner);
    expect((await call('POST', { name: 'Lines', caps: ['lines.people'] })).status).toBe(201);
    expect((await listPermissionSets(c.team.id)).map((s) => s.name).sort()).toEqual(['Lines', 'Ventas']);
    // Quedan en el registro.
    const log = (await getDb().prepare("SELECT action FROM workspace_audit WHERE team_id = ? AND action LIKE 'permset.%'").all(c.team.id)) as unknown[];
    expect(log.length).toBe(2);
  });

  it('otro workspace: ve y toca solo los suyos', async () => {
    const c = await cast();
    const id = await makeSet(c, ['lines.invite']);
    const stranger = await makeUser('stranger');
    await actAs(stranger, stranger);
    expect(((await (await call('GET')).json()) as { sets: unknown[] }).sets).toEqual([]);
    expect((await call('PATCH', { id, name: 'mío' })).status).toBe(404);
    expect((await call('DELETE', { id })).status).toBe(404);
    expect((await call('PATCH', { id, assign: { people: [stranger.id], teams: [] } })).status).toBe(404);
  });

  it('un admin sin Lines no arma, edita, asigna ni borra conjuntos con permisos de Lines', async () => {
    const c = await cast();
    const id = await makeSet(c, ['lines.people']);
    await setMemberApps(c.team.id, c.admin.id, ['crm']);
    await actAs(c.owner, c.admin);
    expect((await call('POST', { name: 'x', caps: ['lines.invite'] })).status).toBe(403);
    expect((await call('PATCH', { id, name: 'otro' })).status).toBe(403);
    expect((await call('PATCH', { id, assign: { people: [c.lea.id], teams: [] } })).status).toBe(403);
    expect((await call('PATCH', { id, caps: ['crm.invite'] })).status).toBe(403);
    expect((await call('DELETE', { id })).status).toBe(403);
    // Uno suyo, sí; y no le puede sumar Lines.
    const mine = ((await (await call('POST', { name: 'Ventas', caps: ['crm.invite'] })).json()) as { set: { id: string } }).set.id;
    expect((await call('PATCH', { id: mine, caps: ['crm.invite', 'lines.invite'] })).status).toBe(403);
    expect((await call('PATCH', { id: mine, caps: ['crm.people'] })).status).toBe(200);
  });

  it('se asigna a members; nunca a admins, owner, guests, otros, ni (todavía) a equipos', async () => {
    const c = await cast();
    const id = await makeSet(c, ['lines.invite']);
    for (const p of [c.admin.id, c.owner.id, c.guest.id, 'nobody']) {
      expect((await call('PATCH', { id, assign: { people: [p], teams: [] } })).status).toBe(400);
    }
    const synced = `grp-${crypto.randomUUID()}`;
    await getDb().prepare("INSERT INTO workspace_groups (id, workspace_id, name, source) VALUES (?, ?, ?, 'crm')").run(synced, c.owner.id, 'Ventas CRM');
    const otherOwner = await makeUser('oo');
    const foreign = `grp-${crypto.randomUUID()}`;
    await getDb().prepare('INSERT INTO workspace_groups (id, workspace_id, name) VALUES (?, ?, ?)').run(foreign, otherOwner.id, 'Ajeno');
    expect((await call('PATCH', { id, assign: { people: [], teams: [synced] } })).status).toBe(400);
    expect((await call('PATCH', { id, assign: { people: [], teams: [foreign] } })).status).toBe(400);
    expect((await call('PATCH', { id, assign: { people: [], teams: [c.grp] } })).status).toBe(400);
    expect((await call('PATCH', { id, assign: { people: [c.lea.id], teams: [] } })).status).toBe(200);
    expect((await call('POST', { name: 'x', caps: ['nope'] })).status).toBe(400);
  });
});

describe('lo que da un conjunto', () => {
  it('por la persona: la member invita a Lines; al sacarle el conjunto, deja de poder', async () => {
    const c = await cast();
    const id = await makeSet(c, ['lines.invite'], { people: [c.lea.id], teams: [] });
    expect((await getMembership(c.team, c.lea.id))?.caps).toContain('lines.invite');
    await actAs(c.owner, c.lea);
    expect(inviteAppsOf(session.user as never)).toEqual(['groups']);
    expect((await invite({ emails: 's1@ps-test.io', apps: ['groups'] })).status).toBe(201);
    await actAs(c.owner, c.owner);
    expect((await call('PATCH', { id, assign: { people: [], teams: [] } })).status).toBe(200);
    await actAs(c.owner, c.lea);
    expect((await invite({ emails: 's2@ps-test.io', apps: ['groups'] })).status).toBe(403);
  });

  it('una fila de equipo guardada (dato a mano) no da nada: un admin con menos apps no da permisos por un equipo', async () => {
    const c = await cast();
    const id = await makeSet(c, ['lines.invite']);
    await getDb().prepare("INSERT INTO workspace_permission_set_members (set_id, team_id, subject_type, subject_id) VALUES (?, ?, 'team', ?)").run(id, c.team.id, c.grp);
    expect((await getMembership(c.team, c.lea.id))?.caps).toEqual([]);
  });

  it('solo mientras usa la app; borrar el conjunto corta; sacar a la persona borra su asignación', async () => {
    const c = await cast();
    const id = await makeSet(c, ['lines.invite', 'crm.invite'], { people: [c.lea.id, c.max.id], teams: [] });
    await actAs(c.owner, c.max);
    // Max no tiene Lines: solo CRM.
    expect(inviteAppsOf(session.user as never)).toEqual(['crm']);
    await removeMember(c.team.id, c.max.id);
    expect((await listPermissionSets(c.team.id))[0].people).toEqual([c.lea.id]);
    await actAs(c.owner, c.owner);
    expect((await call('DELETE', { id })).status).toBe(200);
    expect((await getMembership(c.team, c.lea.id))?.caps).toEqual([]);
  });

  it('un admin no suma nada por un conjunto; directo y por conjunto se suman', async () => {
    const c = await cast();
    await setMemberCapabilities(c.team.id, c.lea.id, ['crm.invite']);
    await makeSet(c, ['lines.invite'], { people: [c.lea.id], teams: [] });
    expect((await getMembership(c.team, c.lea.id))?.caps).toEqual(['crm.invite', 'lines.invite']);
    expect((await getMembership(c.team, c.admin.id))?.setCaps).toBeUndefined();
  });

  it('dar la app por gestión delegada no prende permisos de un conjunto: eso lo hace un admin', async () => {
    const c = await cast();
    await setMemberCapabilities(c.team.id, c.lea.id, ['lines.people']);
    await makeSet(c, ['lines.numbers.manage'], { people: [c.max.id], teams: [] });
    await actAs(c.owner, c.lea);
    expect((await patchMember(c.max.id, { toggleApp: { app: 'groups', on: true } })).status).toBe(403);
    expect((await getMembership(c.team, c.max.id))?.apps).toEqual(['crm']);
  });
});

describe('revisión adversarial de conjuntos', () => {
  it('asignar o borrar con capacidades viejas no escribe: si el conjunto cambió en el medio, no se suma nadie', async () => {
    const c = await cast();
    const id = await makeSet(c, ['crm.invite']);
    const { setPermissionSetMembers, deletePermissionSet, updatePermissionSet } = await import('@/lib/permission-sets');
    // Otro lo cambió a Lines: lo que se miró (CRM) ya no vale.
    await getDb().prepare("UPDATE workspace_permission_sets SET caps = '[\"lines.people\"]' WHERE id = ?").run(id);
    expect(await setPermissionSetMembers(c.team.id, id, [c.lea.id], ['crm.invite'])).toBe(false);
    expect((await listPermissionSets(c.team.id))[0].people).toEqual([]);
    expect(await updatePermissionSet(c.team.id, id, { name: 'x' }, ['crm.invite'])).toBe(false);
    expect(await deletePermissionSet(c.team.id, id, ['crm.invite'])).toBe(false);
    // Tampoco suma a quien ya no es member.
    expect(await setPermissionSetMembers(c.team.id, id, [c.admin.id], ['lines.people'])).toBe(false);
  });

  it('pasar a admin o a guest le saca sus conjuntos; al volver a member no vuelven', async () => {
    const c = await cast();
    await makeSet(c, ['crm.invite'], { people: [c.max.id], teams: [] });
    const { setMemberRole } = await import('@/lib/teams');
    await setMemberRole(c.team.id, c.max.id, 'admin');
    await setMemberRole(c.team.id, c.max.id, 'member');
    expect((await getMembership(c.team, c.max.id))?.caps).toEqual([]);
    expect((await listPermissionSets(c.team.id))[0].people).toEqual([]);
  });
});
