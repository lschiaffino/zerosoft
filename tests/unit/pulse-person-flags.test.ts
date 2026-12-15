import { afterAll, describe, expect, it } from 'vitest';
import { nanoid } from 'nanoid';
import { getDb, upsertUser } from '@/lib/db';
import { parseIngestBody } from '@/lib/analytics/ingest-core';
import { storeEvents } from '@/lib/analytics/ingest';
import { createProject, getProject, type ProjectRow } from '@/lib/analytics/projects';
import { createCohort, createFlag } from '@/lib/analytics/records';
import { getPerson, personCohorts, personIdByDistinctId } from '@/lib/analytics/persons';
import { decideFlags } from '@/lib/analytics/flags';
import { currentDistinctId, personFlags, personFlagValues } from '@/lib/analytics/person-flags';
import { cohortDefinitionSchema, flagInputSchema } from '@/lib/analytics/types';

/** Pulse: el valor de cada feature flag para una persona, igual que /decide. */
const NOW = Date.now();
const HOUR = 3_600_000;
const created: string[] = [];

async function setup() {
  const user = await upsertUser({ email: `pulse-person-flags-${nanoid(8)}@test.dev` });
  const project = await createProject(user.id, user.id, 'P');
  created.push(project.id);
  const fresh = (await getProject(project.workspace_id, project.id)) as ProjectRow;
  const parsed = parseIngestBody(
    JSON.stringify({
      api_key: fresh.public_key,
      batch: [
        { event: '$pageview', distinct_id: 'anon-1', timestamp: new Date(NOW - 3 * HOUR).toISOString(), properties: {} },
        { event: '$identify', distinct_id: 'ana@acme.test', timestamp: new Date(NOW - 2 * HOUR).toISOString(), properties: { $anon_distinct_id: 'anon-1', $set: { plan: 'pro' } } },
        { event: 'purchase', distinct_id: 'ana@acme.test', timestamp: new Date(NOW - HOUR).toISOString(), properties: {} },
        { event: '$pageview', distinct_id: 'bob', timestamp: new Date(NOW - HOUR).toISOString(), properties: {} },
      ],
    }),
  );
  if (!parsed.ok) throw new Error(parsed.error);
  await storeEvents(fresh, parsed.events, null);
  return { user, project: fresh };
}

const flag = (input: Record<string, unknown>) => flagInputSchema.parse(input);

afterAll(async () => {
  for (const id of created) {
    await getDb().prepare('DELETE FROM analytics_events WHERE project_id = ?').run(id);
    await getDb().prepare('DELETE FROM analytics_flags WHERE project_id = ?').run(id);
    await getDb().prepare('DELETE FROM analytics_cohorts WHERE project_id = ?').run(id);
    await getDb().prepare('DELETE FROM analytics_projects WHERE id = ?').run(id);
  }
});

describe('Pulse: feature flags de una persona', () => {
  it('evalúa cada flag con sus propiedades y cohortes, igual que /decide', async () => {
    const { user, project } = await setup();
    const buyers = await createCohort(project.id, user.id, { name: 'Buyers', definition: cohortDefinitionSchema.parse({ behavior: { event: 'purchase', days: 30, minCount: 1 } }) });
    await createFlag(project.id, user.id, flag({ key: 'pro-only', conditions: [{ key: 'plan', op: 'eq', value: 'pro' }] }));
    await createFlag(project.id, user.id, flag({ key: 'buyers', groups: [{ cohortId: buyers.id, rollout: 100 }] }));
    await createFlag(project.id, user.id, flag({ key: 'checkout', variants: [{ key: 'control', rollout: 50 }, { key: 'test', rollout: 50 }] }));
    await createFlag(project.id, user.id, flag({ key: 'old', active: false }));

    const anaId = (await personIdByDistinctId(project.id, 'ana@acme.test'))!;
    const ana = (await getPerson(project.id, anaId))!;
    expect(ana.distinctIds.sort()).toEqual(['ana@acme.test', 'anon-1']);
    // El del último evento.
    expect(await currentDistinctId(project.id, ana)).toBe('ana@acme.test');

    const cohorts = await personCohorts(project.id, anaId);
    const res = await personFlags(project.id, ana, new Set(cohorts.cohorts.map((c) => c.id)));
    expect(res.distinctId).toBe('ana@acme.test');
    const values = Object.fromEntries(res.flags.map((f) => [f.key, f.value]));
    // Mismo resultado que /decide (que solo ve los activos).
    expect({ ...values, old: undefined }).toEqual({ ...(await decideFlags(project.id, 'ana@acme.test')), old: undefined });
    expect(values).toMatchObject({ 'pro-only': true, buyers: true, old: false });
    expect(['control', 'test']).toContain(values.checkout);
    // Los que le dan algo primero, después por clave.
    expect(res.flags.map((f) => f.key)).toEqual(['buyers', 'checkout', 'pro-only', 'old']);
    expect(res.flags.find((f) => f.key === 'old')?.active).toBe(false);

    const bobId = (await personIdByDistinctId(project.id, 'bob'))!;
    const bob = (await getPerson(project.id, bobId))!;
    const b = await personFlags(project.id, bob, new Set());
    expect(Object.fromEntries(b.flags.map((f) => [f.key, f.value]))).toMatchObject({ 'pro-only': false, buyers: false, old: false });
  });

  it('sin distinct_ids no evalúa nada', async () => {
    const { project } = await setup();
    expect(await personFlags(project.id, { distinctIds: [], properties: {} }, new Set())).toEqual({ distinctId: null, flags: [] });
  });

  it('personFlagValues ordena y respeta un flag apagado', () => {
    const base = { name: '', rollout: 100, variants: [], conditions: [], groups: [] };
    const out = personFlagValues(
      [
        { ...base, id: 'b', key: 'b', active: true },
        { ...base, id: 'a', key: 'a', active: false },
        { ...base, id: 'c', key: 'c', active: true, conditions: [{ key: 'x', op: 'is_set', type: 'person' }] },
      ],
      'u',
      {},
      new Set(),
    );
    expect(out.map((f) => [f.key, f.value])).toEqual([
      ['b', true],
      ['a', false],
      ['c', false],
    ]);
  });
});
