import { afterAll, describe, expect, it } from 'vitest';
import { nanoid } from 'nanoid';
import { getDb, upsertUser } from '@/lib/db';
import { parseIngestBody } from '@/lib/analytics/ingest-core';
import { storeEvents } from '@/lib/analytics/ingest';
import { createProject, getProject, type ProjectRow } from '@/lib/analytics/projects';
import { createCohort } from '@/lib/analytics/records';
import { addCohortMembers } from '@/lib/analytics/records-more';
import { PERSON_COHORTS_CHECKED, personCohorts, personIdByDistinctId } from '@/lib/analytics/persons';
import { cohortDefinitionSchema } from '@/lib/analytics/types';

/** Pulse: en qué cohortes está una persona (estáticas por lista, dinámicas evaluadas ahora). */
const NOW = Date.now();
const DAY = 86_400_000;
const created: string[] = [];

async function setup() {
  const user = await upsertUser({ email: `pulse-person-cohorts-${nanoid(8)}@test.dev` });
  const project = await createProject(user.id, user.id, 'P');
  created.push(project.id);
  const fresh = (await getProject(project.workspace_id, project.id)) as ProjectRow;
  const parsed = parseIngestBody(
    JSON.stringify({
      api_key: fresh.public_key,
      batch: [
        { event: 'signup', distinct_id: 'ana', timestamp: new Date(NOW - DAY).toISOString(), properties: {} },
        { event: 'purchase', distinct_id: 'ana', timestamp: new Date(NOW - DAY).toISOString(), properties: {} },
        { event: 'purchase', distinct_id: 'ana', timestamp: new Date(NOW - 2 * DAY).toISOString(), properties: {} },
        { event: 'signup', distinct_id: 'bob', timestamp: new Date(NOW - DAY).toISOString(), properties: {} },
      ],
    }),
  );
  if (!parsed.ok) throw new Error(parsed.error);
  await storeEvents(fresh, parsed.events, null);
  const ana = (await personIdByDistinctId(project.id, 'ana'))!;
  const bob = (await personIdByDistinctId(project.id, 'bob'))!;
  return { user, project, ana, bob };
}

const dynamic = (event: string, minCount: number) => cohortDefinitionSchema.parse({ behavior: { event, days: 30, minCount } });

afterAll(async () => {
  for (const id of created) {
    await getDb().prepare('DELETE FROM analytics_events WHERE project_id = ?').run(id);
    await getDb().prepare('DELETE FROM analytics_cohorts WHERE project_id = ?').run(id);
    await getDb().prepare('DELETE FROM analytics_projects WHERE id = ?').run(id);
  }
});

describe('Pulse: cohortes de una persona', () => {
  it('lista las dinámicas que cumple y las estáticas donde está, por nombre', async () => {
    const { user, project, ana, bob } = await setup();
    const buyers = await createCohort(project.id, user.id, { name: 'Buyers', definition: dynamic('purchase', 2) });
    const signups = await createCohort(project.id, user.id, { name: 'all signups', definition: dynamic('signup', 1) });
    const vip = await createCohort(project.id, user.id, { name: 'VIP', definition: cohortDefinitionSchema.parse({ type: 'static' }) });
    expect(await addCohortMembers(project.id, vip.id, ['bob'])).toMatchObject({ added: 1 });

    const a = await personCohorts(project.id, ana, NOW);
    expect(a.truncated).toBe(false);
    expect(a.cohorts).toEqual([
      { id: signups.id, name: 'all signups', static: false },
      { id: buyers.id, name: 'Buyers', static: false },
    ]);
    const b = await personCohorts(project.id, bob, NOW);
    expect(b.cohorts.map((c) => [c.name, c.static])).toEqual([
      ['all signups', false],
      ['VIP', true],
    ]);
  });

  it('sin cohortes, o con una persona de otro proyecto, devuelve vacío', async () => {
    const one = await setup();
    const other = await setup();
    expect(await personCohorts(one.project.id, one.ana, NOW)).toEqual({ cohorts: [], truncated: false });
    await createCohort(other.project.id, other.user.id, { name: 'Everyone who signed up', definition: dynamic('signup', 1) });
    expect((await personCohorts(other.project.id, other.ana, NOW)).cohorts).toHaveLength(1);
    expect((await personCohorts(other.project.id, one.ana, NOW)).cohorts).toEqual([]);
  });

  it(`mira hasta ${PERSON_COHORTS_CHECKED} cohortes y avisa si hay más`, async () => {
    const { user, project, ana } = await setup();
    for (let i = 0; i <= PERSON_COHORTS_CHECKED; i++) {
      await createCohort(project.id, user.id, { name: `c${String(i).padStart(3, '0')}`, definition: dynamic('signup', 1) });
    }
    const r = await personCohorts(project.id, ana, NOW);
    expect(r.truncated).toBe(true);
    expect(r.cohorts).toHaveLength(PERSON_COHORTS_CHECKED);
  });
});
