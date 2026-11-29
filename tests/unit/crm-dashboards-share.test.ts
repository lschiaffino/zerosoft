/**
 * CRM Dashboards: compartir con personas y equipos de ventas puntuales
 * (visibilidad 'people'), cada uno con ver o editar. Miradas: anónimo, otro
 * workspace, persona elegida, persona de un equipo elegido, compañero que no
 * está en la lista y owner. Quien lo ve por la lista cuenta solo lo suyo.
 * Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createDeal, createPipeline, createStage, moveDeal, updateStage } from '@/lib/crm';
import { createSalesTeam, setMemberVisibility } from '@/lib/crm-visibility';
import { dashboardRights, listVisibleDashboards, type DashboardShareRow } from '@/lib/crm-dashboards';
import { getDb } from '@/lib/db';
import type { TileData } from '@/lib/crm-dashboards-schema';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';
import { addMember } from '@/lib/teams';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const listRoute = await import('@/app/api/crm/dashboards/route');
const dashRoute = await import('@/lib/routes/crm/dashboards/[id]/route');
const dataRoute = await import('@/app/api/crm/dashboards/data/route');

beforeEach(() => {
  session.user = null;
});

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const send = (method: string, body: unknown) =>
  body === null
    ? new NextRequest('http://x', { method })
    : new NextRequest('http://x', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const json = async <T,>(res: Response) => (await res.json()) as T;

describe('dashboardRights con personas y equipos elegidos', () => {
  const row = { owner_id: 'o', user_id: 'ws', visibility: 'people', team_id: null, access: 'edit' };
  const v = (personId: string, role: 'member' | 'admin' = 'member') => ({ workspaceId: 'ws', personId, role });
  const shares: DashboardShareRow[] = [
    { kind: 'person', target_id: 'ana', access: 'view' },
    { kind: 'team', target_id: 't1', access: 'edit' },
  ];

  it('la persona elegida mira; la del equipo con edición edita; el resto no lo ve', () => {
    expect(dashboardRights(row, v('ana'), new Set(), shares)).toMatchObject({ canView: true, canEdit: false, canManage: false });
    expect(dashboardRights(row, v('bo'), new Set(['t1']), shares)).toMatchObject({ canView: true, canEdit: true, canManage: false });
    expect(dashboardRights(row, v('cy'), new Set(['t2']), shares)).toMatchObject({ canView: false, canEdit: false });
    // Sin la lista (o vacía) nadie más lo ve: no cae en el `access` del dashboard.
    expect(dashboardRights(row, v('ana'), new Set(), [])).toMatchObject({ canView: false, canEdit: false });
  });

  it('gana el mejor acceso entre su fila y la de sus equipos', () => {
    expect(dashboardRights(row, v('ana'), new Set(['t1']), shares)).toMatchObject({ canView: true, canEdit: true });
  });

  it('dueño y admins lo administran; otro workspace no lo ve aunque coincida el id', () => {
    expect(dashboardRights(row, v('o'), new Set(), shares)).toMatchObject({ canView: true, canManage: true, isOwner: true });
    expect(dashboardRights(row, v('adm', 'admin'), new Set(), shares)).toMatchObject({ canView: true, canManage: true });
    expect(dashboardRights(row, { workspaceId: 'other', personId: 'ana', role: 'member' }, new Set(), shares)).toMatchObject({ canView: false });
  });
});

/** Workspace con alcance "mine": el owner ganó 1000, member ganó 300 y extra (fuera de la lista) ganó 50. */
async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const ws = w.owner.id;
  const extra = await makeUser(`${label}-extra`);
  await addMember(w.team.id, extra.id, 'member');
  await setMemberVisibility(ws, 'mine');
  const p = await createPipeline(ws, 'Sales');
  const open = (await createStage(ws, p.id, { name: 'Qualified', probability: 20 }))!;
  const won = (await createStage(ws, p.id, { name: 'Won', probability: 100 }))!;
  await updateStage(ws, won.id, { isWon: true });
  for (const [ownerId, amount] of [
    [ws, 1000],
    [w.member.id, 300],
    [extra.id, 50],
  ] as const) {
    const r = await createDeal(ws, { name: `Won ${amount}`, pipelineId: p.id, stageId: open.id, ownerId, amount });
    if (!r.ok) throw new Error('deal');
    await moveDeal(ws, r.deal.id, won.id);
  }
  const team = await createSalesTeam(ws, { name: 'Field', members: [w.friend.id] });
  return { w, ws, team, extra };
}
type Setup = Awaited<ReturnType<typeof setup>>;

async function as<T>(user: SessionUser | null, fn: () => Promise<T>): Promise<T> {
  session.user = user;
  return fn();
}
const owner = (s: Setup) => asOwner(s.w.owner);
const member = (s: Setup) => asMember(s.w.owner, s.w.member);
const friend = (s: Setup) => asMember(s.w.owner, s.w.friend);
const extra = (s: Setup) => asMember(s.w.owner, s.extra);
const stranger = (s: Setup) => asOwner(s.w.stranger);

async function makeDashboard(s: Setup) {
  const res = await as(owner(s), () => listRoute.POST(send('POST', { name: 'Board', template: 'sales', visibility: 'private' })));
  expect(res.status).toBe(201);
  return json<{ id: string; widgets: Array<{ id: string; config: string }> }>(res);
}
const patch = (u: SessionUser | null, id: string, body: unknown) => as(u, () => dashRoute.PATCH(send('PATCH', body), ctx(id)));
const ids = async (u: SessionUser) => (await as(u, async () => json<{ rows: Array<{ id: string }> }>(await listRoute.GET()))).rows.map((r) => r.id);

