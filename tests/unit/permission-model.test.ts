import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb, type UserRow } from '@/lib/db';
import { acceptInvite, addMember, removeMember, resolveWorkspace, setMemberApps, setMemberCapabilities, setMemberRole } from '@/lib/teams';
import { ensureWorkspace, getMembership } from '@/lib/workspace';
import { blockedAppsFor, saveWorkspaceAppRule } from '@/lib/workspace-apps';
import { memberActor } from '@/lib/member-permissions';
import { CAPABILITIES, CAPABILITY_APPS, capabilityFor, hasCapability, inviteAppsOf, peopleAppsOf } from '@/lib/capabilities';
import { can } from '@/lib/roles';
import { makeUser } from './helpers';

/**
 * Modelo de permisos por app (docs/permissions-model.md): `<app>.invite` y
 * `<app>.people` para cada app, con la sesión de cada mirada (anónimo, otro
 * workspace, member, member con permiso delegado, gestor de una app, admin,
 * owner, guest), intentos de escalar, quien ya no está y dos pasos.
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

const invites = await import('@/app/api/teams/invites/route');
const memberRoute = await import('@/lib/routes/teams/members/[userId]/route');

beforeEach(() => {
  session.user = null;
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
});

async function load(id: string): Promise<UserRow> {
  return (await getDb().prepare('SELECT * FROM users WHERE id = ?').get(id)) as UserRow;
}

/** La sesión como la arma lib/session.ts: rol, apps, capacidades y apps cortadas, leídos ahora. */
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

