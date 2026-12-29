import { describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import { createIssue, createProject, listAllIssues } from '@/lib/track-data';
import { NONE_VALUE, type FilterRule } from '@/lib/track-filter';
import { convertLinearFilter, type LinearViewResolver } from '@/lib/track-linear-views';
import { makeUser } from './helpers';

const resolver: LinearViewResolver = {
  statuses: () => [],
  user: (id) => id,
  userByEmail: (email) => email,
  me: null,
  label: (id) => id,
  labelByName: (name) => name,
  plan: (id) => id,
  cycle: (id) => id,
  team: (id) => id,
};

/** Filtro Labels › "No labels" (como Linear): sin labels, solo o junto a otras labels. */
describe('Track: filtro sin labels', () => {
  it('"es" y "no es" con No labels, solo y con otra label', async () => {
    const u = await makeUser('nolabels');
    const team = await createProject(u.id, null, { name: 'Sin labels' });
    const db = getDb();
    const make = async (title: string, labels: string[]) => {
      const issue = await createIssue(team.id, u.id, { title, description: [], priority: 'low' }, { source: 'app' });
      await db
        .prepare('UPDATE track_issues SET labels = ? WHERE id = ?')
        .run(JSON.stringify(labels.map((id) => ({ id, name: id, color: '#888' }))), issue.id);
    };
    await make('bug', ['bug']);
    await make('ui', ['ui']);
    await make('nada', []);
    const titles = async (rule: FilterRule) =>
      (await listAllIssues(null, u.id, { projectId: team.id, filter: { match: 'and', rules: [rule] }, pageSize: 50 })).rows
        .map((r) => r.title)
        .sort();

    expect(await titles({ field: 'label', op: 'is', values: [NONE_VALUE] })).toEqual(['nada']);
    expect(await titles({ field: 'label', op: 'is', values: [NONE_VALUE, 'bug'] })).toEqual(['bug', 'nada']);
    expect(await titles({ field: 'label', op: 'is_not', values: [NONE_VALUE] })).toEqual(['bug', 'ui']);
    expect(await titles({ field: 'label', op: 'is_not', values: [NONE_VALUE, 'bug'] })).toEqual(['ui']);
    // Lo de siempre sigue igual.
    expect(await titles({ field: 'label', op: 'is', values: ['bug'] })).toEqual(['bug']);
    expect(await titles({ field: 'label', op: 'is_not', values: ['bug'] })).toEqual(['nada', 'ui']);

    // Una vista de Linear "sin labels o Bug" (OR del mismo campo) llega como una regla con NONE_VALUE.
    const linear = convertLinearFilter(
      { or: [{ labels: { null: true } }, { labels: { some: { id: { in: ['bug'] } } } }], team: { key: { eq: 'ENG' } } },
      resolver,
    );
    const rule = linear.rules.find((r) => r.field === 'label');
    expect(rule).toEqual({ field: 'label', op: 'is', values: [NONE_VALUE, 'bug'] });
    expect(await titles(rule!)).toEqual(['bug', 'nada']);
  });

  it('otro workspace no ve nada con el filtro', async () => {
    const owner = await makeUser('nolabels-owner');
    const other = await makeUser('nolabels-other');
    const team = await createProject(owner.id, null, { name: 'Privado' });
    await createIssue(team.id, owner.id, { title: 'Secreto', description: [], priority: 'low' }, { source: 'app' });
    const res = await listAllIssues(null, other.id, {
      projectId: team.id,
      filter: { match: 'and', rules: [{ field: 'label', op: 'is', values: [NONE_VALUE] }] },
      pageSize: 50,
    });
    expect(res.rows).toHaveLength(0);
  });
});
