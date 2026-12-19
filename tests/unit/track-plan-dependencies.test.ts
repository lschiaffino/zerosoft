/**
 * Track: dependencias entre projects (como Linear). La regla de conflicto de
 * fechas y la de ciclos (puras), la base (sumar, quitar, sin repetidos ni
 * ciclos, borrar un project se lleva sus dependencias) y la ruta con acceso
 * por workspace. Datos inventados.
 */
import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SessionUser } from '@/lib/session';
import { getDb } from '@/lib/db';
import { anchorDates, anchoredConflict, dependencyConflict, wouldCycle } from '@/lib/track-plan-dependency-core';
import { addPlanDependency, listPlanDependencies, listScopeDependencies, removePlanDependency, setPlanDependencyAnchors } from '@/lib/track-plan-dependencies';
import { createPlan, createPlanMilestone, deletePlan, deletePlanMilestone, getPlan, listPlanEvents } from '@/lib/track-plans';
import * as route from '@/lib/routes/track/plans/[id]/dependencies/route';
import { workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

describe('dependencias de project: reglas puras', () => {
  it('hay conflicto cuando el que bloquea termina después de que empieza el bloqueado', () => {
    expect(dependencyConflict('2027-03-10', '2027-03-01')).toBe(true);
    expect(dependencyConflict('2027-03-01', '2027-03-01')).toBe(false);
    expect(dependencyConflict('2027-02-20', '2027-03-01')).toBe(false);
    // Sin inicio del bloqueado se compara con su fecha objetivo; sin fechas, nada.
    expect(dependencyConflict('2027-03-10', null, '2027-03-05')).toBe(true);
    expect(dependencyConflict('2027-03-10', null, null)).toBe(false);
    expect(dependencyConflict(null, '2027-03-01')).toBe(false);
  });

  it('con anclas, compara la fecha del milestone en lugar del final o el inicio del project', () => {
    const blocker = { start_date: '2027-01-01', target_date: '2027-06-30', milestones: [{ id: 'beta', target_date: '2027-02-15' }, { id: 'nodate', target_date: null }] };
    const blocked = { start_date: '2027-03-01', target_date: '2027-08-01', milestones: [{ id: 'launch', target_date: '2027-05-01' }] };
    // Entera: el que bloquea termina (30/6) después de que empieza el bloqueado (1/3).
    expect(anchoredConflict({}, blocker, blocked)).toBe(true);
    // Anclada a Beta (15/2), antes del inicio del bloqueado: no hay conflicto.
    expect(anchorDates({ blocker_milestone_id: 'beta' }, blocker, blocked)).toEqual({ blockerDate: '2027-02-15', blockedDate: '2027-03-01', blockerMilestone: true, blockedMilestone: false });
    expect(anchoredConflict({ blocker_milestone_id: 'beta' }, blocker, blocked)).toBe(false);
    // Del lado del bloqueado, su milestone Launch (1/5) en lugar del inicio: el final del otro (30/6) llega tarde.
    expect(anchoredConflict({ blocked_milestone_id: 'launch' }, blocker, blocked)).toBe(true);
    expect(anchoredConflict({ blocker_milestone_id: 'beta', blocked_milestone_id: 'launch' }, blocker, blocked)).toBe(false);
    // Un milestone sin fecha no marca conflicto; uno que no es del project cuenta como el project entero.
    expect(anchoredConflict({ blocker_milestone_id: 'nodate' }, blocker, blocked)).toBe(false);
    expect(anchorDates({ blocker_milestone_id: 'launch' }, blocker, blocked).blockerMilestone).toBe(false);
  });

  it('detecta ciclos directos e indirectos', () => {
    const edges = [
      { blocker_id: 'a', blocked_id: 'b' },
      { blocker_id: 'b', blocked_id: 'c' },
    ];
    expect(wouldCycle(edges, 'c', 'a')).toBe(true);
    expect(wouldCycle(edges, 'b', 'a')).toBe(true);
    expect(wouldCycle(edges, 'a', 'a')).toBe(true);
    expect(wouldCycle(edges, 'a', 'c')).toBe(false);
    expect(wouldCycle(edges, 'd', 'a')).toBe(false);
  });
});

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const scope = { teamId: w.team.id, ownerId: w.owner.id };
  const make = async (name: string, startDate: string | null, targetDate: string | null) => {
    const r = await createPlan(scope, w.owner.id, { name, startDate, targetDate });
    if (!r.ok) throw new Error(r.error);
    return r.plan;
  };
  return { w, scope, make };
}

