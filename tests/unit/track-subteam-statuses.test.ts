/**
 * Track: sub-teams que heredan los estados de project de su team padre (como
 * Linear). Un sub-team sin estados propios usa los del padre más cercano que
 * tenga; si ninguno, los del workspace. La parte pura, la de base (padre sin
 * ciclos, herencia, pasar a propios copia los heredados, volver a heredar) y
 * la ruta del team (solo dueños o admins cambian el padre). Datos inventados.
 */
import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SessionUser } from '@/lib/session';
import { createProject, deleteProject, getProject } from '@/lib/track-data';
import { availablePlanStatuses, planStatusSource, teamChain, wouldCycle, type PlanStatusDef } from '@/lib/track-plan-status-core';
import { createPlanStatus, listPlanStatuses, setTeamOwnStatuses, setTeamParent, teamParents } from '@/lib/track-plan-statuses';
import { createPlan, getPlan, getPlanSummary } from '@/lib/track-plans';
import { workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

const teamRoute = await import('@/lib/routes/track/projects/[id]/route');

const def = (id: string, category: PlanStatusDef['category'], project_id: string | null = null): PlanStatusDef => ({
  id,
  workspace_id: 'ws',
  project_id,
  category,
  name: '',
  color: null,
  position: 0,
  archived_at: null,
});

describe('sub-teams y estados de project: lógica pura', () => {
  const parents = { web: 'eng', mobile: 'eng', ios: 'mobile' };
  const all = [def('w-p', 'planned'), def('e-p', 'planned', 'eng'), def('m-p', 'planned', 'mobile')];

  it('la cadena de un team va del más cercano al más lejano y corta los ciclos', () => {
    expect(teamChain('ios', parents)).toEqual(['ios', 'mobile', 'eng']);
    expect(teamChain(null, parents)).toEqual([]);
    expect(teamChain('a', { a: 'b', b: 'a' })).toEqual(['a', 'b']);
  });

  it('un team no puede colgar de sí mismo ni de uno de sus sub-teams', () => {
    expect(wouldCycle('eng', 'eng', parents)).toBe(true);
    expect(wouldCycle('eng', 'ios', parents)).toBe(true);
    expect(wouldCycle('ios', 'web', parents)).toBe(false);
  });

  it('sin propios usa los del padre más cercano que tenga; si ninguno, los del workspace', () => {
    expect(planStatusSource(all, 'ios', parents)).toBe('mobile');
    expect(planStatusSource(all, 'web', parents)).toBe('eng');
    expect(planStatusSource(all, 'other', parents)).toBeNull();
    expect(availablePlanStatuses(all, 'ios', parents).map((s) => s.id)).toEqual(['m-p']);
    expect(availablePlanStatuses(all, 'web', parents).map((s) => s.id)).toEqual(['e-p']);
    // Sin el mapa de padres (como antes) un sub-team usa los del workspace.
    expect(availablePlanStatuses(all, 'web').map((s) => s.id)).toEqual(['w-p']);
  });
});

describe('sub-teams y estados de project en la base', () => {
  async function setup() {
    const w = await workspaceWithMember('subteam');
    const eng = await createProject(w.owner.id, w.team.id, { name: 'Eng' });
    const web = await createProject(w.owner.id, w.team.id, { name: 'Web' });
    const ios = await createProject(w.owner.id, w.team.id, { name: 'iOS' });
    const scope = { teamId: w.team.id, ownerId: w.owner.id };
    return { w, eng, web, ios, scope, ws: w.team.id };
  }

  it('padre: del mismo workspace, sin ciclos; null lo saca', async () => {
    const { eng, web, ios, scope, ws } = await setup();
    expect(await setTeamParent(scope, web.id, eng.id)).toEqual({ ok: true });
    expect(await setTeamParent(scope, ios.id, web.id)).toEqual({ ok: true });
    expect(await teamParents(ws)).toEqual({ [web.id]: eng.id, [ios.id]: web.id });
    expect(await setTeamParent(scope, eng.id, ios.id)).toEqual({ ok: false, error: 'invalid_parent' });
    expect(await setTeamParent(scope, eng.id, eng.id)).toEqual({ ok: false, error: 'invalid_parent' });
    const other = await setup();
    expect(await setTeamParent(scope, web.id, other.eng.id)).toEqual({ ok: false, error: 'invalid_parent' });
    expect(await setTeamParent(scope, web.id, null)).toEqual({ ok: true });
    expect(await teamParents(ws)).toEqual({ [ios.id]: web.id });
  });

  it('un sub-team hereda los del padre; pasar a propios copia esos y volver a heredar remapea', async () => {
    const { eng, web, ios, scope, ws } = await setup();
    await setTeamParent(scope, web.id, eng.id);
    await setTeamParent(scope, ios.id, web.id);
    const own = await setTeamOwnStatuses(scope, eng.id, true);
    if (!own.ok) throw new Error(own.error);
    const review = await createPlanStatus(scope, { category: 'in_progress', name: 'In review', teamId: eng.id });
    if (!review.ok) throw new Error(review.error);

    // Un project que lidera iOS (nieto de Eng) puede usar el estado de Eng.
    const res = await createPlan(scope, scope.ownerId, { name: 'App', leadTeamId: ios.id, statusId: review.status.id });
    if (!res.ok) throw new Error(res.error);
    expect(res.plan.status_id).toBe(review.status.id);
    expect((await getPlanSummary(res.plan.id, scope))?.status_def?.id).toBe(review.status.id);

    // Web pasa a tener propios: copia los de Eng (incluido In review) y el project de iOS se remapea por nombre.
    const webOwn = await setTeamOwnStatuses(scope, web.id, true);
    if (!webOwn.ok) throw new Error(webOwn.error);
    const webStatuses = webOwn.statuses.filter((s) => s.project_id === web.id);
    expect(webStatuses.map((s) => s.name).filter(Boolean)).toEqual(['In review']);
    const webReview = webStatuses.find((s) => s.name === 'In review');
    expect((await getPlan(res.plan.id))?.status_id).toBe(webReview?.id);

    // Web vuelve a heredar: el project vuelve al de Eng por nombre y categoría.
    const back = await setTeamOwnStatuses(scope, web.id, false);
    if (!back.ok) throw new Error(back.error);
    expect((await getPlan(res.plan.id))?.status_id).toBe(review.status.id);

    // iOS deja de colgar de Web: sin padre usa los del workspace.
    expect(await setTeamParent(scope, ios.id, null)).toEqual({ ok: true });
    const after = await getPlan(res.plan.id);
    expect((await listPlanStatuses(ws)).find((s) => s.id === after?.status_id)?.project_id).toBeNull();
    expect(after?.status).toBe('in_progress');
  });

  it('borrar un team deja a sus sub-teams colgando de su padre', async () => {
    const { eng, web, ios, scope, ws } = await setup();
    await setTeamParent(scope, web.id, eng.id);
    await setTeamParent(scope, ios.id, web.id);
    await deleteProject(web.id);
    expect(await teamParents(ws)).toEqual({ [ios.id]: eng.id });
  });

  it('la ruta del team: solo dueños o admins cambian el padre, y no a uno de otro workspace', async () => {
    const { w, eng, web } = await setup();
    const owner = { ...w.owner, role: 'owner', apps: '*', team: { id: w.team.id, name: 'Team', role: 'owner' } } as unknown as SessionUser;
    const member = { ...w.owner, actingUser: w.member, role: 'member', apps: '*', team: { id: w.team.id, name: 'Team', role: 'member' } } as unknown as SessionUser;
    const patch = (id: string, body: unknown) =>
      teamRoute.PATCH(
        new NextRequest(`http://x/api/track/projects/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as never,
        { params: Promise.resolve({ id }) },
      );
    session.user = member;
    expect((await patch(web.id, { parentId: eng.id })).status).toBe(403);
    session.user = owner;
    const ok = await patch(web.id, { parentId: eng.id });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { parent_id: string | null }).parent_id).toBe(eng.id);
    expect((await patch(eng.id, { parentId: web.id })).status).toBe(400);
    const other = await setup();
    expect((await patch(web.id, { parentId: other.eng.id })).status).toBe(400);
    expect((await patch(web.id, { parentId: null })).status).toBe(200);
    expect((await getProject(web.id))?.parent_id ?? null).toBeNull();
    session.user = null;
  });
});
