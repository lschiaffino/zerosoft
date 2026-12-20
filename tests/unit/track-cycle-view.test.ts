/**
 * Track: el cycle como vista de trabajo. La lista compartida filtrada por cycle (listQuery y listAllIssues con
 * cycleId, nunca otro workspace), la carga por persona, los cycles vecinos y la firma que decide cuándo volver a
 * pedir las métricas. Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { createCycle, createIssue, createProject, listAllIssues, listStatuses } from '@/lib/track-data';
import { runAsTrackViewer } from '@/lib/track-access';
import { cycleAssigneeLoad, cycleMetrics, cycleNeighbours, sortAssigneeLoad } from '@/lib/track-cycle-metrics';
import { cycleListSignature } from '@/lib/track-cycle-view';
import { listQuery } from '@/lib/track-issue-list';
import { EMPTY_FILTERS } from '@/lib/track-filter';
import { workspaceWithMember } from './access-helpers';

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const team = await createProject(w.owner.id, w.team.id, { name: `Team ${label}` });
  const statuses = await listStatuses(team.id);
  const st = (cat: string) => statuses.find((s) => s.category === cat)!.id;
  const first = await createCycle(team.id, { name: 'Sprint 1', startAt: '2026-01-01', endAt: '2026-01-14' });
  const second = await createCycle(team.id, { name: 'Sprint 2', startAt: '2026-01-15', endAt: '2026-01-28' });
  const third = await createCycle(team.id, { name: 'Sprint 3', startAt: '2026-01-29', endAt: '2026-02-11' });
  const issue = (title: string, extra: Record<string, unknown>) => createIssue(team.id, w.owner.id, { title, description: [], ...extra }, { source: 'app' });
  const issues = {
    done: await issue('hecho', { cycleId: second.id, statusId: st('done'), assigneeId: w.owner.id }),
    doing: await issue('en curso', { cycleId: second.id, statusId: st('in_progress'), assigneeId: w.owner.id }),
    todo: await issue('por hacer', { cycleId: second.id, statusId: st('todo'), assigneeId: w.member.id }),
    loose: await issue('sin asignar', { cycleId: second.id, statusId: st('todo') }),
    cancelled: await issue('cancelado', { cycleId: second.id, statusId: st('cancelled'), assigneeId: w.member.id }),
    other: await issue('en otro cycle', { cycleId: first.id, statusId: st('todo') }),
    none: await issue('sin cycle', { statusId: st('todo') }),
  };
  return { w, team, first, second, third, issues };
}

const ids = (r: { rows: Array<{ id: string }> }) => r.rows.map((x) => x.id).sort();

describe('track: el cycle como vista de trabajo', () => {
  it('listQuery lleva el cycle del alcance', () => {
    const q = new URLSearchParams(listQuery({ projectId: 'team-1', cycleId: 'cycle-1' }, EMPTY_FILTERS, 'manual', '2026-01-20'));
    expect(q.get('projectId')).toBe('team-1');
    expect(q.get('cycleId')).toBe('cycle-1');
    expect(new URLSearchParams(listQuery({ projectId: 'team-1' }, EMPTY_FILTERS, 'manual', '2026-01-20')).has('cycleId')).toBe(false);
  });

  it('la lista con cycleId trae solo los issues que el cycle tiene hoy', async () => {
    const { w, team, second, issues } = await setup('cyv-1');
    const rows = await runAsTrackViewer(w.owner.id, () => listAllIssues(w.team.id, w.owner.id, { projectId: team.id, cycleId: second.id }), 'app');
    expect(ids(rows)).toEqual([issues.done.id, issues.doing.id, issues.todo.id, issues.loose.id, issues.cancelled.id].sort());
    expect(rows.total).toBe(5);
  });

  it('el cycle de otro workspace no trae nada', async () => {
    const a = await setup('cyv-2a');
    const b = await setup('cyv-2b');
    const rows = await runAsTrackViewer(b.w.owner.id, () => listAllIssues(b.w.team.id, b.w.owner.id, { cycleId: a.second.id }), 'app');
    expect(rows.rows).toEqual([]);
    expect(rows.total).toBe(0);
  });

  it('carga por persona: sin cancelados, quien más tiene primero y sin asignar al final', async () => {
    const { w, second } = await setup('cyv-3');
    const load = await cycleAssigneeLoad(second.id);
    expect(load.map((r) => [r.id, r.total, r.started, r.done])).toEqual([
      [w.owner.id, 2, 1, 1],
      [w.member.id, 1, 0, 0],
      [null, 1, 0, 0],
    ]);
  });

  it('sortAssigneeLoad: por cantidad, después por nombre, y sin asignar último aunque tenga más', () => {
    const row = (id: string | null, name: string | null, total: number) => ({ id, name, total, started: 0, done: 0 });
    expect(sortAssigneeLoad([row(null, null, 9), row('b', 'Bea', 2), row('a', 'Ana', 2), row('c', 'Cora', 5)]).map((r) => r.id)).toEqual(['c', 'a', 'b', null]);
  });

  it('las métricas traen la carga por persona y los cycles vecinos del team', async () => {
    const { first, second, third } = await setup('cyv-4');
    const mid = await cycleMetrics(second, '2026-01-20');
    expect(mid.previous).toEqual({ id: first.id, name: 'Sprint 1' });
    expect(mid.next).toEqual({ id: third.id, name: 'Sprint 3' });
    expect(mid.byAssignee.reduce((n, r) => n + r.total, 0)).toBe(4);
    // Los cycles del team, del más viejo al más nuevo: el composer y "mover a otro cycle" los ofrecen.
    expect(mid.cycles.map((c) => c.name)).toEqual(['Sprint 1', 'Sprint 2', 'Sprint 3']);
    expect(mid.cycles[1]).toEqual({ id: second.id, name: 'Sprint 2', start_at: second.start_at, end_at: second.end_at });
    const start = await cycleMetrics(first, '2026-01-20');
    expect(start.previous).toBeNull();
    expect(start.next).toEqual({ id: second.id, name: 'Sprint 2' });
    expect((await cycleMetrics(third, '2026-01-20')).next).toBeNull();
  });

  it('cycleNeighbours: el anterior y el siguiente en la lista; un cycle que no está no tiene vecinos', () => {
    const list = ['a', 'b', 'c'].map((id) => ({ id, name: id.toUpperCase(), start_at: '', end_at: '' }));
    expect(cycleNeighbours(list, 'b')).toEqual({ previous: { id: 'a', name: 'A' }, next: { id: 'c', name: 'C' } });
    expect(cycleNeighbours(list, 'a')).toEqual({ previous: null, next: { id: 'b', name: 'B' } });
    expect(cycleNeighbours(list, 'zz')).toEqual({ previous: null, next: null });
  });

  it('los vecinos son del mismo team, no de otro', async () => {
    const a = await setup('cyv-5a');
    await setup('cyv-5b');
    const m = await cycleMetrics(a.third, '2026-01-20');
    expect(m.previous?.id).toBe(a.second.id);
    expect(m.next).toBeNull();
    expect(m.cycles.map((c) => c.id)).toEqual([a.first.id, a.second.id, a.third.id]);
  });

  it('la firma cambia con altas, estado, estimación, asignado o cycle; no con el orden ni con filas sin guardar', () => {
    const base = [
      { id: 'a', status_id: 's1', estimate: null, assignee_id: null, cycle_id: 'c' },
      { id: 'b', status_id: 's2', estimate: 3, assignee_id: 'u', cycle_id: 'c' },
    ];
    const sig = cycleListSignature(base);
    expect(cycleListSignature([base[1], base[0]])).toBe(sig);
    expect(cycleListSignature([...base, { id: 'tmp-1', status_id: 's1', estimate: null, assignee_id: null, cycle_id: 'c' }])).toBe(sig);
    expect(cycleListSignature([...base, { id: 'offline-1', status_id: 's1', estimate: null, assignee_id: null, cycle_id: 'c' }])).toBe(sig);
    expect(cycleListSignature([...base, { id: 'x', status_id: 's1', estimate: null, assignee_id: null, cycle_id: 'c' }])).not.toBe(sig);
    expect(cycleListSignature([base[0]])).not.toBe(sig);
    expect(cycleListSignature([{ ...base[0], status_id: 's2' }, base[1]])).not.toBe(sig);
    expect(cycleListSignature([base[0], { ...base[1], estimate: 5 }])).not.toBe(sig);
    expect(cycleListSignature([base[0], { ...base[1], assignee_id: null }])).not.toBe(sig);
    expect(cycleListSignature([{ ...base[0], cycle_id: null }, base[1]])).not.toBe(sig);
  });
});
