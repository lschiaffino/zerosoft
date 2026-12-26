import { describe, expect, it } from 'vitest';
import { issueCopyDefaults } from '@/components/track/issueCopy';
import { subIssueCopyPayload } from '@/lib/track-issue-copy';
import { buildIssueActions } from '@/components/track/trackCommands';
import type { TrackIssueWithStatus } from '@/lib/track-data';

const issue = (over: Partial<TrackIssueWithStatus> = {}): TrackIssueWithStatus =>
  ({
    id: 'i1',
    project_id: 'p1',
    identifier: 'MOB-12',
    title: 'Export invoices to CSV',
    description: JSON.stringify([
      { type: 'text', text: 'Steps:' },
      { type: 'text', text: '1. Open **Billing**' },
    ]),
    status_id: 's1',
    status_name: 'Todo',
    status_color: '#000',
    status_category: 'todo',
    priority: 'high',
    assignee_id: 'u2',
    labels: JSON.stringify([{ id: 'l1', name: 'Bug', color: '#c00' }, { nope: true }]),
    plan_id: 'pl1',
    plan_name: 'Billing v2',
    cycle_id: 'c1',
    estimate: 3,
    due_date: '2026-12-30',
    parent_id: 'i0',
    triage: 0,
    child_count: 2,
    ...over,
  }) as TrackIssueWithStatus;

describe('Make a copy: con qué abre el composer', () => {
  it('lleva título, descripción y lo que describe el trabajo', () => {
    const d = issueCopyDefaults(issue());
    expect(d).toMatchObject({
      projectId: 'p1',
      title: 'Export invoices to CSV',
      description: 'Steps:\n1. Open **Billing**',
      statusId: 's1',
      priority: 'high',
      assigneeId: 'u2',
      labels: [{ id: 'l1', name: 'Bug', color: '#c00' }],
      planId: 'pl1',
      planName: 'Billing v2',
      estimate: 3,
      prefilled: true,
    });
  });

  it('no lleva lo propio del original: padre, fecha, cycle', () => {
    const d = issueCopyDefaults(issue());
    expect(d.parentId).toBeUndefined();
    expect(d.dueDate).toBeUndefined();
    expect(d.cycleId).toBeUndefined();
  });

  it('el estado se copia solo si no arrancó; en curso, terminado o en triage empieza de cero', () => {
    expect(issueCopyDefaults(issue({ status_category: 'backlog' })).statusId).toBe('s1');
    for (const c of ['in_progress', 'done', 'cancelled'] as const) {
      expect(issueCopyDefaults(issue({ status_category: c })).statusId).toBeUndefined();
    }
    expect(issueCopyDefaults(issue({ triage: 1 })).statusId).toBeUndefined();
  });

  it('sin asignado queda sin asignado (null, no el valor por defecto de la vista) y aguanta datos rotos', () => {
    const d = issueCopyDefaults(issue({ assignee_id: null, labels: 'x', description: 'texto suelto', plan_id: null, estimate: null }));
    expect(d.assigneeId).toBeNull();
    expect(d.labels).toEqual([]);
    expect(d.description).toBe('texto suelto');
    expect(d.planId).toBeNull();
    expect(d.estimate).toBeNull();
  });
});

describe('Make a copy en ⌘K', () => {
  const data = { statuses: [], members: [], labels: [], cycles: [], milestones: [], priorities: [], meId: 'me', today: '2026-12-24' };
  const t = (k: string) => k;
  const build = (handlers: Record<string, unknown>, targets: TrackIssueWithStatus[]) =>
    buildIssueActions(targets, data as never, { apply: () => undefined, ...handlers } as never, t as never, (iso) => iso);

  it('aparece con un solo issue y con quien sabe copiar; corre con ese issue', () => {
    let got: string | null = null;
    const one = issue();
    const action = build({ makeCopy: (i: TrackIssueWithStatus) => (got = i.id) }, [one]).find((a) => a.id === 'make-copy');
    expect(action?.label).toBe('makeCopy');
    action?.run?.();
    expect(got).toBe('i1');
    expect(build({}, [one]).some((a) => a.id === 'make-copy')).toBe(false);
    expect(build({ makeCopy: () => undefined }, [one, issue({ id: 'i2' })]).some((a) => a.id === 'make-copy')).toBe(false);
  });
});

describe('Make a copy con sub-issues', () => {
  it('el composer ofrece copiarlos solo si el original tiene', () => {
    expect(issueCopyDefaults(issue({ child_count: 2 })).copySubIssues).toEqual({ from: 'i1', count: 2 });
    expect(issueCopyDefaults(issue({ child_count: 0 })).copySubIssues).toBeUndefined();
  });

  it('cada sub-issue va debajo de la copia, en su project y cycle, sin fechas', () => {
    const parent = { id: 'copy', project_id: 'p1', plan_id: 'pl9', cycle_id: 'c9', triage: 0 };
    const p = subIssueCopyPayload(issue({ id: 'k1', title: 'Write the test', estimate: 2 }), parent);
    expect(p).toMatchObject({
      title: 'Write the test',
      priority: 'high',
      estimate: 2,
      labels: [{ id: 'l1' }],
      assigneeId: 'u2',
      statusId: 's1',
      parentId: 'copy',
      planId: 'pl9',
      cycleId: 'c9',
    });
    expect(p.description).toEqual([
      { type: 'text', text: 'Steps:' },
      { type: 'text', text: '1. Open **Billing**' },
    ]);
    expect(p.dueDate).toBeUndefined();
    expect(p.startDate).toBeUndefined();
  });

  it('un sub-issue empezado, terminado o de otro team empieza en el estado inicial; con el padre en triage, sin cycle', () => {
    const parent = { id: 'copy', project_id: 'p1', plan_id: null, cycle_id: 'c9', triage: 0 };
    expect(subIssueCopyPayload(issue({ status_category: 'done' }), parent).statusId).toBeUndefined();
    expect(subIssueCopyPayload(issue({ status_category: 'in_progress' }), parent).statusId).toBeUndefined();
    expect(subIssueCopyPayload(issue({ project_id: 'p2' }), parent).statusId).toBeUndefined();
    expect(subIssueCopyPayload(issue(), { ...parent, triage: 1 }).cycleId).toBeNull();
    expect(subIssueCopyPayload(issue({ description: 'suelto', labels: 'x' }), parent)).toMatchObject({ description: [{ type: 'text', text: 'suelto' }], labels: [] });
  });
});
