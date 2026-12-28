import { describe, expect, it } from 'vitest';
import { aggregateInsight, MAX_INSIGHT_POINTS, type InsightIssue } from '@/lib/track-planning-core';

function issue(n: number, over: Partial<InsightIssue> = {}): InsightIssue {
  return {
    id: `i${n}`,
    identifier: `WEB-${n}`,
    title: `Issue ${n}`,
    projectId: 'p1',
    projectName: 'Web',
    statusName: 'Done',
    category: 'done',
    priority: 'none',
    assigneeId: null,
    assigneeName: null,
    labels: [],
    planId: null,
    planName: null,
    cycleId: null,
    cycleName: null,
    estimate: null,
    createdAt: '2026-11-01T00:00:00.000Z',
    startedAt: '2026-11-02T00:00:00.000Z',
    completedAt: '2026-11-05T12:00:00.000Z',
    ...over,
  };
}

const q = (measure: string) => ({ measure, slice: 'team', segment: 'none' });

describe('Track Insights: scatter por issue', () => {
  it('cycle time: un punto por issue terminado, en la fecha de cierre, los más recientes primero', () => {
    const r = aggregateInsight(
      [
        issue(1),
        issue(2, { completedAt: '2026-11-10T00:00:00.000Z' }),
        // Sin empezar: no tiene cycle time, no es punto.
        issue(3, { startedAt: null }),
        // Abierto: tampoco.
        issue(4, { category: 'in_progress', completedAt: null }),
      ],
      q('cycle_time'),
    );
    expect(r.points?.map((p) => p.identifier)).toEqual(['WEB-2', 'WEB-1']);
    expect(r.points?.[1]).toMatchObject({ id: 'i1', at: '2026-11-05T12:00:00.000Z', days: 3.5 });
    expect(r.points?.length).toBe(r.issueCount);
  });

  it('antigüedad usa la fecha de alta; time in status el último cambio', () => {
    const now = new Date('2026-11-30T00:00:00.000Z');
    const open = issue(1, { category: 'todo', completedAt: null, createdAt: '2026-11-20T00:00:00.000Z', statusChangedAt: '2026-11-25T00:00:00.000Z' });
    expect(aggregateInsight([open], q('issue_age'), now).points?.[0]).toMatchObject({ at: '2026-11-20T00:00:00.000Z', days: 10 });
    expect(aggregateInsight([open], q('time_in_status'), now).points?.[0]).toMatchObject({ at: '2026-11-25T00:00:00.000Z', days: 5 });
  });

  it('las medidas que no son de tiempo no traen puntos, y hay un tope', () => {
    expect(aggregateInsight([issue(1)], q('count')).points).toBeUndefined();
    const many = Array.from({ length: MAX_INSIGHT_POINTS + 5 }, (_, i) => issue(i));
    const r = aggregateInsight(many, q('lead_time'));
    expect(r.points?.length).toBe(MAX_INSIGHT_POINTS);
    expect(r.issueCount).toBe(MAX_INSIGHT_POINTS + 5);
  });
});