describe('compartir con personas y equipos puntuales', () => {
  it('cada uno con su acceso; quien no está en la lista no lo ve', async () => {
    const s = await setup('share-people');
    const d = await makeDashboard(s);
    const res = await patch(owner(s), d.id, {
      visibility: 'people',
      shares: [
        { kind: 'person', id: s.w.member.id, access: 'view' },
        { kind: 'team', id: s.team.id, access: 'edit' },
      ],
    });
    expect(res.status).toBe(200);
    const view = await json<{ visibility: string; shares: Array<{ kind: string; id: string; access: string }> }>(res);
    expect(view.visibility).toBe('people');
    expect(view.shares).toHaveLength(2);

    expect(await ids(member(s))).toContain(d.id);
    expect(await ids(friend(s))).toContain(d.id);
    expect(await ids(extra(s))).not.toContain(d.id);
    expect((await as(extra(s), () => dashRoute.GET(send('GET', null), ctx(d.id)))).status).toBe(404);
    expect((await as(stranger(s), () => dashRoute.GET(send('GET', null), ctx(d.id)))).status).toBe(404);
    expect((await as(null, () => dashRoute.GET(send('GET', null), ctx(d.id)))).status).toBe(401);

    // member solo mira: no renombra ni cambia la lista; friend (por su equipo) edita, pero tampoco comparte.
    expect((await patch(member(s), d.id, { name: 'Mine now' })).status).toBe(403);
    expect((await patch(member(s), d.id, { shares: [{ kind: 'person', id: s.extra.id, access: 'edit' }] })).status).toBe(403);
    expect((await patch(friend(s), d.id, { name: 'Renamed by friend' })).status).toBe(200);
    expect((await patch(friend(s), d.id, { visibility: 'everyone' })).status).toBe(403);

    // La lista de con quién se comparte es solo para quien lo administra.
    const memberView = (await listVisibleDashboards({ workspaceId: s.ws, personId: s.w.member.id, role: 'member' })).find((x) => x.id === d.id)!;
    expect(memberView).toMatchObject({ canEdit: false, canManage: false, shares: [] });
  });

  it('los números de quien lo ve por la lista son los suyos', async () => {
    const s = await setup('share-scope');
    const d = await makeDashboard(s);
    await patch(owner(s), d.id, { visibility: 'people', shares: [{ kind: 'person', id: s.w.member.id, access: 'view' }] });
    const kpiId = d.widgets.find((w) => JSON.parse(w.config).reportKey === 'revenue_won_kpi')!.id;
    const value = async (u: SessionUser) => {
      const r = await as(u, () => dataRoute.POST(send('POST', { dashboardId: d.id, filters: { range: 'last_30' } })));
      expect(r.status).toBe(200);
      const t = (await json<{ tiles: Record<string, TileData> }>(r)).tiles[kpiId];
      if (t.kind !== 'kpi') throw new Error(t.kind);
      return t.value;
    };
    expect(await value(owner(s))).toBe(1350);
    expect(await value(member(s))).toBe(300);
    expect((await as(extra(s), () => dataRoute.POST(send('POST', { dashboardId: d.id, filters: { range: 'last_30' } })))).status).toBe(404);
  });

  it('valida la lista contra el workspace y pide al menos una persona o equipo', async () => {
    const s = await setup('share-valid');
    const d = await makeDashboard(s);
    const otherTeam = await createSalesTeam(s.w.stranger.id, { name: 'X' });
    expect((await patch(owner(s), d.id, { visibility: 'people', shares: [{ kind: 'person', id: s.w.stranger.id, access: 'view' }] })).status).toBe(400);
    expect((await patch(owner(s), d.id, { visibility: 'people', shares: [{ kind: 'team', id: otherTeam.id, access: 'view' }] })).status).toBe(400);
    expect((await patch(owner(s), d.id, { visibility: 'people', shares: [] })).status).toBe(400);
    expect((await patch(owner(s), d.id, { visibility: 'people' })).status).toBe(400);
    expect((await patch(owner(s), d.id, { visibility: 'everyone', shares: [{ kind: 'person', id: s.w.member.id, access: 'view' }] })).status).toBe(400);
    // Nada de lo anterior quedó a medias: sigue privado.
    expect(await ids(member(s))).not.toContain(d.id);

    // Repetidos cuentan una vez.
    const ok = await patch(owner(s), d.id, {
      visibility: 'people',
      shares: [
        { kind: 'person', id: s.w.member.id, access: 'view' },
        { kind: 'person', id: s.w.member.id, access: 'edit' },
      ],
    });
    expect((await json<{ shares: unknown[] }>(ok)).shares).toHaveLength(1);
  });

  it('pasar a otra visibilidad borra la lista; borrar el dashboard también', async () => {
    const s = await setup('share-clear');
    const d = await makeDashboard(s);
    await patch(owner(s), d.id, { visibility: 'people', shares: [{ kind: 'person', id: s.w.member.id, access: 'view' }] });
    expect((await patch(owner(s), d.id, { visibility: 'private' })).status).toBe(200);
    expect(await ids(member(s))).not.toContain(d.id);
    // La lista vieja no vuelve sola.
    expect((await patch(owner(s), d.id, { visibility: 'people' })).status).toBe(400);

    await patch(owner(s), d.id, { visibility: 'people', shares: [{ kind: 'person', id: s.w.member.id, access: 'view' }] });
    expect((await as(owner(s), () => dashRoute.DELETE(send('DELETE', null), ctx(d.id)))).status).toBe(204);
    const left = await getDb().prepare('SELECT COUNT(*) AS n FROM crm_dashboard_shares WHERE dashboard_id = ?').get(d.id);
    expect(Number((left as { n: number }).n)).toBe(0);
  });
});