describe('dependencias de project en la base', () => {
  it('suma, lista en los dos sentidos con el conflicto y quita', async () => {
    const { w, scope, make } = await setup('pdep1');
    const api = await make('API', '2027-01-01', '2027-03-10');
    const app = await make('App', '2027-03-01', '2027-04-01');
    expect(await addPlanDependency(scope, w.owner.id, app.id, api.id, 'blocked_by')).toEqual({ ok: true });

    const fromApp = await listPlanDependencies(app, scope);
    expect(fromApp.blockedBy.map((d) => [d.id, d.conflict])).toEqual([[api.id, true]]);
    expect(fromApp.blocking).toEqual([]);
    const fromApi = await listPlanDependencies(api, scope);
    expect(fromApi.blocking.map((d) => [d.id, d.conflict])).toEqual([[app.id, true]]);
    expect(await listScopeDependencies(scope)).toEqual([{ blocker_id: api.id, blocked_id: app.id, blocker_milestone_id: null, blocked_milestone_id: null }]);
    expect(fromApp.blockedBy[0]).toMatchObject({ blocker_milestone: null, blocked_milestone: null, milestones: [] });

    // Queda en el historial de los dos.
    expect((await listPlanEvents(app.id)).some((e) => e.type === 'dependency_added')).toBe(true);
    expect((await listPlanEvents(api.id)).some((e) => e.type === 'dependency_added' && JSON.parse(e.meta).type === 'blocking')).toBe(true);

    expect(await removePlanDependency(scope, w.owner.id, api.id, app.id, 'blocking')).toBe(true);
    expect((await listPlanDependencies(app, scope)).blockedBy).toEqual([]);
  });

  it('rechaza repetidos, el inverso, ciclos y a sí mismo', async () => {
    const { w, scope, make } = await setup('pdep2');
    const a = await make('A', null, null);
    const b = await make('B', null, null);
    const c = await make('C', null, null);
    expect(await addPlanDependency(scope, w.owner.id, a.id, b.id, 'blocking')).toEqual({ ok: true });
    expect(await addPlanDependency(scope, w.owner.id, a.id, b.id, 'blocking')).toEqual({ ok: false, error: 'exists' });
    expect(await addPlanDependency(scope, w.owner.id, a.id, b.id, 'blocked_by')).toEqual({ ok: false, error: 'exists' });
    expect(await addPlanDependency(scope, w.owner.id, b.id, c.id, 'blocking')).toEqual({ ok: true });
    expect(await addPlanDependency(scope, w.owner.id, c.id, a.id, 'blocking')).toEqual({ ok: false, error: 'cycle' });
    expect(await addPlanDependency(scope, w.owner.id, a.id, a.id, 'blocking')).toEqual({ ok: false, error: 'self' });
  });

  it('ancla cada punta a un milestone de su project, con el conflicto por esas fechas, y borrar el milestone la devuelve al project', async () => {
    const { w, scope, make } = await setup('pdep5');
    const api = await make('API', '2027-01-01', '2027-06-30');
    const app = await make('App', '2027-03-01', '2027-08-01');
    const beta = await createPlanMilestone(api.id, w.owner.id, { name: 'Beta', targetDate: '2027-02-15' });
    const launch = await createPlanMilestone(app.id, w.owner.id, { name: 'Launch', targetDate: '2027-05-01' });

    // Un milestone del otro project no vale para esta punta.
    expect(await addPlanDependency(scope, w.owner.id, app.id, api.id, 'blocked_by', { blockerMilestoneId: launch })).toEqual({ ok: false, error: 'milestone' });
    expect(await addPlanDependency(scope, w.owner.id, app.id, api.id, 'blocked_by', { blockerMilestoneId: beta })).toEqual({ ok: true });
    let fromApp = await listPlanDependencies(app, scope);
    expect(fromApp.blockedBy[0]).toMatchObject({ id: api.id, conflict: false, blocker_milestone: { id: beta, name: 'Beta', target_date: '2027-02-15' }, blocked_milestone: null });
    expect(fromApp.blockedBy[0].milestones.map((m) => m.id)).toEqual([beta]);
    expect(fromApp.milestones.map((m) => m.id)).toEqual([launch]);
    expect(await listScopeDependencies(scope)).toEqual([{ blocker_id: api.id, blocked_id: app.id, blocker_milestone_id: beta, blocked_milestone_id: null }]);

    // Desde el otro lado: API sin ancla propia, App anclada a Launch → el final de API (30/6) llega tarde.
    expect(await setPlanDependencyAnchors(scope, api.id, app.id, 'blocking', { blockerMilestoneId: null, blockedMilestoneId: launch })).toEqual({ ok: true });
    const fromApi = await listPlanDependencies(api, scope);
    expect(fromApi.blocking[0]).toMatchObject({ conflict: true, blocker_milestone: null, blocked_milestone: { id: launch } });
    // Lo que no viene no se toca; un milestone ajeno se rechaza; sin dependencia es not_found.
    expect(await setPlanDependencyAnchors(scope, app.id, api.id, 'blocked_by', { blockerMilestoneId: beta })).toEqual({ ok: true });
    expect((await listPlanDependencies(app, scope)).blockedBy[0]).toMatchObject({ conflict: false, blocker_milestone: { id: beta }, blocked_milestone: { id: launch } });
    expect(await setPlanDependencyAnchors(scope, app.id, api.id, 'blocked_by', { blockedMilestoneId: beta })).toEqual({ ok: false, error: 'milestone' });
    expect(await setPlanDependencyAnchors(scope, app.id, api.id, 'blocking', {})).toEqual({ ok: false, error: 'not_found' });

    // Borrar el milestone Beta: esa punta vuelve al final de API.
    await deletePlanMilestone(beta);
    fromApp = await listPlanDependencies(app, scope);
    expect(fromApp.blockedBy[0]).toMatchObject({ conflict: true, blocker_milestone: null, blocked_milestone: { id: launch } });
    expect((await listScopeDependencies(scope))[0]).toMatchObject({ blocker_milestone_id: null, blocked_milestone_id: launch });
  });

  it('no enlaza projects de otro workspace, y borrar un project se lleva sus dependencias', async () => {
    const mine = await setup('pdep3');
    const other = await setup('pdep3o');
    const a = await mine.make('Mine', null, null);
    const b = await mine.make('Also mine', null, null);
    const foreign = await other.make('Theirs', null, null);
    expect(await addPlanDependency(mine.scope, mine.w.owner.id, a.id, foreign.id, 'blocking')).toEqual({ ok: false, error: 'not_found' });

    expect(await addPlanDependency(mine.scope, mine.w.owner.id, a.id, b.id, 'blocking')).toEqual({ ok: true });
    await deletePlan(b.id);
    const left = (await getDb().prepare('SELECT COUNT(*) AS n FROM track_plan_dependencies WHERE blocker_id = ?').get(a.id)) as { n: number };
    expect(Number(left.n)).toBe(0);
  });
});

