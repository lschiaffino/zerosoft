import { describe, expect, it } from 'vitest';
import {
  escapeLike,
  groupDropTarget,
  groupIssues,
  groupPreset,
  parseGroupOrder,
  issueOrderBy,
  parseIssueGroup,
  parseIssueSort,
  STATUS_NAME_KEY,
} from '@/lib/track-views';

const issue = (over: Record<string, unknown>) =>
  ({
    id: crypto.randomUUID(),
    project_id: 'p1',
    status_id: null,
    status_name: null,
    status_color: null,
    status_category: null,
    priority: 'medium',
    assignee_id: null,
    assignee_name: null,
    assignee_email: null,
    cycle_id: null,
    cycle_name: null,
    labels: '[]',
    ...over,
  }) as Parameters<typeof groupIssues>[0][number];

describe('track-views', () => {
  it('escapeLike escapa comodines y la barra', () => {
    expect(escapeLike('100%_a\\b')).toBe('100\\%\\_a\\\\b');
  });

  it('parsea orden y agrupado con valores por defecto', () => {
    expect(parseIssueSort('due')).toBe('due');
    expect(parseIssueSort('drop table')).toBe('newest');
    expect(parseIssueGroup('label')).toBe('label');
    expect(parseIssueGroup('x')).toBe('none');
    expect(parseIssueGroup('none', ['status', 'priority'])).toBe('status');
    expect(issueOrderBy('due')).toMatch(/^i\.due_date IS NULL, i\.due_date ASC/);
  });

  it('por release: los releases sin publicar son grupos aunque estén vacíos y "Sin release" está siempre al final', () => {
    const releases = [
      { id: 'r1', name: 'Spring', version: '1.0', status: 'planned' },
      { id: 'r2', name: 'Summer', version: null, status: 'in_progress' },
      { id: 'r3', name: 'Winter', version: '0.9', status: 'released' },
    ];
    const list = [issue({ release_id: 'r1', release_name: 'Spring', release_version: '1.0' })];
    const withEmpty = groupIssues(list, 'release', { releases, includeEmpty: true });
    expect(withEmpty.map((g) => [g.key, g.name, g.issues.length])).toEqual([
      ['r1', 'Spring 1.0', 1],
      ['r2', 'Summer', 0],
      ['', '', 0],
    ]);
    // Uno publicado aparece solo si tiene issues.
    const shipped = groupIssues([issue({ release_id: 'r3', release_name: 'Winter', release_version: '0.9' })], 'release', { releases, includeEmpty: true });
    expect(shipped.map((g) => g.key)).toEqual(['r1', 'r2', 'r3', '']);
    // Sin "grupos vacíos" (la lista por defecto), solo los que tienen issues.
    expect(groupIssues(list, 'release', { releases }).map((g) => g.key)).toEqual(['r1']);
    // Varios teams: el team al lado; y las versiones en orden numérico.
    const teams = [
      { id: 'a', name: '2.0', status: 'planned', team: 'Web' },
      { id: 'b', name: '2.0', status: 'planned', team: 'Mobile' },
      { id: 'c', name: 'v1.10', status: 'planned', team: 'Web' },
      { id: 'd', name: 'v1.9', status: 'planned', team: 'Web' },
    ];
    expect(groupIssues([], 'release', { releases: teams, includeEmpty: true }).map((g) => g.name)).toEqual(['2.0 · Mobile', '2.0 · Web', 'v1.9 · Web', 'v1.10 · Web', '']);
  });

  it('agrupa por prioridad en orden y deja "sin valor" al final', () => {
    const list = [issue({ priority: 'low' }), issue({ priority: 'urgent' }), issue({ priority: 'low' })];
    const groups = groupIssues(list, 'priority');
    expect(groups.map((g) => [g.key, g.issues.length])).toEqual([
      ['urgent', 1],
      ['low', 2],
    ]);
    expect(groupIssues(list, 'priority', { includeEmpty: true }).map((g) => g.key)).toEqual([
      'urgent',
      'high',
      'medium',
      'low',
      'none',
    ]);

    const byAssignee = groupIssues(
      [issue({}), issue({ assignee_id: 'u2', assignee_name: 'Zoe' }), issue({ assignee_id: 'u1', assignee_name: 'Ana' })],
      'assignee',
    );
    expect(byAssignee.map((g) => g.key)).toEqual(['u1', 'u2', '']);
  });

  it('por label un issue aparece en cada label; sin labels va a su grupo', () => {
    const labels = JSON.stringify([
      { id: 'l1', name: 'bug', color: '#f00' },
      { id: 'l2', name: 'api', color: '#00f' },
    ]);
    const groups = groupIssues([issue({ labels }), issue({})], 'label');
    expect(groups.map((g) => [g.name, g.issues.length])).toEqual([
      ['api', 1],
      ['bug', 1],
      ['', 1],
    ]);
  });

  it('por status sigue el orden del proyecto o junta por nombre entre proyectos', () => {
    const statuses = [
      { id: 's1', name: 'Todo', color: '#000', category: 'todo' },
      { id: 's2', name: 'Done', color: '#000', category: 'done' },
    ];
    const list = [issue({ status_id: 's2', status_name: 'Done', status_category: 'done' })];
    expect(groupIssues(list, 'status', { statuses, includeEmpty: true }).map((g) => g.key)).toEqual(['s1', 's2']);

    const cross = groupIssues(
      [
        issue({ status_id: 'a2', status_name: 'Done', status_category: 'done' }),
        issue({ status_id: 'a1', status_name: 'Todo', status_category: 'todo' }),
        issue({ status_id: 'b1', status_name: 'Todo', status_category: 'todo', project_id: 'p2' }),
      ],
      'status',
      { statusByName: true },
    );
    expect(cross.map((g) => [g.key, g.issues.length])).toEqual([
      [`${STATUS_NAME_KEY}todo`, 2],
      [`${STATUS_NAME_KEY}done`, 1],
    ]);
  });

  it('groupPreset da el valor asignable de cada grupo', () => {
    expect(groupPreset('status', 's1')).toEqual({ statusId: 's1' });
    // Varios teams: el grupo por nombre lleva el nombre (el alta elige el status de ese team); arrastrar no.
    expect(groupPreset('status', `${STATUS_NAME_KEY}Todo`)).toEqual({ statusName: 'Todo' });
    expect(groupPreset('status', `${STATUS_NAME_KEY}Todo`, { movable: true })).toBeNull();
    expect(groupPreset('priority', 'high')).toEqual({ priority: 'high' });
    expect(groupPreset('assignee', '')).toEqual({ assigneeId: null });
    expect(groupPreset('cycle', 'c1')).toEqual({ cycleId: 'c1' });
    expect(groupPreset('cycle', 'c1', { movable: true })).toBeNull();
    expect(groupPreset('label', 'l1')).toBeNull();
  });

  it('agrupa el tablero por issue padre: una columna por padre, en orden de identificador, y "sin padre" al final', () => {
    const groups = groupIssues(
      [
        issue({ id: 'a', parent_id: 'p10', parent_identifier: 'ENG-10', parent_title: 'Sync' }),
        issue({ id: 'b', parent_id: null }),
        issue({ id: 'c', parent_id: 'p2', parent_identifier: 'ENG-2', parent_title: 'Import' }),
        issue({ id: 'd', parent_id: 'p10', parent_identifier: 'ENG-10', parent_title: 'Sync' }),
        // Padre de un team privado: llega sin identificador ni título, pero es su propia columna.
        issue({ id: 'e', parent_id: 'hidden' }),
      ],
      'parent',
    );
    expect(groups.map((g) => [g.key, g.name, g.issues.map((i) => i.id)])).toEqual([
      ['hidden', '', ['e']],
      ['p2', 'ENG-2 Import', ['c']],
      ['p10', 'ENG-10 Sync', ['a', 'd']],
      ['', '', ['b']],
    ]);
  });

  it('el padre se asigna al crear y al soltar en su columna; "sin padre" lo saca', () => {
    expect(groupPreset('parent', 'p1')).toEqual({ parentId: 'p1' });
    expect(groupPreset('parent', 'p1', { movable: true })).toEqual({ parentId: 'p1' });
    expect(groupPreset('parent', '')).toEqual({ parentId: null });
    expect(groupDropTarget('parent', 'p1')).toBe('parent:p1');
    expect(groupDropTarget('parent', '')).toBe('parent:none');
  });

  it('el orden guardado de columnas por padre sobrevive al parseo', () => {
    expect(parseGroupOrder({ parent: ['p2', 'p1'], bogus: ['x'] })).toEqual({ parent: ['p2', 'p1'] });
  });
});
