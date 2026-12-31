import { describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import { createIssue, createProject, listAllIssues, listStatuses, SUBGROUP_SEP } from '@/lib/track-data';
import { estimateSum, parseListPrefs, type ListPrefs } from '@/lib/track-issue-list';
import { EMPTY_FILTERS } from '@/lib/track-filter';
import { makeUser } from './helpers';

/** Display › Group totals › Estimate (como Linear): cada grupo suma las estimaciones de sus issues con los filtros de la lista. */
describe('Track: suma de estimaciones por grupo', () => {
  it('suma cada issue una vez por grupo, con labels, sub-grupos y sin estimación', async () => {
    const u = await makeUser('estimates');
    const team = await createProject(u.id, null, { name: 'Estimaciones' });
    const statuses = await listStatuses(team.id);
    const done = statuses.find((s) => s.category === 'done')!;
    const todo = statuses.find((s) => s.category === 'todo')!;
    const db = getDb();
    const make = async (estimate: number | null, priority: 'high' | 'low', labels: string[], statusId = todo.id) => {
      const issue = await createIssue(team.id, u.id, { title: `E ${estimate}`, description: [], priority, estimate }, { source: 'app' });
      await db
        .prepare('UPDATE track_issues SET status_id = ?, labels = ? WHERE id = ?')
        .run(statusId, JSON.stringify(labels.map((id) => ({ id, name: id, color: '#888' }))), issue.id);
    };
    await make(3, 'high', ['bug', 'ui']); // dos labels: no se suma dos veces en el mismo grupo
    await make(5, 'high', ['bug']);
    await make(2, 'low', []);
    await make(null, 'low', ['ui']); // sin estimación: cuenta como issue, suma 0
    await make(8, 'high', ['bug'], done.id);

    const byStatus = await listAllIssues(null, u.id, { projectId: team.id, groupBy: 'status', subGroupBy: 'priority', pageSize: 1 });
    expect(byStatus.groupCounts).toEqual({ [todo.id]: 4, [done.id]: 1 });
    expect(byStatus.groupEstimates).toEqual({ [todo.id]: 10, [done.id]: 8 });
    expect(byStatus.subGroupEstimates).toEqual({
      [`${todo.id}${SUBGROUP_SEP}high`]: 8,
      [`${todo.id}${SUBGROUP_SEP}low`]: 2,
      [`${done.id}${SUBGROUP_SEP}high`]: 8,
    });

    const byLabel = await listAllIssues(null, u.id, { projectId: team.id, groupBy: 'label', pageSize: 1 });
    expect(byLabel.groupCounts).toEqual({ bug: 3, ui: 2, '': 1 });
    expect(byLabel.groupEstimates).toEqual({ bug: 16, ui: 3, '': 2 });

    // Sub-grupo por label dentro de status: el issue con dos labels suma en las dos filas, una vez en cada una.
    const statusLabel = await listAllIssues(null, u.id, { projectId: team.id, groupBy: 'status', subGroupBy: 'label', pageSize: 1 });
    expect(statusLabel.groupEstimates).toEqual({ [todo.id]: 10, [done.id]: 8 });
    expect(statusLabel.subGroupEstimates?.[`${todo.id}${SUBGROUP_SEP}bug`]).toBe(8);
    expect(statusLabel.subGroupEstimates?.[`${todo.id}${SUBGROUP_SEP}ui`]).toBe(3);

    // Con filtros: solo lo que se ve. Sin agrupado, no hay sumas.
    const open = await listAllIssues(null, u.id, { projectId: team.id, groupBy: 'status', completed: 'none', pageSize: 1 });
    expect(open.groupEstimates).toEqual({ [todo.id]: 10 });
    expect((await listAllIssues(null, u.id, { projectId: team.id, pageSize: 1 })).groupEstimates).toBeUndefined();
  });

  it('otro workspace no ve las sumas de este', async () => {
    const owner = await makeUser('est-owner');
    const other = await makeUser('est-other');
    const team = await createProject(owner.id, null, { name: 'Privado' });
    await createIssue(team.id, owner.id, { title: 'Secreto', description: [], priority: 'high', estimate: 13 }, { source: 'app' });
    const res = await listAllIssues(null, other.id, { projectId: team.id, groupBy: 'status', pageSize: 10 });
    expect(res.rows).toHaveLength(0);
    expect(Object.values(res.groupEstimates ?? {}).reduce((a, b) => a + b, 0)).toBe(0);
  });

  it('suma lo cargado y recuerda la preferencia (lo raro vuelve a cantidad)', () => {
    expect(estimateSum([{ estimate: 1 }, { estimate: null }, { estimate: 5 }, {}])).toBe(6);
    expect(estimateSum([])).toBe(0);
    const fallback: ListPrefs = {
      filters: EMPTY_FILTERS,
      group: 'status',
      sort: 'manual',
      layout: 'list',
      showSub: true,
      completed: 'all',
      emptyGroups: false,
      groupTotal: 'count',
      props: [],
    };
    expect(parseListPrefs({ groupTotal: 'estimate' }, fallback, ['status']).groupTotal).toBe('estimate');
    expect(parseListPrefs({ groupTotal: 'points' }, fallback, ['status']).groupTotal).toBe('count');
    expect(parseListPrefs({}, fallback, ['status']).groupTotal).toBe('count');
  });
});
