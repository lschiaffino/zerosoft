import { beforeAll, describe, expect, it } from 'vitest';
import { upsertUser } from '@/lib/db';
import { createProject, type ProjectRow } from '@/lib/analytics/projects';
import { storeEvents } from '@/lib/analytics/ingest';
import { QueryError, runTrends } from '@/lib/analytics/query';
import { publicResult } from '@/lib/analytics/share-view';
import { listPersons, personIdByDistinctId } from '@/lib/analytics/persons';
import { personsCsv } from '@/lib/analytics/persons-csv';
import { cohortDefinitionSchema, insightQuerySchema, type TrendsQuery } from '@/lib/analytics/types';
import { createCohort } from '@/lib/analytics/records';

/**
 * Quiénes están detrás de un punto de una tendencia: la misma serie (evento,
 * filtros, apertura) acotada a una cubeta o a todo el rango.
 */
describe('pulse: personas detrás de un punto de una tendencia', () => {
  let project: ProjectRow;
  // Mediodía UTC de hace dos días y de ayer: cubetas de día fijas en UTC.
  const today = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
  const dayA = today - 2 * 86_400_000 + 12 * 3_600_000;
  const dayB = today - 86_400_000 + 12 * 3_600_000;
  const iso = (ts: number) => new Date(ts).toISOString().slice(0, 10);
  const ev = (event: string, distinctId: string, ts: number, properties: Record<string, unknown> = {}) => ({ event, distinctId, properties, ts, uuid: null, set: null, setOnce: null });

  beforeAll(async () => {
    await upsertUser({ id: 'drill-owner', email: 'drill-owner@test.local', name: 'Owner' });
    project = await createProject('drill-owner', 'drill-owner', 'Drill');
    await storeEvents(
      project,
      [
        ev('signup', 'ana', dayA, { plan: 'pro' }),
        ev('signup', 'ana', dayA + 60_000, { plan: 'pro' }),
        ev('signup', 'bob', dayA, { plan: 'free' }),
        ev('signup', 'carla', dayB, { plan: 'pro' }),
        ev('signup', 'dan', dayB),
        ev('pageview', 'eve', dayB),
      ],
      null,
    );
  });

  const query = (extra: Record<string, unknown> = {}) =>
    insightQuerySchema.parse({ kind: 'trends', series: [{ event: 'signup' }], dateRange: { from: '-7d' }, ...extra }) as TrendsQuery;
  const ids = async (q: TrendsQuery) => (await runTrends(project, q)).drillPersons ?? [];

  it('el resultado lleva la posición de su serie; una fórmula no', async () => {
    const r = await runTrends(project, query({ series: [{ event: 'signup' }, { event: 'pageview' }] }));
    expect(r.series.map((s) => s.index)).toEqual([0, 1]);
    const f = await runTrends(project, query({ series: [{ event: 'signup' }, { event: 'pageview' }], formula: 'A + B' }));
    expect(f.series[0].index).toBeUndefined();
  });

  it('por cubeta: solo quienes tuvieron el evento ese día, los de más eventos primero', async () => {
    const a = await ids(query({ drill: { series: 0, bucket: iso(dayA), value: null } }));
    expect(a).toHaveLength(2);
    const b = await ids(query({ drill: { series: 0, bucket: iso(dayB), value: null } }));
    expect(b).toHaveLength(2);
    expect(a.some((x) => b.includes(x))).toBe(false);
    // Todo el rango: los cuatro de signup, no quien solo tuvo pageview.
    const all = await ids(query({ drill: { series: 0, bucket: null, value: null } }));
    expect(all.sort()).toEqual([...a, ...b].sort());
    // Sin eventos ese día: lista vacía.
    expect(await ids(query({ drill: { series: 0, bucket: iso(today - 5 * 86_400_000), value: null } }))).toEqual([]);
  });

  it('los de más eventos primero, y la lista de personas respeta ese orden', async () => {
    const ana = await personIdByDistinctId(project.id, 'ana');
    const bob = await personIdByDistinctId(project.id, 'bob');
    const a = await ids(query({ drill: { series: 0, bucket: iso(dayA), value: null } }));
    expect(a).toEqual([ana, bob]);
    const listed = await listPersons(project.id, { ids: a });
    expect(listed.persons.map((x) => x.id)).toEqual(a);
    const reversed = await listPersons(project.id, { ids: [...a].reverse() });
    expect(reversed.persons.map((x) => x.id)).toEqual([bob, ana]);
  });

  it('la otra serie y los filtros de la serie mandan', async () => {
    const pv = await ids(query({ series: [{ event: 'signup' }, { event: 'pageview' }], drill: { series: 1, bucket: null, value: null } }));
    expect(pv).toHaveLength(1);
    const filtered = await ids(query({ filters: [{ key: 'plan', op: 'eq', value: 'pro' }], drill: { series: 0, bucket: null, value: null } }));
    expect(filtered).toHaveLength(2);
  });

  it('con apertura: el valor elegido, y (none) para quienes no tienen la propiedad', async () => {
    const bd = { breakdown: { key: 'plan', type: 'event' } };
    const r = await runTrends(project, query(bd));
    expect(r.series.map((s) => s.breakdownValue).sort()).toEqual(['(none)', 'free', 'pro']);
    expect(await ids(query({ ...bd, drill: { series: 0, bucket: null, value: 'pro' } }))).toHaveLength(2);
    expect(await ids(query({ ...bd, drill: { series: 0, bucket: iso(dayA), value: 'pro' } }))).toHaveLength(1);
    expect(await ids(query({ ...bd, drill: { series: 0, bucket: null, value: '(none)' } }))).toHaveLength(1);
  });

  it('con apertura por cohorte: el valor es el nombre de la cohorte', async () => {
    const c = await createCohort(project.id, 'drill-owner', { name: 'Pro people', definition: cohortDefinitionSchema.parse({ behavior: { event: 'signup', days: 30 } }) });
    const q = query({ breakdownCohorts: [c.id], drill: { series: 0, bucket: null, value: 'Pro people' } });
    expect(await ids(q)).toHaveLength(4);
    await expect(runTrends(project, query({ breakdownCohorts: [c.id], drill: { series: 0, bucket: null, value: 'Otra' } }))).rejects.toBeInstanceOf(QueryError);
  });

  it('no aplica a grupos, activos en una ventana, "otros" ni a una serie que no existe', async () => {
    await expect(runTrends(project, query({ series: [{ event: 'signup', math: 'wau' }], drill: { series: 0, bucket: null, value: null } }))).rejects.toThrow('drill_unsupported');
    await expect(runTrends(project, query({ series: [{ event: 'signup', math: 'unique_group', groupType: 'company' }], drill: { series: 0, bucket: null, value: null } }))).rejects.toThrow('drill_unsupported');
    await expect(runTrends(project, query({ breakdown: { key: 'plan', type: 'event' }, drill: { series: 0, bucket: null, value: '$other' } }))).rejects.toThrow('drill_unsupported');
    await expect(runTrends(project, query({ drill: { series: 3, bucket: null, value: null } }))).rejects.toThrow('invalid_drill');
  });

  it('el esquema acepta el pedido y los links públicos no llevan la lista', async () => {
    expect(insightQuerySchema.safeParse({ kind: 'trends', series: [{ event: 'x' }], drill: { series: 5, bucket: null } }).success).toBe(false);
    const r = await runTrends(project, query({ drill: { series: 0, bucket: null, value: null } }));
    expect(r.drillPersons?.length).toBe(4);
    const pub = publicResult(r);
    expect(pub.kind === 'trends' && pub.drillPersons).toBeFalsy();
  });
});

describe('pulse: CSV de una lista de personas', () => {
  it('encabezado, comillas, fórmulas neutralizadas y propiedades en JSON', () => {
    const csv = personsCsv([
      { id: 'p1', distinctIds: ['ana', 'a-2'], properties: { email: 'ana@acme.test', plan: 'pro, team' }, isIdentified: true, createdAt: 0, lastSeen: 86_400_000 },
      { id: 'p2', distinctIds: ['=cmd'], properties: {}, isIdentified: false, createdAt: 0, lastSeen: 0 },
    ]);
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe('person_id,name,email,distinct_ids,identified,first_seen,last_seen,properties');
    expect(lines[1]).toBe('p1,ana@acme.test,ana@acme.test,ana a-2,true,1970-01-01T00:00:00.000Z,1970-01-02T00:00:00.000Z,"{""email"":""ana@acme.test"",""plan"":""pro, team""}"');
    expect(lines[2].startsWith("p2,'=cmd,,'=cmd,false")).toBe(true);
  });
});
