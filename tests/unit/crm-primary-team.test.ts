/**
 * CRM: equipo principal y equipos extra (como "Main team" y "Additional
 * teams" de HubSpot). Quien está en varios equipos de venta tiene uno
 * principal; los extra le siguen dando acceso a sus registros, pero los
 * reportes por equipo (dashboards y forecast) la cuentan solo en el
 * principal. Por defecto, el principal es el equipo más viejo de los suyos.
 * Solo owners y admins lo eligen, y solo para miembros del equipo.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getForecast } from '@/lib/crm-forecast';
import { reportContext } from '@/lib/crm-dashboards';
import {
  createSalesTeam,
  listSalesTeams,
  ownerScopeFor,
  primaryTeamMap,
  resolvePrimaryTeams,
  setMemberVisibility,
  setPrimaryTeam,
  updateSalesTeam,
} from '@/lib/crm-visibility';
import { sessionFieldViewer } from '@/lib/crm-field-perms';
import { salesTeamUpdateSchema } from '@/lib/crm-schema';
import { getDb } from '@/lib/db';
import { removeMember } from '@/lib/teams';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));

const teamRoute = await import('@/lib/routes/crm/sales-teams/[id]/route');

beforeEach(() => {
  session.user = null;
});

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const patch = (body: unknown) =>
  new NextRequest('http://x/api/crm/sales-teams/t', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as never;
const sorted = (xs: string[]) => [...xs].sort();

/** Dos equipos: friend está en Norte (más viejo) y en Sur; member solo en Sur. */
async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const north = await createSalesTeam(w.owner.id, { name: 'Norte', members: [w.friend.id] });
  // created_at con segundos: el más viejo tiene que ser Norte aunque se creen en el mismo segundo.
  await getDb().prepare("UPDATE crm_sales_teams SET created_at = '2020-01-01 00:00:00' WHERE id = ?").run(north.id);
  const south = await createSalesTeam(w.owner.id, { name: 'Sur', members: [w.friend.id, w.member.id] });
  return { w, north, south };
}

describe('equipo principal: reglas puras', () => {
  it('el elegido si sigue en ese equipo; si no, el primero de los suyos', () => {
    const memberships = [
      { person_id: 'a', team_id: 'old' },
      { person_id: 'a', team_id: 'new' },
      { person_id: 'b', team_id: 'new' },
    ];
    expect(resolvePrimaryTeams(memberships, new Map())).toEqual(new Map([['a', 'old'], ['b', 'new']]));
    expect(resolvePrimaryTeams(memberships, new Map([['a', 'new']])).get('a')).toBe('new');
    // Elegido un equipo del que ya no es miembro: vuelve al primero.
    expect(resolvePrimaryTeams(memberships, new Map([['b', 'old']])).get('b')).toBe('new');
    // Quien no está en ningún equipo no tiene principal.
    expect(resolvePrimaryTeams(memberships, new Map([['c', 'old']])).has('c')).toBe(false);
  });

  it('la API acepta primaryFor con ids', () => {
    expect(salesTeamUpdateSchema.safeParse({ primaryFor: ['x'] }).success).toBe(true);
    expect(salesTeamUpdateSchema.safeParse({ primaryFor: 'x' }).success).toBe(false);
  });
});

