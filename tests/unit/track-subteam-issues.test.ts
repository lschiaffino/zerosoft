/**
 * Track: la lista de un team padre suma los issues de sus sub-teams (como
 * Linear). listAllIssues con subTeams y listProjectMetas({ subTeamsOf }):
 * todos los niveles, nunca otro workspace, y un sub-team privado solo para
 * sus miembros. Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { createIssue, createProject, listAllIssues, listProjectMetas } from '@/lib/track-data';
import { runAsTrackViewer, setProjectVisibility } from '@/lib/track-access';
import { setTeamParent } from '@/lib/track-plan-statuses';
import { listQuery } from '@/lib/track-issue-list';
import { EMPTY_FILTERS } from '@/lib/track-filter';
import { workspaceWithMember } from './access-helpers';

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const scope = { teamId: w.team.id, ownerId: w.owner.id };
  const eng = await createProject(w.owner.id, w.team.id, { name: 'Eng' });
  const web = await createProject(w.owner.id, w.team.id, { name: 'Web' });
  const ios = await createProject(w.owner.id, w.team.id, { name: 'iOS' });
  const ops = await createProject(w.owner.id, w.team.id, { name: 'Ops' });
  expect(await setTeamParent(scope, web.id, eng.id)).toEqual({ ok: true });
  expect(await setTeamParent(scope, ios.id, web.id)).toEqual({ ok: true });
  const issue = (projectId: string, title: string) => createIssue(projectId, w.owner.id, { title, description: [] }, { source: 'app' });
  const issues = {
    eng: await issue(eng.id, 'Eng 1'),
    web: await issue(web.id, 'Web 1'),
    ios: await issue(ios.id, 'iOS 1'),
    ops: await issue(ops.id, 'Ops 1'),
  };
  return { w, eng, web, ios, ops, issues };
}

const ids = (r: { rows: Array<{ id: string }> }) => r.rows.map((x) => x.id).sort();

describe('track: issues de los sub-teams en la lista del team padre', () => {
  it('sin subTeams solo el team; con subTeams el team y sus sub-teams de todos los niveles', async () => {
    const { w, eng, web, issues } = await setup('stiss-1');
    const own = await runAsTrackViewer(w.owner.id, () => listAllIssues(w.team.id, w.owner.id, { projectId: eng.id }), 'app');
    expect(ids(own)).toEqual([issues.eng.id]);
    const all = await runAsTrackViewer(w.owner.id, () => listAllIssues(w.team.id, w.owner.id, { projectId: eng.id, subTeams: true }), 'app');
    expect(ids(all)).toEqual([issues.eng.id, issues.web.id, issues.ios.id].sort());
    expect(all.total).toBe(3);
    // Un nivel más abajo: Web suma iOS pero no a su padre ni a un team suelto.
    const mid = await runAsTrackViewer(w.owner.id, () => listAllIssues(w.team.id, w.owner.id, { projectId: web.id, subTeams: true }), 'app');
    expect(ids(mid)).toEqual([issues.web.id, issues.ios.id].sort());
  });

  it('un sub-team privado solo suma sus issues para sus miembros', async () => {
    const { w, eng, ios, issues } = await setup('stiss-2');
    await setProjectVisibility(ios.id, 'private', w.owner.id);
    const member = await runAsTrackViewer(w.member.id, () => listAllIssues(w.team.id, w.member.id, { projectId: eng.id, subTeams: true }), 'app');
    expect(ids(member)).toEqual([issues.eng.id, issues.web.id].sort());
    const metas = await runAsTrackViewer(w.member.id, () => listProjectMetas(w.team.id, w.member.id, { subTeamsOf: eng.id }), 'app');
    expect(metas.map((m) => m.name)).toEqual(['Web']);
    const owner = await runAsTrackViewer(w.owner.id, () => listProjectMetas(w.team.id, w.owner.id, { subTeamsOf: eng.id }), 'app');
    expect(owner.map((m) => m.name).sort()).toEqual(['Web', 'iOS']);
    expect(owner.every((m) => m.statuses.length > 0)).toBe(true);
  });

  it('otro workspace no ve nada aunque pase el id del team', async () => {
    const { w, eng } = await setup('stiss-3');
    const other = await runAsTrackViewer(w.stranger.id, () => listAllIssues(null, w.stranger.id, { projectId: eng.id, subTeams: true }), 'app');
    expect(other.total).toBe(0);
    const metas = await runAsTrackViewer(w.stranger.id, () => listProjectMetas(null, w.stranger.id, { subTeamsOf: eng.id }), 'app');
    expect(metas).toEqual([]);
  });

  it('la query de la lista lleva subTeams solo con un team', () => {
    expect(new URLSearchParams(listQuery({ projectId: 'p1', subTeams: true }, EMPTY_FILTERS, 'manual', '2026-12-14')).get('subTeams')).toBe('1');
    expect(new URLSearchParams(listQuery({ projectId: 'p1' }, EMPTY_FILTERS, 'manual', '2026-12-14')).get('subTeams')).toBeNull();
    expect(new URLSearchParams(listQuery({ mine: 'assigned', subTeams: true }, EMPTY_FILTERS, 'manual', '2026-12-14')).get('subTeams')).toBeNull();
  });
});