describe('ruta de dependencias de project', () => {
  it('pide sesión, no deja ver ni tocar desde otro workspace y suma y quita desde el propio', async () => {
    const { w, make } = await setup('pdep4');
    const a = await make('Alpha', '2027-05-01', '2027-06-01');
    const b = await make('Beta', '2027-04-01', '2027-04-20');
    const member = { ...w.owner, actingUser: w.member, role: 'member', apps: '*', team: { id: w.team.id, name: 'Team', role: 'member' } } as unknown as SessionUser;
    const stranger = { ...w.stranger, role: 'owner', apps: '*' } as unknown as SessionUser;
    const params = { params: Promise.resolve({ id: a.id }) };
    const req = (method: string, body?: unknown) =>
      new NextRequest(`http://x/api/track/plans/${a.id}/dependencies`, {
        method,
        headers: body === undefined ? undefined : { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      }) as never;

    session.user = null;
    expect((await route.GET(req('GET'), params)).status).toBe(401);
    session.user = stranger;
    expect((await route.GET(req('GET'), params)).status).toBe(404);
    expect((await route.POST(req('POST', { otherId: b.id, type: 'blocked_by' }), params)).status).toBe(404);

    session.user = member;
    expect((await route.POST(req('POST', { otherId: b.id, type: 'sideways' }), params)).status).toBe(400);
    const added = await route.POST(req('POST', { otherId: b.id, type: 'blocked_by' }), params);
    expect(added.status).toBe(201);
    const body = (await added.json()) as { blockedBy: Array<{ id: string; conflict: boolean }> };
    expect(body.blockedBy.map((d) => [d.id, d.conflict])).toEqual([[b.id, false]]);
    expect((await route.POST(req('POST', { otherId: b.id, type: 'blocking' }), params)).status).toBe(409);

    // Anclas por PATCH: el milestone de B del lado del que bloquea; uno de A ahí es 400; desde otro workspace, 404.
    const msB = await createPlanMilestone(b.id, w.owner.id, { name: 'Ready', targetDate: '2027-04-10' });
    const msA = await createPlanMilestone(a.id, w.owner.id, { name: 'Halfway', targetDate: '2027-05-15' });
    expect((await route.PATCH(req('PATCH', { otherId: b.id, type: 'blocked_by', blockerMilestoneId: msA }), params)).status).toBe(400);
    const anchored = await route.PATCH(req('PATCH', { otherId: b.id, type: 'blocked_by', blockerMilestoneId: msB, blockedMilestoneId: msA }), params);
    expect(anchored.status).toBe(200);
    const anchoredBody = (await anchored.json()) as { blockedBy: Array<{ blocker_milestone: { id: string } | null; blocked_milestone: { id: string } | null }> };
    expect(anchoredBody.blockedBy[0].blocker_milestone?.id).toBe(msB);
    expect(anchoredBody.blockedBy[0].blocked_milestone?.id).toBe(msA);
    session.user = stranger;
    expect((await route.PATCH(req('PATCH', { otherId: b.id, type: 'blocked_by', blockerMilestoneId: null }), params)).status).toBe(404);
    session.user = member;

    const removed = await route.DELETE(req('DELETE', { otherId: b.id, type: 'blocked_by' }), params);
    expect(removed.status).toBe(200);
    expect(((await removed.json()) as { blockedBy: unknown[] }).blockedBy).toEqual([]);
    expect(await getPlan(a.id)).toBeTruthy();
  });
});