const post = (body: unknown) =>
  invites.POST(new NextRequest('http://localhost/api/teams/invites', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as never);

const patch = (id: string, body: unknown) =>
  memberRoute.PATCH(new NextRequest(`http://localhost/api/teams/members/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as never, {
    params: Promise.resolve({ userId: id }),
  });

async function inviteRow(teamId: string, email: string) {
  return (await getDb().prepare('SELECT * FROM team_invites WHERE team_id = ? AND email = ? ORDER BY created_at DESC LIMIT 1').get(teamId, email)) as
    | { id: string; role: string; apps: string; status: string; invited_by: string; delegated: number; group_ids: string }
    | undefined;
}

async function cast() {
  const owner = await makeUser('own');
  const team = await ensureWorkspace(owner.id);
  const admin = await makeUser('adm');
  const lea = await makeUser('lea'); // member con permiso delegado
  const max = await makeUser('max'); // member sin nada extra
  const ivy = await makeUser('ivy'); // otra member
  const guest = await makeUser('gst');
  await addMember(team.id, admin.id, 'admin');
  await addMember(team.id, lea.id, 'member', { apps: ['groups', 'crm'] });
  await addMember(team.id, max.id, 'member', { apps: ['crm'] });
  await addMember(team.id, ivy.id, 'member', { apps: '*' });
  await addMember(team.id, guest.id, 'guest', { apps: [] });
  return { owner, team, admin, lea, max, ivy, guest };
}

describe('registro: dos familias por app', () => {
  it('cada app del workspace tiene invite y people; Lines va como `lines`; Inbox no tiene', () => {
    expect(CAPABILITY_APPS).not.toContain('inbox');
    for (const app of CAPABILITY_APPS) {
      expect(capabilityFor(app, 'invite')).toBeTruthy();
      expect(capabilityFor(app, 'people')).toBeTruthy();
    }
    expect(capabilityFor('groups', 'invite')).toBe('lines.invite');
    expect(capabilityFor('inbox', 'invite')).toBeNull();
    const keys = CAPABILITIES.map((c) => c.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain('lines.numbers.manage');
  });

  it('people incluye invite; las apps cortadas por el workspace no valen; guest nunca', () => {
    expect(hasCapability({ role: 'member', caps: ['crm.people'] }, 'crm.invite')).toBe(true);
    expect(hasCapability({ role: 'member', caps: ['crm.invite'] }, 'crm.people')).toBe(false);
    expect(hasCapability({ role: 'member', caps: ['crm.people'], blockedApps: ['crm'] }, 'crm.invite')).toBe(false);
    expect(can({ role: 'member', caps: ['lines.invite'], blockedApps: ['groups'] }, 'lines.invite')).toBe(false);
    expect(hasCapability({ role: 'guest', caps: ['crm.people'] }, 'crm.invite')).toBe(false);
    expect(inviteAppsOf({ role: 'member', caps: ['crm.people', 'lines.invite'], apps: '*' })).toEqual(['crm', 'groups']);
    expect(peopleAppsOf({ role: 'member', caps: ['crm.people', 'lines.invite'], apps: '*' })).toEqual(['crm']);
    expect(peopleAppsOf({ role: 'admin', caps: [] })).toEqual([]);
    // Ninguna capacidad suma acciones de admin.
    for (const c of CAPABILITIES) {
      const actor = { role: 'member', caps: [c.key], apps: '*' };
      for (const a of ['members.invite', 'members.manage', 'members.remove', 'members.inspect', 'teams.manage', 'workspace.edit', 'workspace.own', 'api_keys.all'] as const) {
        expect(can(actor, a)).toBe(false);
      }
    }
  });
});

describe('POST /api/teams/invites por mirada', () => {
  it('anónimo 401; guest y member sin permiso 403; delegado, admin y owner 201', async () => {
    const c = await cast();
    expect((await post({ emails: 'a1@pm-test.io', apps: ['groups'] })).status).toBe(401);
    await actAs(c.owner, c.max);
    expect((await post({ emails: 'a1@pm-test.io', apps: ['crm'] })).status).toBe(403);
    session.user = { ...session.user, actingUser: await load(c.guest.id), role: 'guest', apps: [], caps: ['lines.invite'] };
    expect((await post({ emails: 'a1@pm-test.io', apps: ['groups'] })).status).toBe(403);
    await setMemberCapabilities(c.team.id, c.lea.id, ['lines.invite']);
    await actAs(c.owner, c.lea);
    expect((await post({ emails: 'a2@pm-test.io', apps: ['groups'] })).status).toBe(201);
    await actAs(c.owner, c.admin);
    expect((await post({ emails: 'a3@pm-test.io', apps: ['crm'] })).status).toBe(201);
    await actAs(c.owner, c.owner);
    expect((await post({ emails: 'a4@pm-test.io', role: 'admin' })).status).toBe(201);
    expect((await inviteRow(c.team.id, 'a2@pm-test.io'))?.delegated).toBe(1);
    expect((await inviteRow(c.team.id, 'a3@pm-test.io'))?.delegated).toBe(0);
    expect(await inviteRow(c.team.id, 'a1@pm-test.io')).toBeUndefined();
  });

  it('otro workspace: el owner de otro workspace invita al suyo, nunca a este', async () => {
    const c = await cast();
    const stranger = await makeUser('stranger');
    await actAs(stranger, stranger);
    expect((await post({ emails: 'b1@pm-test.io', apps: ['groups'] })).status).toBe(201);
    expect(await inviteRow(c.team.id, 'b1@pm-test.io')).toBeUndefined();
  });

  it('gestor de una app (crm.people) invita a CRM y a nada más', async () => {
    const c = await cast();
    await setMemberCapabilities(c.team.id, c.lea.id, ['crm.people']);
    await actAs(c.owner, c.lea);
    expect((await post({ emails: 'c1@pm-test.io', apps: ['crm'] })).status).toBe(201);
    expect((await post({ emails: 'c2@pm-test.io', apps: ['groups'] })).status).toBe(403);
    expect((await post({ emails: 'c2@pm-test.io', apps: ['crm', 'groups'] })).status).toBe(403);
    expect(JSON.parse((await inviteRow(c.team.id, 'c1@pm-test.io'))!.apps)).toEqual(['crm']);
  });

  it('varias apps delegadas: puede invitar a las dos juntas, nunca a una que no usa', async () => {
    const c = await cast();
    await setMemberCapabilities(c.team.id, c.lea.id, ['lines.invite', 'crm.invite', 'track.invite']);
    await actAs(c.owner, c.lea);
    // Lea no usa Track: ese permiso no vale.
    expect(inviteAppsOf(session.user as never)).toEqual(['crm', 'groups']);
    expect((await post({ emails: 'd1@pm-test.io', apps: ['groups', 'crm'] })).status).toBe(201);
    expect((await post({ emails: 'd2@pm-test.io', apps: ['track'] })).status).toBe(403);
  });

  it('Apps del workspace manda: si Lines pasa a solo admins, el permiso deja de valer', async () => {
    const c = await cast();
    await setMemberCapabilities(c.team.id, c.lea.id, ['lines.invite']);
    await saveWorkspaceAppRule(c.owner.id, 'groups', { mode: 'admins', people: [], teams: [], denied: [] }, c.owner.id);
    await actAs(c.owner, c.lea);
    expect((await post({ emails: 'e1@pm-test.io', apps: ['groups'] })).status).toBe(403);
    await saveWorkspaceAppRule(c.owner.id, 'groups', { mode: 'all', people: [], teams: [], denied: [] }, c.owner.id);
    await actAs(c.owner, c.lea);
    expect((await post({ emails: 'e1@pm-test.io', apps: ['groups'] })).status).toBe(201);
  });

  it('no pisa la invitación pendiente de un admin ni ve su link', async () => {
    const c = await cast();
    await actAs(c.owner, c.owner);
    expect((await post({ emails: 'f1@pm-test.io', role: 'admin' })).status).toBe(201);
    const before = await inviteRow(c.team.id, 'f1@pm-test.io');
    await setMemberCapabilities(c.team.id, c.lea.id, ['lines.invite']);
    await actAs(c.owner, c.lea);
    const res = await post({ emails: 'f1@pm-test.io', apps: ['groups'] });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { results: Array<{ status: string; url?: string; inviteId?: string }> };
    expect(body.results[0]).toEqual({ email: 'f1@pm-test.io', status: 'pending' });
    expect(await inviteRow(c.team.id, 'f1@pm-test.io')).toEqual(before);
  });

  it('no sube a un guest que ya está (ni dice que es guest), ni por email ni con un link', async () => {
    const c = await cast();
    await setMemberCapabilities(c.team.id, c.lea.id, ['lines.invite']);
    await actAs(c.owner, c.lea);
    const res = await post({ emails: (await load(c.guest.id)).email, apps: ['groups'] });
    expect(((await res.json()) as { results: Array<{ status: string }> }).results[0].status).toBe('pending');
    const link = (await (await post({ link: true, apps: ['groups'] })).json()) as { results: Array<{ inviteId: string }> };
    const inv = (await getDb().prepare('SELECT * FROM team_invites WHERE id = ?').get(link.results[0].inviteId)) as never;
    expect(await acceptInvite(inv, c.guest.id)).toBeNull();
    expect((await getMembership(c.team, c.guest.id))?.role).toBe('guest');
  });
});

describe('la invitación delegada se revalida al aceptarla', () => {
  async function delegatedInvite(c: Awaited<ReturnType<typeof cast>>, email: string) {
    await setMemberCapabilities(c.team.id, c.lea.id, ['lines.invite']);
    await actAs(c.owner, c.lea);
    const body = (await (await post({ emails: email, apps: ['groups'] })).json()) as { results: Array<{ inviteId: string }> };
    return (await getDb().prepare('SELECT * FROM team_invites WHERE id = ?').get(body.results[0].inviteId)) as never;
  }

  it('vale mientras quien invitó pueda: entra como member con solo Lines', async () => {
    const c = await cast();
    const inv = await delegatedInvite(c, 'g1@pm-test.io');
    const newbie = await makeUser('newbie');
    expect(await acceptInvite(inv, newbie.id)).not.toBeNull();
    expect(await getMembership(c.team, newbie.id)).toMatchObject({ role: 'member', apps: ['groups'], caps: [] });
  });

  it('no vale si le quitaron el permiso, la app, o si ya no está', async () => {
    const c = await cast();
    const a = await delegatedInvite(c, 'g2@pm-test.io');
    const b = await delegatedInvite(c, 'g3@pm-test.io');
    const d = await delegatedInvite(c, 'g4@pm-test.io');
    const [n1, n2, n3] = [await makeUser('n1'), await makeUser('n2'), await makeUser('n3')];
    await setMemberCapabilities(c.team.id, c.lea.id, []);
    expect(await acceptInvite(a, n1.id)).toBeNull();
    await setMemberCapabilities(c.team.id, c.lea.id, ['lines.invite']);
    await setMemberApps(c.team.id, c.lea.id, ['crm']);
    expect(await acceptInvite(b, n2.id)).toBeNull();
    await setMemberApps(c.team.id, c.lea.id, ['groups']);
    await setMemberCapabilities(c.team.id, c.lea.id, ['lines.invite']);
    await removeMember(c.team.id, c.lea.id);
    expect(await acceptInvite(d, n3.id)).toBeNull();
    for (const n of [n1, n2, n3]) expect(await getMembership(c.team, n.id)).toBeNull();
  });

  it('si quien invitó pasó a admin con esa app, sigue valiendo; sin la app, no', async () => {
    const c = await cast();
    const inv = await delegatedInvite(c, 'g5@pm-test.io');
    const inv2 = await delegatedInvite(c, 'g5b@pm-test.io');
    await setMemberRole(c.team.id, c.lea.id, 'admin');
    expect(await acceptInvite(inv, (await makeUser('n5')).id)).not.toBeNull();
    await setMemberApps(c.team.id, c.lea.id, ['crm']);
    expect(await acceptInvite(inv2, (await makeUser('n5b')).id)).toBeNull();
  });

  it('dos pasos: si el workspace los exige y quien invitó no los tiene, no vale', async () => {
    const c = await cast();
    const inv = await delegatedInvite(c, 'g6@pm-test.io');
    await getDb().prepare('UPDATE teams SET require_mfa = 1 WHERE id = ?').run(c.team.id);
    const team = await ensureWorkspace(c.owner.id);
    expect(await memberActor(team, c.lea.id)).toBeNull();
    const n = await makeUser('n6');
    expect(await acceptInvite(inv, n.id)).toBeNull();
    await getDb().prepare("UPDATE users SET mfa_enabled_at = datetime('now') WHERE id = ?").run(c.lea.id);
    expect(await acceptInvite(inv, n.id)).not.toBeNull();
  });

  it('las invitaciones de un admin que se fue tampoco valen (tests/unit/admin-invite-recheck.test.ts)', async () => {
    const c = await cast();
    await actAs(c.owner, c.admin);
    const body = (await (await post({ emails: 'g7@pm-test.io', apps: ['crm'] })).json()) as { results: Array<{ inviteId: string }> };
    const inv = (await getDb().prepare('SELECT * FROM team_invites WHERE id = ?').get(body.results[0].inviteId)) as never;
    await removeMember(c.team.id, c.admin.id);
    expect(await acceptInvite(inv, (await makeUser('n7')).id)).toBeNull();
  });
});

describe('PATCH toggleApp: gestionar quién usa una app', () => {
  it('con lines.people da y quita Lines a un member, sin tocar sus otras apps', async () => {
    const c = await cast();
    await setMemberCapabilities(c.team.id, c.lea.id, ['lines.people']);
    await actAs(c.owner, c.lea);
    expect((await patch(c.max.id, { toggleApp: { app: 'groups', on: true }, workspaceId: c.team.id })).status).toBe(200);
    expect((await getMembership(c.team, c.max.id))?.apps).toEqual(['crm', 'groups']);
    expect((await patch(c.max.id, { toggleApp: { app: 'groups', on: false } })).status).toBe(200);
    expect((await getMembership(c.team, c.max.id))?.apps).toEqual(['crm']);
    // Desde "todas": quitar Lines deja las demás.
    expect((await patch(c.ivy.id, { toggleApp: { app: 'groups', on: false } })).status).toBe(200);
    const ivyApps = (await getMembership(c.team, c.ivy.id))?.apps as string[];
    expect(ivyApps).not.toContain('groups');
    expect(ivyApps).toContain('crm');
  });

  it('no escala: otra app, otros campos, admin, owner, guest, a sí misma, ni sin la capacidad', async () => {
    const c = await cast();
    await setMemberCapabilities(c.team.id, c.lea.id, ['lines.people']);
    await actAs(c.owner, c.lea);
    expect((await patch(c.max.id, { toggleApp: { app: 'track', on: true } })).status).toBe(403);
    expect((await patch(c.max.id, { toggleApp: { app: 'inbox', on: true } })).status).toBe(403);
    expect((await patch(c.max.id, { toggleApp: { app: 'groups', on: true }, role: 'admin' })).status).toBe(403);
    expect((await patch(c.max.id, { toggleApp: { app: 'groups', on: true }, capabilities: ['lines.people'] })).status).toBe(403);
    expect((await patch(c.max.id, { apps: '*' })).status).toBe(403);
    expect((await patch(c.max.id, { capabilities: ['lines.people'] })).status).toBe(403);
    expect((await patch(c.admin.id, { toggleApp: { app: 'groups', on: false } })).status).toBe(404);
    expect((await patch(c.owner.id, { toggleApp: { app: 'groups', on: false } })).status).toBe(404);
    expect((await patch(c.guest.id, { toggleApp: { app: 'groups', on: true } })).status).toBe(404);
    expect((await patch(c.lea.id, { toggleApp: { app: 'groups', on: false } })).status).toBe(403);
    expect((await patch('nobody', { toggleApp: { app: 'groups', on: true } })).status).toBe(404);
    expect((await patch(c.max.id, { toggleApp: { app: 'groups', on: true }, workspaceId: 'other' })).status).toBe(409);
    // Solo "invitar" no alcanza para gestionar.
    await setMemberCapabilities(c.team.id, c.lea.id, ['lines.invite']);
    await actAs(c.owner, c.lea);
    expect((await patch(c.max.id, { toggleApp: { app: 'groups', on: true } })).status).toBe(403);
    // Un member sin nada.
    await actAs(c.owner, c.max);
    expect((await patch(c.ivy.id, { toggleApp: { app: 'crm', on: false } })).status).toBe(403);
    expect((await getMembership(c.team, c.max.id))?.apps).toEqual(['crm']);
    expect((await getMembership(c.team, c.admin.id))?.apps).toBe('*');
  });

  it('anónimo 401 y guest 403', async () => {
    const c = await cast();
    expect((await patch(c.max.id, { toggleApp: { app: 'groups', on: true } })).status).toBe(401);
    await actAs(c.owner, c.max);
    session.user = { ...session.user, actingUser: await load(c.guest.id), role: 'guest', apps: [], caps: ['lines.people'] };
    expect((await patch(c.max.id, { toggleApp: { app: 'groups', on: true } })).status).toBe(403);
  });

  it('si Apps del workspace le corta Lines, no gestiona Lines', async () => {
    const c = await cast();
    await setMemberCapabilities(c.team.id, c.lea.id, ['lines.people']);
    await saveWorkspaceAppRule(c.owner.id, 'groups', { mode: 'some', people: [c.max.id], teams: [], denied: [] }, c.owner.id);
    await actAs(c.owner, c.lea);
    expect((await patch(c.max.id, { toggleApp: { app: 'groups', on: true } })).status).toBe(403);
  });

  it('admin: también puede usar toggleApp, con el tope de siempre', async () => {
    const c = await cast();
    await setMemberApps(c.team.id, c.admin.id, ['crm']);
    await actAs(c.owner, c.admin);
    expect((await patch(c.max.id, { toggleApp: { app: 'groups', on: true } })).status).toBe(403);
    expect((await patch(c.max.id, { toggleApp: { app: 'crm', on: false } })).status).toBe(200);
    expect((await getMembership(c.team, c.max.id))?.apps).toEqual([]);
    await actAs(c.owner, c.owner);
    expect((await patch(c.max.id, { toggleApp: { app: 'groups', on: true } })).status).toBe(200);
    expect((await patch(c.admin.id, { toggleApp: { app: 'groups', on: true } })).status).toBe(200);
    expect((await patch(c.guest.id, { toggleApp: { app: 'groups', on: true } })).status).toBe(403);
  });

  it('quien ya no está no gestiona nada: su sesión cae a su workspace propio', async () => {
    const c = await cast();
    await setMemberCapabilities(c.team.id, c.lea.id, ['lines.people']);
    await removeMember(c.team.id, c.lea.id);
    const r = await resolveWorkspace(await load(c.lea.id));
    expect(r.workspace.id).not.toBe(c.team.id);
    expect(r.role).toBe('owner');
    await actAs(c.owner, c.lea);
    expect((session.user as { workspace: { id: string } }).workspace.id).not.toBe(c.team.id);
    expect((await patch(c.max.id, { toggleApp: { app: 'groups', on: true } })).status).toBe(404);
    expect((await getMembership(c.team, c.max.id))?.apps).toEqual(['crm']);
  });
});

describe('revisión adversarial: lo que no se puede colar', () => {
  it('un admin sin Lines no da permisos de Lines (sí puede quitarlos)', async () => {
    const c = await cast();
    await setMemberApps(c.team.id, c.admin.id, ['crm']);
    await actAs(c.owner, c.admin);
    expect((await patch(c.lea.id, { capabilities: ['lines.people'] })).status).toBe(403);
    expect((await patch(c.lea.id, { capabilities: ['crm.invite'] })).status).toBe(200);
    await setMemberCapabilities(c.team.id, c.lea.id, ['crm.invite', 'lines.invite']);
    await actAs(c.owner, c.admin);
    expect((await patch(c.lea.id, { capabilities: ['crm.invite'] })).status).toBe(200);
    expect((await getMembership(c.team, c.lea.id))?.caps).toEqual(['crm.invite']);
  });

  it('quitar la app borra sus permisos; volver a darla (también un delegado) no los devuelve', async () => {
    const c = await cast();
    await setMemberCapabilities(c.team.id, c.ivy.id, ['lines.people']);
    await setMemberCapabilities(c.team.id, c.max.id, ['lines.numbers.manage', 'crm.invite']);
    await setMemberApps(c.team.id, c.max.id, ['crm', 'groups']);
    await setMemberApps(c.team.id, c.max.id, ['crm']);
    expect((await getMembership(c.team, c.max.id))?.caps).toEqual(['crm.invite']);
    // Permiso viejo guardado sin la app (dato de antes): el delegado da Lines y el permiso no vuelve.
    await getDb().prepare('UPDATE team_members SET capabilities = ? WHERE team_id = ? AND user_id = ?').run('["lines.numbers.manage","crm.invite"]', c.team.id, c.max.id);
    await actAs(c.owner, c.ivy);
    expect((await patch(c.max.id, { toggleApp: { app: 'groups', on: true } })).status).toBe(200);
    expect((await getMembership(c.team, c.max.id))?.caps).toEqual(['crm.invite']);
  });

  it('compare-and-set: si las apps cambiaron en el medio, no se pisan', async () => {
    const c = await cast();
    expect(await setMemberApps(c.team.id, c.max.id, ['crm', 'groups'], { expect: ['groups'] })).toBe(false);
    expect((await getMembership(c.team, c.max.id))?.apps).toEqual(['crm']);
    expect(await setMemberApps(c.team.id, c.max.id, ['crm', 'groups'], { expect: ['crm'], onlyRole: 'member' })).toBe(true);
    expect(await setMemberApps(c.team.id, c.admin.id, ['crm'], { expect: '*', onlyRole: 'member' })).toBe(false);
  });
});

describe('revisión adversarial, segunda vuelta', () => {
  it('una invitación delegada no vuelve a sumar a quien un admin desactivó', async () => {
    const c = await cast();
    const { deactivateMember } = await import('@/lib/workspace-admin');
    await deactivateMember(c.team, c.max.id, c.owner.id);
    await setMemberCapabilities(c.team.id, c.lea.id, ['lines.invite']);
    await actAs(c.owner, c.lea);
    const res = await post({ emails: (await load(c.max.id)).email, apps: ['groups'] });
    expect(((await res.json()) as { results: Array<{ status: string }> }).results[0].status).toBe('pending');
    const link = (await (await post({ link: true, apps: ['groups'] })).json()) as { results: Array<{ inviteId: string }> };
    const inv = (await getDb().prepare('SELECT * FROM team_invites WHERE id = ?').get(link.results[0].inviteId)) as never;
    expect(await acceptInvite(inv, c.max.id)).toBeNull();
    expect(await getMembership(c.team, c.max.id)).toBeNull();
  });

  it('inviteMany recorta las apps a las de quien invita (asistente, importar del CRM)', async () => {
    const c = await cast();
    await setMemberApps(c.team.id, c.admin.id, ['crm']);
    const { inviteMany } = await import('@/lib/workspace-invites');
    const team = await ensureWorkspace(c.owner.id);
    await inviteMany({ team, inviter: { id: c.admin.id, name: 'a', email: 'a@x.io' }, emails: 'k1@pm-test.io', role: 'member', base: 'http://localhost' });
    expect(JSON.parse((await inviteRow(c.team.id, 'k1@pm-test.io'))!.apps)).toEqual(['crm']);
    await inviteMany({ team, inviter: { id: c.owner.id, name: 'o', email: 'o@x.io' }, emails: 'k2@pm-test.io', role: 'member', base: 'http://localhost' });
    expect((await inviteRow(c.team.id, 'k2@pm-test.io'))!.apps).toBe('*');
  });

  it('una capacidad de una app que no tiene no se guarda; pasar a admin borra las guardadas', async () => {
    const c = await cast();
    await actAs(c.owner, c.owner);
    expect((await patch(c.max.id, { capabilities: ['lines.people', 'crm.invite'] })).status).toBe(200);
    expect((await getMembership(c.team, c.max.id))?.caps).toEqual(['crm.invite']);
    await setMemberRole(c.team.id, c.max.id, 'admin');
    await setMemberRole(c.team.id, c.max.id, 'member');
    expect((await getMembership(c.team, c.max.id))?.caps).toEqual([]);
  });
});
