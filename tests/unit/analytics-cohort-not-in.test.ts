import { beforeAll, describe, expect, it } from 'vitest';
import { upsertUser } from '@/lib/db';
import { createProject, type ProjectRow } from '@/lib/analytics/projects';
import { storeEvents } from '@/lib/analytics/ingest';
import { createCohort } from '@/lib/analytics/records';
import { applyDashboard, EMPTY_DASHBOARD_SETTINGS } from '@/lib/analytics/dashboard-core';
import { runFunnel, runLifecycle, runRetention, runStickiness, runTrends } from '@/lib/analytics/query';
import { insightQuerySchema, type InsightQuery } from '@/lib/analytics/types';

/** Pulse: filtrar un insight a la gente que NO está en una cohorte (el "not in" de PostHog). */
describe('pulse: cohorte "fuera de" en los insights', () => {
  let project: ProjectRow;
  let cohortId: string;
  const now = Date.now();
  const H = 3_600_000;
  const ev = (event: string, distinctId: string, ago: number) => ({ event, distinctId, properties: {}, ts: now - ago, uuid: null, set: null, setOnce: null });

  beforeAll(async () => {
    await upsertUser({ id: 'cn-owner', email: 'cn-owner@test.local', name: 'Owner' });
    project = await createProject('cn-owner', 'cn-owner', 'Cohort not in');
    // a y b se registraron (la cohorte); c, d y e solo miraron páginas. Cada uno mira dos páginas, una compra solo a y c.
    await storeEvents(
      project,
      [
        ...['a', 'b', 'c', 'd', 'e'].flatMap((id) => [ev('$pageview', id, 3 * H), ev('$pageview', id, 2 * H)]),
        ev('signed_up', 'a', 4 * H),
        ev('signed_up', 'b', 4 * H),
        ev('purchase', 'a', H),
        ev('purchase', 'c', H),
      ],
      null,
    );
    const c = await createCohort(project.id, 'cn-owner', { name: 'Signed up', definition: { properties: [], behavior: { event: 'signed_up', days: 30, minCount: 1 } } });
    cohortId = c.id;
  });

  const parse = (q: Record<string, unknown>) => insightQuerySchema.parse(q) as never;

  it('el esquema acepta cohortNegate y por defecto no lo agrega', () => {
    const q = insightQuerySchema.parse({ kind: 'trends', series: [{ event: '$pageview' }], cohortId: 'x', cohortNegate: true });
    expect(q).toMatchObject({ cohortId: 'x', cohortNegate: true });
    expect(insightQuerySchema.parse({ kind: 'trends', series: [{ event: '$pageview' }] })).not.toHaveProperty('cohortNegate');
    expect(insightQuerySchema.safeParse({ kind: 'trends', series: [{ event: '$pageview' }], cohortNegate: 'yes' }).success).toBe(false);
  });

  it('tendencias: en la cohorte, fuera de ella y todos suman lo mismo', async () => {
    const base = { kind: 'trends', series: [{ event: '$pageview', math: 'unique' }], dateRange: { from: '-7d' } };
    const all = (await runTrends(project, parse(base))).series[0].total;
    const inside = (await runTrends(project, parse({ ...base, cohortId }))).series[0].total;
    const outside = (await runTrends(project, parse({ ...base, cohortId, cohortNegate: true }))).series[0].total;
    expect(inside).toBe(2);
    expect(outside).toBe(3);
    expect(all).toBe(inside + outside);
  });

  it('negar sin cohorte no filtra nada', async () => {
    const base = { kind: 'trends', series: [{ event: '$pageview' }], dateRange: { from: '-7d' } };
    expect((await runTrends(project, parse({ ...base, cohortNegate: true }))).series[0].total).toBe(10);
  });

  it('embudo, stickiness, lifecycle y retención también excluyen la cohorte', async () => {
    const funnel = await runFunnel(project, parse({ kind: 'funnel', steps: [{ event: '$pageview' }, { event: 'purchase' }], dateRange: { from: '-7d' }, cohortId, cohortNegate: true }));
    expect(funnel.steps.map((s) => s.count)).toEqual([3, 1]);
    const inFunnel = await runFunnel(project, parse({ kind: 'funnel', steps: [{ event: '$pageview' }, { event: 'purchase' }], dateRange: { from: '-7d' }, cohortId }));
    expect(inFunnel.steps.map((s) => s.count)).toEqual([2, 1]);

    const sticky = await runStickiness(project, parse({ kind: 'stickiness', series: [{ event: '$pageview' }], dateRange: { from: '-7d' }, cohortId, cohortNegate: true }));
    expect(sticky.series[0].data.reduce((n, x) => n + x, 0)).toBe(3);

    const life = await runLifecycle(project, parse({ kind: 'lifecycle', event: '$pageview', dateRange: { from: '-7d' }, cohortId, cohortNegate: true }));
    const lifeIn = await runLifecycle(project, parse({ kind: 'lifecycle', event: '$pageview', dateRange: { from: '-7d' }, cohortId }));
    const newOf = (r: typeof life) => r.new.reduce((n, x) => n + x, 0);
    expect(newOf(life)).toBe(3);
    expect(newOf(lifeIn)).toBe(2);

    const ret = await runRetention(project, parse({ kind: 'retention', period: 'day', periods: 2, cohortId, cohortNegate: true }));
    expect(ret.cohorts.reduce((n, c) => n + c.size, 0)).toBe(3);
  });

  it('la cohorte del tablero reemplaza la del insight y no hereda el "fuera de"', () => {
    const q = insightQuerySchema.parse({ kind: 'trends', series: [{ event: '$pageview' }], cohortId: 'mine', cohortNegate: true }) as InsightQuery;
    const out = applyDashboard(q, { ...EMPTY_DASHBOARD_SETTINGS, cohortId: 'board' });
    expect(out).toMatchObject({ cohortId: 'board', cohortNegate: false });
    // Sin cohorte en el tablero, el insight queda como estaba.
    expect(applyDashboard(q, EMPTY_DASHBOARD_SETTINGS)).toMatchObject({ cohortId: 'mine', cohortNegate: true });
  });
});
