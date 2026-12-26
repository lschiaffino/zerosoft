import { describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import { createIssue, createProject, hasFleetGithub, listAllIssues, listMyIssuesTab } from '@/lib/track-data';
import { makeUser } from './helpers';

/** La lista compartida usa /api/track/issues con ?mine= (Mis issues) y ?planId= (project), con los mismos filtros y orden. */
describe('track: alcances de la lista compartida', () => {
  it('mine=assigned|created y planId filtran sobre los issues del workspace', async () => {
    const u = await makeUser('scope');
    const team = await createProject(u.id, null, { name: 'Scopes' });
    const mine = await createIssue(team.id, u.id, { title: 'Mío', description: [], assigneeId: u.id }, { source: 'app' });
    const other = await createIssue(team.id, u.id, { title: 'Sin asignar', description: [] }, { source: 'app' });
    const planId = crypto.randomUUID();
    await getDb()
      .prepare("INSERT INTO track_plans (id, team_id, owner_id, name, created_at, updated_at) VALUES (?, NULL, ?, 'P', datetime('now'), datetime('now'))")
      .run(planId, u.id);
    await getDb().prepare('UPDATE track_issues SET plan_id = ? WHERE id = ?').run(planId, other.id);

    const assigned = await listAllIssues(null, u.id, { mine: { userId: u.id, tab: 'assigned' } });
    expect(assigned.rows.map((r) => r.id)).toEqual([mine.id]);
    const created = await listAllIssues(null, u.id, { mine: { userId: u.id, tab: 'created' }, sort: 'oldest' });
    expect(created.rows.map((r) => r.id)).toEqual([mine.id, other.id]);
    const inPlan = await listAllIssues(null, u.id, { planId });
    expect(inPlan.rows.map((r) => r.id)).toEqual([other.id]);
  });

  it('mine=reviews: PRs abiertos que piden review a la cuenta de GitHub de la persona en Fleet', async () => {
    const u = await makeUser('reviews');
    const team = await createProject(u.id, null, { name: 'Reviews' });
    const asked = await createIssue(team.id, u.id, { title: 'Pide review', description: [] }, { source: 'app' });
    const other = await createIssue(team.id, u.id, { title: 'A otra persona', description: [] }, { source: 'app' });
    const merged = await createIssue(team.id, u.id, { title: 'Ya mergeado', description: [] }, { source: 'app' });
    const done = await createIssue(team.id, u.id, { title: 'Ya revisado', description: [] }, { source: 'app' });
    const link = (issueId: string, ref: string, state: string, reviews: Record<string, string> | string) =>
      getDb()
        .prepare("INSERT INTO track_issue_links (id, issue_id, kind, repo, ref, url, state, reviews) VALUES (?, ?, 'pr', 'acme/web', ?, '', ?, ?)")
        .run(crypto.randomUUID(), issueId, ref, state, typeof reviews === 'string' ? reviews : JSON.stringify(reviews));
    await link(asked.id, '1', 'open', { 'Octo-Me': 'requested', someone: 'approved' });
    await link(other.id, '2', 'open', { someone: 'requested' });
    await link(merged.id, '3', 'merged', { 'octo-me': 'requested' });
    await link(done.id, '4', 'draft', { 'octo-me': 'approved' });
    // Un JSON roto en reviews no rompe la lista.
    await link(other.id, '5', 'open', 'not json');
    const tab = async () => (await listAllIssues(null, u.id, { mine: { userId: u.id, tab: 'reviews' } })).rows.map((r) => r.id);

    // Sin GitHub en Fleet: nada.
    expect(await hasFleetGithub(u.id, u.id)).toBe(false);
    expect(await tab()).toEqual([]);
    await getDb()
      .prepare(
        "INSERT INTO fleet_connections (id, workspace_id, person_id, kind, label, account, token, token_hint, config, status, error, created_at, updated_at) VALUES (?, ?, ?, 'github', 'gh', 'octo-me', 'x', '', '{}', 'ok', '', datetime('now'), datetime('now'))",
      )
      .run(crypto.randomUUID(), u.id, u.id);
    expect(await hasFleetGithub(u.id, u.id)).toBe(true);
    expect(await tab()).toEqual([asked.id]);
    expect((await listMyIssuesTab(null, u.id, u.id, 'reviews')).map((r) => r.id)).toEqual([asked.id]);
    // La conexión de otra persona (o de otro workspace) no cuenta.
    const v = await makeUser('reviews-other');
    expect((await listAllIssues(null, u.id, { mine: { userId: v.id, tab: 'reviews' } })).rows).toEqual([]);
  });
});
