/**
 * My issues › Assigned en orden de foco (como Linear): urgente, con SLA, lo que frena a otros, el cycle en
 * curso, el resto de lo activo, backlog y terminado. La regla sobre un issue, el agrupado de la lista y la
 * misma regla en la base (el orden de las páginas y los totales de cada grupo). Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import { createCycle, createIssue, createIssueRelation, createProject, listAllIssues, listStatuses } from '@/lib/track-data';
import { runAsTrackViewer, setProjectVisibility } from '@/lib/track-access';
import { FOCUS_KEYS, focusKey, focusSql } from '@/lib/track-focus';
import { groupIssues, groupPreset, MY_ISSUE_GROUPS } from '@/lib/track-views';
import { workspaceWithMember } from './access-helpers';

const TODAY = '2026-03-10';
const base = { priority: 'medium', status_category: 'todo' };

describe('track focus: la regla', () => {
  it('cada issue cae en el primer grupo que le corresponde', () => {
    expect(focusKey({ ...base, priority: 'urgent', sla_due_at: '2026-03-11T00:00:00Z', blocking: 1 }, TODAY)).toBe('urgent');
    expect(focusKey({ ...base, sla_due_at: '2026-03-11T00:00:00Z', blocking: 1 }, TODAY)).toBe('sla');
    expect(focusKey({ ...base, blocking: 1, cycle_id: 'c', cycle_start_at: '2026-03-09', cycle_end_at: '2026-03-15' }, TODAY)).toBe('blocking');
    expect(focusKey({ ...base, cycle_id: 'c', cycle_start_at: '2026-03-09', cycle_end_at: '2026-03-15' }, TODAY)).toBe('cycle');
    expect(focusKey({ ...base, status_category: 'in_progress' }, TODAY)).toBe('active');
    expect(focusKey(base, TODAY)).toBe('active');
    expect(focusKey({ ...base, status_category: 'backlog' }, TODAY)).toBe('backlog');
    expect(focusKey({ ...base, status_category: null }, TODAY)).toBe('active');
  });

  it('lo terminado o cancelado va al final aunque sea urgente', () => {
    expect(focusKey({ ...base, priority: 'urgent', status_category: 'done' }, TODAY)).toBe('done');
    expect(focusKey({ ...base, blocking: 1, status_category: 'cancelled' }, TODAY)).toBe('done');
  });

  it('el cycle cuenta solo si está en curso hoy (inicio y fin inclusive)', () => {
    const inCycle = (start: string, end: string) => focusKey({ ...base, cycle_id: 'c', cycle_start_at: start, cycle_end_at: end }, TODAY);
    expect(inCycle('2026-03-10T00:00:00.000Z', '2026-03-10T23:59:59.000Z')).toBe('cycle');
    expect(inCycle('2026-03-11', '2026-03-20')).toBe('active');
    expect(inCycle('2026-03-01', '2026-03-09')).toBe('active');
    // Un backlog que está en el cycle en curso es trabajo del cycle.
    expect(focusKey({ ...base, status_category: 'backlog', cycle_id: 'c', cycle_start_at: '2026-03-01', cycle_end_at: '2026-03-31' }, TODAY)).toBe('cycle');
  });

  it('un día que no es una fecha no entra al SQL', () => {
    expect(focusSql("2026-03-10' OR 1=1 --")).not.toContain('OR 1=1');
    expect(focusSql("2026-03-10' OR 1=1 --")).toContain("date('now')");
    expect(focusSql(TODAY)).toContain("'2026-03-10'");
  });
});

describe('track focus: agrupar la lista', () => {
  const row = (id: string, extra: Record<string, unknown>) => ({
    id,
    project_id: 'p',
    status_id: 's',
    status_name: 'Todo',
    status_color: null,
    status_category: 'todo' as const,
    priority: 'medium' as const,
    assignee_id: null,
    assignee_name: null,
    assignee_email: null,
    cycle_id: null,
    cycle_name: null,
    labels: '[]',
    ...extra,
  });

  it('grupos en el orden de foco, solo los que tienen issues, y adentro el orden de entrada', () => {
    const groups = groupIssues(
      [
        row('a', { status_category: 'backlog' }),
        row('b', {}),
        row('c', { priority: 'urgent' }),
        row('d', { blocking: 1 }),
        row('e', { priority: 'urgent' }),
        row('f', { status_category: 'done' }),
      ],
      'focus',
      { today: TODAY },
    );
    expect(groups.map((g) => [g.key, g.issues.map((i) => i.id)])).toEqual([
      ['urgent', ['c', 'e']],
      ['blocking', ['d']],
      ['active', ['b']],
      ['backlog', ['a']],
      ['done', ['f']],
    ]);
  });

  it('Focus es el primer agrupado de My issues, y crear en "Urgent" deja el issue urgente', () => {
    expect(MY_ISSUE_GROUPS[0]).toBe('focus');
    expect(groupPreset('focus', 'urgent')).toEqual({ priority: 'urgent' });
    expect(groupPreset('focus', 'cycle')).toBeNull();
    expect(groupPreset('focus', 'urgent', { movable: true })).toBeNull();
  });
});

describe('track focus: contra la base', () => {
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

  async function setup(label: string) {
    const w = await workspaceWithMember(label);
    const team = await createProject(w.owner.id, w.team.id, { name: `Web ${label}` });
    const statuses = await listStatuses(team.id);
    const status = (category: string) => statuses.find((s) => s.category === category)!.id;
    const cycle = await createCycle(team.id, { name: 'Cycle 1', startAt: day(-2), endAt: day(5) });
    const mk = (title: string, extra: Record<string, unknown> = {}) =>
      createIssue(team.id, w.owner.id, { title, assigneeId: w.member.id, statusId: status('todo'), ...extra }, { source: 'app' });
    const blocked = await createIssue(team.id, w.owner.id, { title: 'Bloqueado', statusId: status('todo') }, { source: 'app' });
    const issues = {
      backlog: await mk('Backlog', { statusId: status('backlog') }),
      active: await mk('Activo', { priority: 'low' }),
      started: await mk('Empezado', { statusId: status('in_progress'), priority: 'low' }),
      cycle: await mk('Del cycle', { cycleId: cycle.id }),
      blocking: await mk('Frena a otro'),
      sla: await mk('Con SLA', { priority: 'high' }),
      urgent: await mk('Urgente', { priority: 'urgent' }),
      done: await mk('Terminado', { statusId: status('done'), priority: 'urgent' }),
    };
    await createIssueRelation(issues.blocking.id, w.owner.id, blocked.id, 'blocks');
    await getDb()
      .prepare("INSERT OR REPLACE INTO track_issue_slas (issue_id, priority, started_at, risk_at, due_at) VALUES (?, 'high', ?, ?, ?)")
      .run(issues.sla.id, `${day(0)}T00:00:00.000Z`, `${day(1)}T00:00:00.000Z`, `${day(2)}T00:00:00.000Z`);
    return { w, team, issues, blocked, status };
  }
  const list = (s: Awaited<ReturnType<typeof setup>>, userId = s.w.member.id) =>
    runAsTrackViewer(userId, () =>
      listAllIssues(s.w.team.id, s.w.owner.id, { mine: { userId: s.w.member.id, tab: 'assigned' }, groupBy: 'focus', sort: 'updated', today: day(0) }), 'app');

  it('las páginas llegan en orden de foco, lo empezado primero, y la base y la lista dicen lo mismo', async () => {
    const s = await setup('trf-1');
    const res = await list(s);
    const order = res.rows.map((r) => r.title);
    expect(order).toEqual(['Urgente', 'Con SLA', 'Frena a otro', 'Del cycle', 'Empezado', 'Activo', 'Backlog', 'Terminado']);
    expect(res.groupCounts).toEqual({ urgent: 1, sla: 1, blocking: 1, cycle: 1, active: 2, backlog: 1, done: 1 });
    // El mismo grupo calculado sobre las filas que llegaron.
    const groups = groupIssues(res.rows, 'focus', { today: day(0) });
    expect(Object.fromEntries(groups.map((g) => [g.key, g.issues.length]))).toEqual(res.groupCounts);
    expect(groups.map((g) => g.key)).toEqual(FOCUS_KEYS.filter((k) => res.groupCounts?.[k]));
  });

  it('deja de frenar cuando el otro issue se termina', async () => {
    const s = await setup('trf-2');
    await getDb().prepare('UPDATE track_issues SET status_id = ? WHERE id = ?').run(s.status('done'), s.blocked.id);
    const res = await list(s);
    expect(res.groupCounts).toMatchObject({ active: 3 });
    expect(res.groupCounts?.blocking).toBeUndefined();
    expect(res.rows.find((r) => r.id === s.issues.blocking.id)?.blocking).toBe(0);
  });

  it('frenar a un issue de un team privado ajeno no se cuenta', async () => {
    const s = await setup('trf-3');
    const secret = await createProject(s.w.owner.id, s.w.team.id, { name: 'Privado trf-3' });
    await setProjectVisibility(secret.id, 'private', s.w.owner.id);
    const hidden = await createIssue(secret.id, s.w.owner.id, { title: 'Oculto' }, { source: 'app' });
    await getDb().prepare('DELETE FROM track_issue_relations WHERE issue_id = ?').run(s.issues.blocking.id);
    await createIssueRelation(s.issues.blocking.id, s.w.owner.id, hidden.id, 'blocks');
    const res = await list(s);
    expect(res.groupCounts?.blocking).toBeUndefined();
    expect(res.rows.find((r) => r.id === s.issues.blocking.id)?.blocking).toBe(0);
  });
});
