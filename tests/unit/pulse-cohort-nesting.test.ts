import { afterAll, describe, expect, it } from 'vitest';
import { nanoid } from 'nanoid';
import { getDb, upsertUser } from '@/lib/db';
import { parseIngestBody } from '@/lib/analytics/ingest-core';
import { storeEvents } from '@/lib/analytics/ingest';
import { createProject, getProject, type ProjectRow } from '@/lib/analytics/projects';
import { createCohort, deleteCohort, updateCohort } from '@/lib/analytics/records';
import { addCohortMembers } from '@/lib/analytics/records-more';
import { countPersons, listPersons, personCohorts, personIdByDistinctId } from '@/lib/analytics/persons';
import { checkCohortNesting } from '@/lib/analytics/cohort-refs';
import { COHORT_NESTING_MAX_DEPTH, cohortNestingError, cohortRefIds } from '@/lib/analytics/sql-build';
import { cohortDefinitionSchema, type CohortDefinition } from '@/lib/analytics/types';

/** Pulse: cohortes dentro de cohortes ("está en" / "no está en" otra cohorte). */
const NOW = Date.now();
const DAY = 86_400_000;
const created: string[] = [];

async function setup() {
  const user = await upsertUser({ email: `pulse-cohort-nesting-${nanoid(8)}@test.dev` });
  const project = await createProject(user.id, user.id, 'P');
  created.push(project.id);
  const fresh = (await getProject(project.workspace_id, project.id)) as ProjectRow;
  const ev = (event: string, who: string) => ({ event, distinct_id: who, timestamp: new Date(NOW - DAY).toISOString(), properties: {} });
  const parsed = parseIngestBody(
    JSON.stringify({
      api_key: fresh.public_key,
      batch: [ev('signup', 'ana'), ev('signup', 'bob'), ev('signup', 'carla'), ev('purchase', 'ana'), ev('purchase', 'dan')],
    }),
  );
  if (!parsed.ok) throw new Error(parsed.error);
  await storeEvents(fresh, parsed.events, null);
  const ids = Object.fromEntries(await Promise.all(['ana', 'bob', 'carla', 'dan'].map(async (d) => [d, (await personIdByDistinctId(project.id, d))!] as const)));
  return { user, project, ids };
}

const did = (event: string) => cohortDefinitionSchema.parse({ behavior: { event, days: 30, minCount: 1 } });
const nested = (refs: Array<{ cohortId: string; negate?: boolean }>, extra: Record<string, unknown> = {}) =>
  cohortDefinitionSchema.parse({ type: 'dynamic', groups: [{ ...extra, cohorts: refs }] });

afterAll(async () => {
  for (const id of created) {
    await getDb().prepare('DELETE FROM analytics_events WHERE project_id = ?').run(id);
    await getDb().prepare('DELETE FROM analytics_cohort_members WHERE project_id = ?').run(id);
    await getDb().prepare('DELETE FROM analytics_cohorts WHERE project_id = ?').run(id);
    await getDb().prepare('DELETE FROM analytics_projects WHERE id = ?').run(id);
  }
});

