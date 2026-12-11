/**
 * Track: labels de project por team (como Linear). En un project valen los
 * labels del workspace y los del team líder; al cambiar o sacar el team líder
 * se van los del team anterior. La parte pura y la de base. Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import { createProject } from '@/lib/track-data';
import { createLabel } from '@/lib/track-labels';
import { planLabelApplies, planLabelOptions, planLabelTeams } from '@/lib/track-plan-label-core';
import { createPlan, getPlanSummary, pruneWorkspacePlanLabels, updatePlan } from '@/lib/track-plans';
import { setTeamParent } from '@/lib/track-plan-statuses';
import { workspaceWithMember } from './access-helpers';

describe('labels de project por team: lógica pura', () => {
  const all = [
    { id: 'w1', project_id: null },
    { id: 'w2' },
    { id: 'e1', project_id: 'eng' },
    { id: 'x1', project_id: 'web' },
  ];

  it('valen los del workspace y los del team líder', () => {
    expect(planLabelTeams(null)).toEqual([]);
    expect(planLabelTeams('eng')).toEqual(['eng']);
    expect(planLabelApplies({ project_id: null }, [])).toBe(true);
    expect(planLabelApplies({ project_id: 'eng' }, [])).toBe(false);
    expect(planLabelApplies({ project_id: 'eng' }, ['eng'])).toBe(true);
    expect(planLabelOptions(all, null).map((l) => l.id)).toEqual(['w1', 'w2']);
    expect(planLabelOptions(all, 'eng').map((l) => l.id)).toEqual(['w1', 'w2', 'e1']);
  });

  it('un sub-team suma los labels de sus teams padre', () => {
    const parents = { ios: 'mobile', mobile: 'eng' };
    expect(planLabelTeams('ios', parents)).toEqual(['ios', 'mobile', 'eng']);
    expect(planLabelOptions(all, 'ios', [], parents).map((l) => l.id)).toEqual(['w1', 'w2', 'e1']);
  });

  it('el selector conserva los que el project ya tiene aunque ya no valgan', () => {
    expect(planLabelOptions(all, 'eng', ['x1']).map((l) => l.id)).toEqual(['w1', 'w2', 'e1', 'x1']);
  });
});

describe('labels de project por team en la base', () => {
  async function setup() {
    const w = await workspaceWithMember('plabel');
    const eng = await createProject(w.owner.id, w.team.id, { name: 'Eng' });
    const web = await createProject(w.owner.id, w.team.id, { name: 'Web' });
    const scope = { teamId: w.team.id, ownerId: w.owner.id };
    const label = async (name: string, projectId: string | null) => {
      const r = await createLabel(w.team.id, { name, projectId });
      if (!r.ok) throw new Error(r.reason);
      return r.label.id;
    };
    return { eng, web, scope, wsLabel: await label('Growth', null), engLabel: await label('Backend', eng.id), webLabel: await label('Marketing', web.id) };
  }
  const labelIds = async (planId: string, scope: { teamId: string; ownerId: string }) =>
    ((await getPlanSummary(planId, scope))?.labels ?? []).map((l) => l.id).sort();

  it('sin team líder solo entran los del workspace; con team líder, también los de ese team', async () => {
    const { eng, scope, wsLabel, engLabel, webLabel } = await setup();
    const res = await createPlan(scope, scope.ownerId, { name: 'API', labelIds: [wsLabel, engLabel] });
    if (!res.ok) throw new Error(res.error);
    expect(await labelIds(res.plan.id, scope)).toEqual([wsLabel]);

    const led = await createPlan(scope, scope.ownerId, { name: 'Core', leadTeamId: eng.id, labelIds: [wsLabel, engLabel, webLabel] });
    if (!led.ok) throw new Error(led.error);
    expect(await labelIds(led.plan.id, scope)).toEqual([wsLabel, engLabel].sort());

    const upd = await updatePlan(res.plan, scope, scope.ownerId, { labelIds: [wsLabel, engLabel, webLabel] });
    if (!upd.ok) throw new Error(upd.error);
    expect(await labelIds(res.plan.id, scope)).toEqual([wsLabel]);
  });

  it('al cambiar o sacar el team líder se van los labels del team anterior', async () => {
    const { eng, web, scope, wsLabel, engLabel, webLabel } = await setup();
    const res = await createPlan(scope, scope.ownerId, { name: 'Billing', leadTeamId: eng.id, labelIds: [wsLabel, engLabel] });
    if (!res.ok) throw new Error(res.error);
    expect(await labelIds(res.plan.id, scope)).toEqual([wsLabel, engLabel].sort());

    // Otro team líder y sus labels en el mismo cambio.
    const moved = await updatePlan(res.plan, scope, scope.ownerId, { leadTeamId: web.id, labelIds: [wsLabel, engLabel, webLabel] });
    if (!moved.ok) throw new Error(moved.error);
    expect(await labelIds(res.plan.id, scope)).toEqual([wsLabel, webLabel].sort());

    // Sacar al team líder de los teams del project.
    const dropped = await updatePlan(moved.plan, scope, scope.ownerId, { teamIds: [eng.id] });
    if (!dropped.ok) throw new Error(dropped.error);
    expect(await labelIds(res.plan.id, scope)).toEqual([wsLabel]);
  });

  it('un label de team que el project ya tenía (datos de antes) no se pierde al tildar otro', async () => {
    const { scope, wsLabel, webLabel } = await setup();
    const res = await createPlan(scope, scope.ownerId, { name: 'Legacy' });
    if (!res.ok) throw new Error(res.error);
    await getDb().prepare('INSERT INTO track_plan_labels (plan_id, label_id) VALUES (?, ?)').run(res.plan.id, webLabel);
    const upd = await updatePlan(res.plan, scope, scope.ownerId, { labelIds: [webLabel, wsLabel] });
    if (!upd.ok) throw new Error(upd.error);
    expect(await labelIds(res.plan.id, scope)).toEqual([wsLabel, webLabel].sort());
  });

  it('un project que lidera un sub-team usa los labels del padre; sin padre, se van', async () => {
    const { eng, web, scope, wsLabel, engLabel } = await setup();
    expect(await setTeamParent(scope, web.id, eng.id)).toEqual({ ok: true });
    const res = await createPlan(scope, scope.ownerId, { name: 'Site', leadTeamId: web.id, labelIds: [wsLabel, engLabel] });
    if (!res.ok) throw new Error(res.error);
    expect(await labelIds(res.plan.id, scope)).toEqual([wsLabel, engLabel].sort());
    expect(await setTeamParent(scope, web.id, null)).toEqual({ ok: true });
    await pruneWorkspacePlanLabels(scope.teamId);
    expect(await labelIds(res.plan.id, scope)).toEqual([wsLabel]);
  });
});
