/**
 * Track: la actividad de un issue que se movió de team no nombra un team
 * privado que quien mira no ve (ni el identificador que el issue tuvo ahí):
 * sale como "otro team". También en los movimientos guardados antes, por el
 * identificador viejo. Miradas: miembro sin el team privado y miembro con
 * acceso. Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { createIssue, createIssueActivity, createProject, getIssue, listIssueActivities, moveIssueToTeam } from '@/lib/track-data';
import { addProjectAccess, runAsTrackViewer, setProjectVisibility } from '@/lib/track-access';
import { getDb } from '@/lib/db';
import { workspaceWithMember } from './access-helpers';

const SECRET_TEAM = 'Zz Secret Team';

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const open = await createProject(w.owner.id, w.team.id, { name: 'Alpha', slug: `a${crypto.randomUUID().slice(0, 5)}` });
  const secret = await createProject(w.owner.id, w.team.id, { name: SECRET_TEAM, slug: `s${crypto.randomUUID().slice(0, 5)}` });
  await setProjectVisibility(secret.id, 'private', w.owner.id);
  await addProjectAccess(secret.id, w.friend.id, w.owner.id);
  await addProjectAccess(secret.id, w.owner.id, w.owner.id);
  const issue = await createIssue(secret.id, w.owner.id, { title: 'Was private', priority: 'low', description: [] });
  const oldIdentifier = issue.identifier;
  await runAsTrackViewer(w.owner.id, () => moveIssueToTeam(issue.id, open.id, w.owner.id));
  return { w, open, secret, issue, oldIdentifier };
}

const teamRows = (rows: Array<{ type: string; meta: string }>) =>
  rows.map((r) => JSON.parse(r.meta) as Record<string, unknown>).filter((m) => m.field === 'team');

describe('movimiento de team: un team privado sale como "otro team"', () => {
  it('quien no ve el team privado no lee su nombre ni el identificador viejo; quien lo ve, sí', async () => {
    const s = await setup('ttm-move');
    const member = await runAsTrackViewer(s.w.member.id, () => listIssueActivities(s.issue.id));
    const text = JSON.stringify(member);
    expect(text).not.toContain(SECRET_TEAM);
    expect(text).not.toContain(s.oldIdentifier);
    expect(text).not.toContain(s.secret.id);
    expect(teamRows(member)).toEqual([expect.objectContaining({ fromHidden: true, to: 'Alpha' })]);
    const friend = await runAsTrackViewer(s.w.friend.id, () => listIssueActivities(s.issue.id));
    expect(JSON.stringify(friend)).toContain(SECRET_TEAM);
    expect(teamRows(friend)[0]).toMatchObject({ from: SECRET_TEAM, fromIdentifier: s.oldIdentifier });
  });

  it('un movimiento guardado antes (sin los teams) se resuelve por el identificador viejo', async () => {
    const s = await setup('ttm-old');
    const now = (await getIssue(s.issue.id))!;
    await createIssueActivity(s.issue.id, s.w.owner.id, 'cycle_change', { field: 'team', from: SECRET_TEAM, to: 'Alpha', fromIdentifier: s.oldIdentifier, toIdentifier: now.identifier });
    const member = teamRows(await runAsTrackViewer(s.w.member.id, () => listIssueActivities(s.issue.id)));
    expect(member).toHaveLength(2);
    for (const m of member) expect(m).toMatchObject({ fromHidden: true, from: '', fromIdentifier: '' });
    expect(JSON.stringify(member)).not.toContain(SECRET_TEAM);
  });

  it('un sub-issue de un team visible que se mueve con su padre privado no lleva el nombre del team del padre', async () => {
    const s = await setup('ttm-sub');
    const parent = await createIssue(s.secret.id, s.w.owner.id, { title: 'Private parent', priority: 'low', description: [] });
    const child = await createIssue(s.open.id, s.w.owner.id, { title: 'Visible child', priority: 'low', description: [] });
    await getDb().prepare('UPDATE track_issues SET parent_id = ? WHERE id = ?').run(parent.id, child.id);
    const other = await createProject(s.w.owner.id, s.w.team.id, { name: 'Beta', slug: `b${crypto.randomUUID().slice(0, 5)}` });
    const childOld = child.identifier;
    await runAsTrackViewer(s.w.owner.id, () => moveIssueToTeam(parent.id, other.id, s.w.owner.id));
    // Un movimiento guardado antes con el nombre del team del padre: se lee con el del team del sub-issue.
    await createIssueActivity(child.id, s.w.owner.id, 'cycle_change', { field: 'team', from: SECRET_TEAM, to: 'Beta', fromIdentifier: childOld, toIdentifier: (await getIssue(child.id))!.identifier });
    const rows = teamRows(await runAsTrackViewer(s.w.member.id, () => listIssueActivities(child.id)));
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows)).not.toContain(SECRET_TEAM);
    for (const m of rows) expect(m).toMatchObject({ from: 'Alpha', to: 'Beta' });
  });
});