describe('Pulse: cohortes anidadas', () => {
  it('"está en" y "no está en" otra cohorte, también combinadas con reglas', async () => {
    const { user, project, ids } = await setup();
    const signups = await createCohort(project.id, user.id, { name: 'Signups', definition: did('signup') });
    const buyers = await createCohort(project.id, user.id, { name: 'Buyers', definition: did('purchase') });

    const inSignups = nested([{ cohortId: signups.id }]);
    expect(await countPersons(project.id, inSignups, NOW)).toBe(3);

    // Se registraron y no compraron: bob y carla.
    const notBuyers = nested([{ cohortId: signups.id }, { cohortId: buyers.id, negate: true }]);
    const { persons } = await listPersons(project.id, { cohort: notBuyers }, NOW);
    expect(persons.map((p) => p.id).sort()).toEqual([ids.bob, ids.carla].sort());

    // Con una regla de evento en el mismo grupo: todo con AND.
    const both = nested([{ cohortId: buyers.id }], { behaviors: [{ event: 'signup', days: 30, minCount: 1 }] });
    expect(await countPersons(project.id, both, NOW)).toBe(1);

    // Dos grupos: unión.
    const either = cohortDefinitionSchema.parse({ groups: [{ cohorts: [{ cohortId: buyers.id }] }, { cohorts: [{ cohortId: signups.id }] }] });
    expect(await countPersons(project.id, either, NOW)).toBe(4);
  });

  it('una cohorte estática y dos niveles de anidado', async () => {
    const { user, project, ids } = await setup();
    const vip = await createCohort(project.id, user.id, { name: 'VIP', definition: cohortDefinitionSchema.parse({ type: 'static' }) });
    await addCohortMembers(project.id, vip.id, ['dan', 'bob']);
    const signups = await createCohort(project.id, user.id, { name: 'Signups', definition: did('signup') });
    const mid = await createCohort(project.id, user.id, { name: 'VIP signups', definition: nested([{ cohortId: vip.id }, { cohortId: signups.id }]) });
    const top = await createCohort(project.id, user.id, { name: 'Others', definition: nested([{ cohortId: mid.id, negate: true }]) });
    expect(await countPersons(project.id, mid.definition, NOW, mid.id)).toBe(1);
    expect(await countPersons(project.id, top.definition, NOW, top.id)).toBe(3);
    const bob = await personCohorts(project.id, ids.bob, NOW);
    expect(bob.cohorts.map((c) => c.name).sort()).toEqual(['Signups', 'VIP', 'VIP signups']);
    const ana = await personCohorts(project.id, ids.ana, NOW);
    expect(ana.cohorts.map((c) => c.name).sort()).toEqual(['Others', 'Signups']);
  });

  it('una cohorte borrada no suma a nadie y un ciclo guardado igual no cuelga', async () => {
    const { user, project } = await setup();
    const signups = await createCohort(project.id, user.id, { name: 'Signups', definition: did('signup') });
    const a = await createCohort(project.id, user.id, { name: 'A', definition: nested([{ cohortId: signups.id }]) });
    expect(await countPersons(project.id, a.definition, NOW, a.id)).toBe(3);
    await deleteCohort(project.id, signups.id);
    expect(await countPersons(project.id, a.definition, NOW, a.id)).toBe(0);

    // Un ciclo escrito directo en la base (la API lo rechaza) da cero, sin recursión infinita.
    const b = await createCohort(project.id, user.id, { name: 'B', definition: nested([{ cohortId: a.id }]) });
    const loop = (await updateCohort(project.id, a.id, { definition: nested([{ cohortId: b.id }]) }))!;
    expect(await countPersons(project.id, loop.definition, NOW, a.id)).toBe(0);
  });

  it('antes de guardar: rechaza ciclos, cohortes de otro proyecto y demasiados niveles', async () => {
    const one = await setup();
    const other = await setup();
    const x = await createCohort(one.project.id, one.user.id, { name: 'X', definition: did('signup') });
    const y = await createCohort(one.project.id, one.user.id, { name: 'Y', definition: nested([{ cohortId: x.id }]) });
    const foreign = await createCohort(other.project.id, other.user.id, { name: 'Foreign', definition: did('signup') });

    expect(await checkCohortNesting(one.project.id, null, nested([{ cohortId: y.id }]))).toBeNull();
    expect(await checkCohortNesting(one.project.id, x.id, nested([{ cohortId: x.id }]))).toBe('cohort_cycle');
    expect(await checkCohortNesting(one.project.id, x.id, nested([{ cohortId: y.id }]))).toBe('cohort_cycle');
    expect(await checkCohortNesting(one.project.id, null, nested([{ cohortId: foreign.id }]))).toBe('cohort_not_found');
    expect(await checkCohortNesting(one.project.id, null, did('signup'))).toBeNull();
  });

  it('cohortNestingError corta en la misma profundidad que la consulta', () => {
    const refs = new Map<string, CohortDefinition>();
    const chain = Array.from({ length: COHORT_NESTING_MAX_DEPTH + 1 }, (_, i) => `c${i}`);
    chain.forEach((id, i) => refs.set(id, i + 1 < chain.length ? nested([{ cohortId: chain[i + 1] }]) : did('signup')));
    // Guardar una cohorte que apunta a c(n) usa n+1 niveles de abajo.
    expect(cohortNestingError(null, nested([{ cohortId: `c${COHORT_NESTING_MAX_DEPTH - 2}` }]), refs)).toBeNull();
    expect(cohortNestingError(null, nested([{ cohortId: 'c0' }]), refs)).toBe('cohort_too_deep');
    expect(cohortRefIds(cohortDefinitionSchema.parse({ type: 'static' }))).toEqual([]);
  });

  it('el esquema acepta definiciones viejas sin cohortes y limita a 5 por grupo', () => {
    const old = cohortDefinitionSchema.parse({ groups: [{ behaviors: [{ event: 'x' }] }] });
    expect(old.groups?.[0].cohorts).toEqual([]);
    const six = Array.from({ length: 6 }, (_, i) => ({ cohortId: `c${i}` }));
    expect(cohortDefinitionSchema.safeParse({ groups: [{ cohorts: six }] }).success).toBe(false);
  });
});
