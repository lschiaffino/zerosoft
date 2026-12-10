/**
 * Track: estados de project propios y team líder (como Linear). La parte pura
 * (qué estados valen para un project, a cuál pasa cuando el suyo deja de
 * valer) y la de base: siembra, crear, archivar, team con estados propios,
 * team líder y filtro por team líder; la ruta solo deja editar a admins.
 * Datos inventados.
 */
import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SessionUser } from '@/lib/session';
import { getClient, getDb } from '@/lib/db';
import { createProject } from '@/lib/track-data';
import {
  availablePlanStatuses,
  builtinPlanStatusId,
  canArchivePlanStatus,
  remapPlanStatus,
  resolvePlanStatus,
  sortPlanStatuses,
  planStatusName,
  type PlanStatusDef,
} from '@/lib/track-plan-status-core';
import { archivePlanStatus, createPlanStatus, listPlanStatuses, planStatusForName, setTeamOwnStatuses } from '@/lib/track-plan-statuses';
import { createPlan, getPlan, getPlanSummary, listPlans, updatePlan } from '@/lib/track-plans';
import migration from '@/lib/schema/migration-files/20261210_0339_track_plan_statuses';
import { workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

const collection = await import('@/app/api/track/plan-statuses/route');
const item = await import('@/lib/routes/track/plan-statuses/[id]/route');

const def = (id: string, category: PlanStatusDef['category'], extra: Partial<PlanStatusDef> = {}): PlanStatusDef => ({
  id,
  workspace_id: 'ws',
  project_id: null,
  category,
  name: '',
  color: null,
  position: 0,
  archived_at: null,
  ...extra,
});

describe('estados de project: lógica pura', () => {
  const ws = [
    def('b', 'backlog'),
    def('p', 'planned'),
    def('s', 'in_progress'),
    def('r', 'in_progress', { name: 'In review', position: 1 }),
    def('z', 'paused'),
    def('c', 'completed'),
    def('x', 'canceled'),
  ];
  const team = [def('t-p', 'planned', { project_id: 'eng' }), def('t-r', 'in_progress', { project_id: 'eng', name: 'In review' })];
  const all = [...ws, ...team];

  it('ordena por categoría (Backlog → Canceled) y adentro por posición', () => {
    expect(sortPlanStatuses([def('2', 'completed'), def('1', 'backlog'), def('4', 'planned', { position: 2 }), def('3', 'planned', { position: 1 })]).map((s) => s.id)).toEqual([
      '1',
      '3',
      '4',
      '2',
    ]);
  });

  it('un project usa los estados de su team líder si tiene propios; si no, los del workspace', () => {
    expect(availablePlanStatuses(all, null).map((s) => s.id)).toEqual(['b', 'p', 's', 'r', 'z', 'c', 'x']);
    expect(availablePlanStatuses(all, 'web').map((s) => s.id)).toEqual(['b', 'p', 's', 'r', 'z', 'c', 'x']);
    expect(availablePlanStatuses(all, 'eng').map((s) => s.id)).toEqual(['t-p', 't-r']);
    // Archivados fuera.
    expect(availablePlanStatuses([...ws, def('old', 'planned', { archived_at: '2026-01-01' })], null).some((s) => s.id === 'old')).toBe(false);
  });

  it('remapea como Linear: se queda si sigue, si no mismo nombre y categoría, si no el primero de la categoría', () => {
    const forEng = availablePlanStatuses(all, 'eng');
    expect(remapPlanStatus(ws[3], 'in_progress', availablePlanStatuses(all, null))?.id).toBe('r');
    expect(remapPlanStatus(ws[3], 'in_progress', forEng)?.id).toBe('t-r');
    expect(remapPlanStatus(ws[1], 'planned', forEng)?.id).toBe('t-p');
    expect(remapPlanStatus(null, 'in_progress', availablePlanStatuses(all, null))?.id).toBe('s');
    expect(remapPlanStatus(ws[0], 'backlog', forEng)).toBeNull();
  });

  it('resuelve el estado visible de un project y no mezcla categorías', () => {
    expect(resolvePlanStatus(all, { status: 'in_progress', status_id: 'r' })?.id).toBe('r');
    expect(resolvePlanStatus(all, { status: 'in_progress', status_id: 'r', lead_team_id: 'eng' })?.id).toBe('t-r');
    // status_id de otra categoría (dato viejo): manda la categoría.
    expect(resolvePlanStatus(all, { status: 'completed', status_id: 'r' })?.id).toBe('c');
    expect(resolvePlanStatus(all, { status: 'paused', status_id: null })?.id).toBe('z');
  });

  it('cada categoría necesita al menos un estado activo en su alcance', () => {
    expect(canArchivePlanStatus(all, 'r')).toBe(true);
    expect(canArchivePlanStatus(all, 's')).toBe(true);
    expect(canArchivePlanStatus(all, 'p')).toBe(false);
    expect(canArchivePlanStatus(all, 't-r')).toBe(false);
    expect(canArchivePlanStatus(all, 'nope')).toBe(false);
  });

  it('nombre visible: el propio o el de fábrica de la categoría', () => {
    const label = (c: string) => `[${c}]`;
    expect(planStatusName(def('a', 'planned'), label, 'planned')).toBe('[planned]');
    expect(planStatusName(def('a', 'planned', { name: ' Ready ' }), label, 'planned')).toBe('Ready');
    expect(planStatusName(null, label, 'paused')).toBe('[paused]');
    expect(builtinPlanStatusId('w1', 'in_progress')).toBe('ps_in_progress_w1');
  });
});

describe('estados de project y team líder en la base', () => {
  async function setup() {
    const w = await workspaceWithMember('pstat');
    const eng = await createProject(w.owner.id, w.team.id, { name: 'Eng' });
    const web = await createProject(w.owner.id, w.team.id, { name: 'Web' });
    const scope = { teamId: w.team.id, ownerId: w.owner.id };
    return { w, eng, web, scope, ws: w.team.id };
  }

  it('siembra los seis de fábrica y un project nuevo toma el de su categoría', async () => {
    const { scope, ws } = await setup();
    const rows = await listPlanStatuses(ws);
    expect(rows.map((r) => r.id)).toEqual(
      ['backlog', 'planned', 'in_progress', 'paused', 'completed', 'canceled'].map((c) => builtinPlanStatusId(ws, c as never)),
    );
    const res = await createPlan(scope, scope.ownerId, { name: 'Checkout', status: 'in_progress' });
    if (!res.ok) throw new Error(res.error);
    expect(res.plan.status_id).toBe(builtinPlanStatusId(ws, 'in_progress'));
    const summary = await getPlanSummary(res.plan.id, scope);
    expect(summary?.status_def?.category).toBe('in_progress');
  });

  it('la migración siembra los workspaces existentes y apunta cada project al de su categoría (dos veces, sin duplicar)', async () => {
    const { scope, ws } = await setup();
    const res = await createPlan(scope, scope.ownerId, { name: 'Legacy', status: 'paused' });
    if (!res.ok) throw new Error(res.error);
    const db = getDb();
    await db.prepare('UPDATE track_plans SET status_id = NULL WHERE id = ?').run(res.plan.id);
    await db.prepare('DELETE FROM track_plan_statuses WHERE workspace_id = ?').run(ws);
    await migration.up(getClient());
    await migration.up(getClient());
    const count = (await db.prepare('SELECT COUNT(*) AS n FROM track_plan_statuses WHERE workspace_id = ?').get(ws)) as { n: number };
    expect(Number(count.n)).toBe(6);
    expect((await getPlan(res.plan.id))?.status_id).toBe(builtinPlanStatusId(ws, 'paused'));
  });

  it('un estado propio: se elige, guarda su categoría y al archivarlo el project pasa a otro de la misma', async () => {
    const { scope, ws } = await setup();
    const review = await createPlanStatus(scope, { category: 'in_progress', name: 'In review', color: '#bb87fc' });
    if (!review.ok) throw new Error(review.error);
    const res = await createPlan(scope, scope.ownerId, { name: 'Billing', statusId: review.status.id });
    if (!res.ok) throw new Error(res.error);
    expect(res.plan.status).toBe('in_progress');
    expect(res.plan.status_id).toBe(review.status.id);
    // Pasarlo a otra categoría con solo `status` (como antes) toma el primero de esa.
    const moved = await updatePlan(res.plan, scope, scope.ownerId, { status: 'completed' });
    if (!moved.ok) throw new Error(moved.error);
    expect(moved.plan.status_id).toBe(builtinPlanStatusId(ws, 'completed'));
    expect(moved.plan.completed_at).toBeTruthy();
    const back = await updatePlan(moved.plan, scope, scope.ownerId, { statusId: review.status.id });
    if (!back.ok) throw new Error(back.error);
    expect(back.plan.status).toBe('in_progress');
    expect(back.plan.completed_at).toBeNull();
    // El de fábrica de "completed" es el último de su categoría: no se archiva.
    expect(await archivePlanStatus(ws, builtinPlanStatusId(ws, 'completed'))).toEqual({ ok: false, error: 'last_in_category' });
    const archived = await archivePlanStatus(ws, review.status.id);
    expect(archived).toEqual({ ok: true, moved: 1 });
    expect((await getPlan(res.plan.id))?.status_id).toBe(builtinPlanStatusId(ws, 'in_progress'));
    // Un id de otro workspace o archivado no vale.
    const bad = await updatePlan(back.plan, scope, scope.ownerId, { statusId: review.status.id });
    expect(bad).toEqual({ ok: false, error: 'invalid_status' });
  });

  it('team líder: es uno de sus teams, filtra la lista y sus estados propios mandan', async () => {
    const { scope, ws, eng, web } = await setup();
    const res = await createPlan(scope, scope.ownerId, { name: 'API', status: 'in_progress', teamIds: [web.id] });
    const other = await createPlan(scope, scope.ownerId, { name: 'Site', status: 'planned', teamIds: [web.id], leadTeamId: web.id });
    if (!res.ok || !other.ok) throw new Error('plan');
    // Elegir team líder lo suma a sus teams.
    const led = await updatePlan(res.plan, scope, scope.ownerId, { leadTeamId: eng.id });
    if (!led.ok) throw new Error(led.error);
    expect(led.plan.lead_team_id).toBe(eng.id);
    const summary = await getPlanSummary(res.plan.id, scope);
    expect(summary?.teams.map((t) => t.id).sort()).toEqual([eng.id, web.id].sort());
    expect((await listPlans(scope, { leadTeamId: eng.id })).map((p) => p.id)).toEqual([res.plan.id]);
    expect((await listPlans(scope, { leadTeamId: web.id })).map((p) => p.id)).toEqual([other.plan.id]);

    // Eng pasa a tener estados propios: copia los del workspace y el project se remapea a los de Eng.
    const own = await setTeamOwnStatuses(scope, eng.id, true);
    if (!own.ok) throw new Error(own.error);
    const engStatuses = own.statuses.filter((s) => s.project_id === eng.id);
    expect(engStatuses).toHaveLength(6);
    const after = await getPlan(res.plan.id);
    expect(engStatuses.some((s) => s.id === after?.status_id && s.category === 'in_progress')).toBe(true);
    // Un estado del workspace ya no vale para un project que lidera Eng.
    const wsReview = await createPlanStatus(scope, { category: 'in_progress', name: 'In review' });
    if (!wsReview.ok) throw new Error(wsReview.error);
    expect(await updatePlan(after!, scope, scope.ownerId, { statusId: wsReview.status.id })).toEqual({ ok: false, error: 'invalid_status' });
    // Uno de Eng con el mismo nombre: al sacar el team líder vuelve al del workspace por nombre y categoría.
    const engReview = await createPlanStatus(scope, { category: 'in_progress', name: 'In review', teamId: eng.id });
    if (!engReview.ok) throw new Error(engReview.error);
    const set = await updatePlan(after!, scope, scope.ownerId, { statusId: engReview.status.id });
    if (!set.ok) throw new Error(set.error);
    const cleared = await updatePlan(set.plan, scope, scope.ownerId, { leadTeamId: null });
    if (!cleared.ok) throw new Error(cleared.error);
    expect(cleared.plan.lead_team_id).toBeNull();
    expect((await getPlan(res.plan.id))?.status_id).toBe(wsReview.status.id);

    // Sacar al team líder de los teams del project lo deja sin team líder.
    const relead = await updatePlan(cleared.plan, scope, scope.ownerId, { leadTeamId: eng.id });
    if (!relead.ok) throw new Error(relead.error);
    const dropped = await updatePlan(relead.plan, scope, scope.ownerId, { teamIds: [web.id] });
    if (!dropped.ok) throw new Error(dropped.error);
    expect((await getPlan(res.plan.id))?.lead_team_id).toBeNull();

    // Volver a heredar borra los de Eng.
    const inherit = await setTeamOwnStatuses(scope, eng.id, false);
    if (!inherit.ok) throw new Error(inherit.error);
    expect(inherit.statuses.some((s) => s.project_id === eng.id)).toBe(false);
    expect((await listPlanStatuses(ws)).every((s) => s.project_id === null)).toBe(true);
  });

  it('import de Linear: el nombre de fábrica va al de fábrica; uno propio se crea una vez y se reusa', async () => {
    const { scope, ws } = await setup();
    const defaults = ['Backlog', 'Planned', 'In Progress', 'Paused', 'Completed', 'Canceled'];
    expect(await planStatusForName(scope, 'in_progress', 'In Progress', defaults)).toBe(builtinPlanStatusId(ws, 'in_progress'));
    const building = await planStatusForName(scope, 'in_progress', 'Building', defaults);
    expect(building).not.toBe(builtinPlanStatusId(ws, 'in_progress'));
    expect(await planStatusForName(scope, 'in_progress', ' building ', defaults)).toBe(building);
    // Mismo nombre en otra categoría: es otro estado.
    expect(await planStatusForName(scope, 'paused', 'Building', defaults)).not.toBe(building);
  });

  it('un team de otro workspace no puede ser team líder ni tener estados acá', async () => {
    const { scope } = await setup();
    const other = await setup();
    const res = await createPlan(scope, scope.ownerId, { name: 'Mine', leadTeamId: other.eng.id });
    expect(res).toEqual({ ok: false, error: 'invalid_lead_team' });
    expect(await setTeamOwnStatuses(scope, other.eng.id, true)).toEqual({ ok: false, error: 'invalid_team' });
  });

  it('la ruta: cualquiera del workspace lista; solo admins crean, renombran y archivan', async () => {
    const { w, ws } = await setup();
    const owner = { ...w.owner, role: 'owner', apps: '*', team: { id: w.team.id, name: 'Team', role: 'owner' } } as unknown as SessionUser;
    const member = { ...w.owner, actingUser: w.member, role: 'member', apps: '*', team: { id: w.team.id, name: 'Team', role: 'member' } } as unknown as SessionUser;
    const post = (body: unknown) =>
      collection.POST(new NextRequest('http://x/api/track/plan-statuses', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as never);
    const patch = (id: string, body: unknown) =>
      item.PATCH(
        new NextRequest(`http://x/api/track/plan-statuses/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as never,
        { params: Promise.resolve({ id }) },
      );

    session.user = null;
    expect((await collection.GET(new NextRequest('http://x/api/track/plan-statuses') as never)).status).toBe(401);

    session.user = member;
    const list = await collection.GET(new NextRequest('http://x/api/track/plan-statuses') as never);
    expect(list.status).toBe(200);
    expect(((await list.json()) as { rows: unknown[] }).rows).toHaveLength(6);
    expect((await post({ category: 'planned', name: 'Ready' })).status).toBe(403);
    expect((await patch(builtinPlanStatusId(ws, 'planned'), { name: 'Next' })).status).toBe(403);

    session.user = owner;
    const created = await post({ category: 'planned', name: 'Ready', color: '#26b5ce' });
    expect(created.status).toBe(201);
    const ready = (await created.json()) as PlanStatusDef;
    expect(ready).toMatchObject({ category: 'planned', name: 'Ready', color: '#26b5ce', project_id: null });
    const renamed = await patch(builtinPlanStatusId(ws, 'planned'), { name: 'Next up', order: [ready.id, builtinPlanStatusId(ws, 'planned')] });
    expect(renamed.status).toBe(200);
    const rows = ((await renamed.json()) as { rows: PlanStatusDef[] }).rows.filter((s) => s.category === 'planned');
    expect(rows.map((s) => [s.id, s.name])).toEqual([
      [ready.id, 'Ready'],
      [builtinPlanStatusId(ws, 'planned'), 'Next up'],
    ]);
    expect((await patch(builtinPlanStatusId(ws, 'paused'), { archived: true })).status).toBe(400);
    expect((await patch(ready.id, { archived: true })).status).toBe(200);
    // Archivado: ya no se edita.
    expect((await patch(ready.id, { name: 'Again' })).status).toBe(404);
    // Un estado de otro workspace no existe para este.
    const other = await setup();
    expect((await patch(builtinPlanStatusId(other.ws, 'planned'), { name: 'Hijack' })).status).toBe(404);
    session.user = null;
  });
});