describe('equipo principal: datos', () => {
  it('por defecto el más viejo; elegir otro lo mueve y solo vale para miembros', async () => {
    const { w, north, south } = await setup('prim-def');
    let teams = await listSalesTeams(w.owner.id);
    const byId = (id: string) => teams.find((t) => t.id === id)!;
    expect(byId(north.id).primaryMembers).toEqual([w.friend.id]);
    expect(sorted(byId(south.id).primaryMembers)).toEqual([w.member.id]);
    expect(sorted(byId(south.id).members)).toEqual(sorted([w.friend.id, w.member.id]));

    // Sur pasa a ser el principal de friend; member no es de Norte: se ignora.
    expect(await setPrimaryTeam(w.owner.id, south.id, [w.friend.id])).toEqual([w.friend.id]);
    expect(await setPrimaryTeam(w.owner.id, north.id, [w.member.id])).toEqual([]);
    teams = await listSalesTeams(w.owner.id);
    expect(byId(north.id).primaryMembers).toEqual([]);
    expect(sorted(byId(south.id).primaryMembers)).toEqual(sorted([w.friend.id, w.member.id]));
    expect((await primaryTeamMap(w.owner.id)).get(w.member.id)).toBe(south.id);

    // Sale de Sur: el principal vuelve a Norte, el único que le queda.
    await updateSalesTeam(w.owner.id, south.id, { members: [w.member.id] });
    expect((await primaryTeamMap(w.owner.id)).get(w.friend.id)).toBe(north.id);
  });

  it('el acceso no cambia: un equipo extra sigue dando visibilidad sobre sus registros', async () => {
    const { w, north, south } = await setup('prim-access');
    await setMemberVisibility(w.owner.id, 'team');
    await setPrimaryTeam(w.owner.id, north.id, [w.friend.id]);
    const scope = await ownerScopeFor({ workspaceId: w.owner.id, personId: w.friend.id, role: 'member' });
    // friend ve lo de member porque comparten Sur, aunque Sur sea su equipo extra.
    expect(scope).toContain(w.member.id);
    expect(south.members).toContain(w.member.id);
  });

  it('forecast y dashboards por equipo cuentan a cada persona solo en su principal', async () => {
    const { w, north, south } = await setup('prim-reports');
    const people = [w.friend, w.member].map((p) => ({ id: p.id, name: p.email }));
    const inForecast = async (teamId: string) => sorted((await getForecast(w.owner.id, { period: 'month', people, teamId })).rows.map((r) => r.personId));
    // Por defecto friend es de Norte (el más viejo).
    expect(await inForecast(north.id)).toEqual([w.friend.id]);
    expect(await inForecast(south.id)).toEqual([w.member.id]);
    await setPrimaryTeam(w.owner.id, south.id, [w.friend.id]);
    expect(await inForecast(north.id)).toEqual([]);
    expect(await inForecast(south.id)).toEqual(sorted([w.friend.id, w.member.id]));

    const tv = {
      viewer: { workspaceId: w.owner.id, personId: w.owner.id, role: 'owner' as const },
      scope: undefined,
      fieldViewer: sessionFieldViewer(asOwner(w.owner)),
      owners: [],
      locale: 'en',
    };
    expect(sorted((await reportContext(tv, { range: 'last_30', teamId: south.id }))!.ownerIds ?? [])).toEqual(sorted([w.friend.id, w.member.id]));
    expect((await reportContext(tv, { range: 'last_30', teamId: north.id }))!.ownerIds).toEqual([]);
  });

  it('subequipos: el filtro de un equipo padre suma a quien tiene de principal un subequipo', async () => {
    const w = await workspaceWithMember('prim-tree');
    const parent = await createSalesTeam(w.owner.id, { name: 'Ventas', members: [] });
    const child = await createSalesTeam(w.owner.id, { name: 'Norte', members: [w.member.id], parentId: parent.id });
    const tv = {
      viewer: { workspaceId: w.owner.id, personId: w.owner.id, role: 'owner' as const },
      scope: undefined,
      fieldViewer: sessionFieldViewer(asOwner(w.owner)),
      owners: [],
      locale: 'en',
    };
    expect((await reportContext(tv, { range: 'last_30', teamId: parent.id })).ownerIds).toEqual([w.member.id]);
    expect((await reportContext(tv, { range: 'last_30', teamId: child.id })).ownerIds).toEqual([w.member.id]);
  });

  it('quien deja el workspace pierde su equipo principal guardado', async () => {
    const { w, south } = await setup('prim-leave');
    await setPrimaryTeam(w.owner.id, south.id, [w.friend.id]);
    await removeMember(w.team.id, w.friend.id);
    const rows = await getDb().prepare('SELECT 1 FROM crm_sales_team_primary WHERE user_id = ? AND person_id = ?').all(w.owner.id, w.friend.id);
    expect(rows).toEqual([]);
  });
});

describe('equipo principal: la ruta', () => {
  it('solo owners y admins lo eligen, y un equipo de otro workspace no existe', async () => {
    const { w, north, south } = await setup('prim-route');
    const stranger = await makeUser('prim-route-x');
    session.user = asMember(w.owner, w.member);
    expect((await teamRoute.PATCH(patch({ primaryFor: [w.friend.id] }), ctx(south.id))).status).toBe(403);
    session.user = asOwner(stranger);
    expect((await teamRoute.PATCH(patch({ primaryFor: [w.friend.id] }), ctx(south.id))).status).toBe(404);
    expect((await primaryTeamMap(w.owner.id)).get(w.friend.id)).toBe(north.id);
    session.user = asOwner(w.owner);
    const res = await teamRoute.PATCH(patch({ primaryFor: [w.friend.id] }), ctx(south.id));
    expect(res.status).toBe(200);
    expect(sorted(((await res.json()) as { primaryMembers: string[] }).primaryMembers)).toEqual(sorted([w.friend.id, w.member.id]));
  });
});
