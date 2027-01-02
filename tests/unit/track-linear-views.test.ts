import { describe, expect, it } from 'vitest';
import { convertLinearFilter, linearCompleted, linearCustomViewToItem, linearDateValue, linearGrouping, linearLayout, linearOrdering, type LinearViewResolver } from '@/lib/track-linear-views';
import { normalizeFilter, NONE_VALUE } from '@/lib/track-filter';

/** Traducción de las vistas guardadas de Linear (custom views) a vistas de Track. */

const resolver = (over: Partial<LinearViewResolver> = {}): LinearViewResolver => ({
  statuses: ({ ids, types, names }) => [...(ids ?? []).map((x) => `st:${x}`), ...(types ?? []).filter((t) => t !== 'triage').map((t) => `type:${t}`), ...(names ?? []).map((n) => `name:${n}`)],
  user: (id) => (id === 'u-gone' ? null : `user:${id}`),
  userByEmail: (email) => `user:${email}`,
  me: 'me-id',
  label: (id) => (id === 'l-gone' ? null : `label:${id}`),
  labelByName: (name) => `label:${name}`,
  plan: (id) => `plan:${id}`,
  cycle: (id) => `cycle:${id}`,
  team: (id) => `team:${id}`,
  ...over,
});

describe('vistas de Linear: filtros', () => {
  it('traduce las condiciones más comunes con AND', () => {
    const out = convertLinearFilter(
      {
        and: [
          { assignee: { id: { in: ['u-1', 'u-2'] } } },
          { state: { type: { nin: ['completed', 'canceled'] } } },
          { labels: { some: { id: { in: ['l-1'] } } } },
          { priority: { lte: 2, neq: 0 } },
          { project: { null: true } },
          { estimate: { gte: 3 } },
          { createdAt: { gt: '-P1W' } },
          { dueDate: { lte: '2026-12-31' } },
          { parent: { null: true } },
          { hasBlockedByRelations: { eq: true } },
          { searchableContent: { contains: 'login' } },
        ],
      },
      resolver(),
    );
    expect(out.dropped).toBe(0);
    expect(out.match).toBe('and');
    expect(out.q).toBe('login');
    expect(out.rules).toEqual([
      { field: 'assignee', op: 'is', values: ['user:u-1', 'user:u-2'] },
      { field: 'status', op: 'is_not', values: ['type:completed', 'type:canceled'] },
      { field: 'label', op: 'is', values: ['label:l-1'] },
      { field: 'priority', op: 'is', values: ['urgent', 'high'] },
      { field: 'project', op: 'empty', values: [] },
      { field: 'estimate', op: 'gte', values: ['3'] },
      { field: 'created', op: 'after', values: ['-7d'] },
      // "Hasta el 31 inclusive" = antes del 1 de enero.
      { field: 'due', op: 'before', values: ['2027-01-01'] },
      { field: 'hierarchy', op: 'is', values: ['top'] },
      { field: 'relation', op: 'is', values: ['blocked'] },
    ]);
    // Las reglas pasan la normalización de las vistas de Track tal cual.
    expect(normalizeFilter({ match: out.match, rules: out.rules }).rules).toEqual(out.rules);
  });

  it('un OR arriba es "alguna"; un OR del mismo campo dentro de un AND se junta en una regla', () => {
    expect(convertLinearFilter({ or: [{ priority: { eq: 1 } }, { cycle: { id: { eq: 'c-1' } } }] }, resolver())).toEqual({
      match: 'or',
      q: '',
      dropped: 0,
      rules: [
        { field: 'priority', op: 'is', values: ['urgent'] },
        { field: 'cycle', op: 'is', values: ['cycle:c-1'] },
      ],
    });
    const merged = convertLinearFilter({ team: { key: { eq: 'ENG' } }, or: [{ assignee: { null: true } }, { assignee: { isMe: { eq: true } } }] }, resolver());
    expect(merged.rules).toEqual([
      { field: 'team', op: 'is', values: ['team:ENG'] },
      { field: 'assignee', op: 'is', values: [NONE_VALUE, 'me-id'] },
    ]);
    expect(merged.dropped).toBe(0);
  });

  it('lo que Track no expresa no se inventa: se cuenta y el resto entra', () => {
    const out = convertLinearFilter(
      {
        and: [
          { cycle: { isActive: { eq: true } } },
          { projectMilestone: { id: { eq: 'pm-1' } } },
          { or: [{ priority: { eq: 1 } }, { assignee: { id: { eq: 'u-1' } } }] },
          { assignee: { id: { in: ['u-1', 'u-gone'] } } },
          { labels: { some: { id: { in: ['l-gone'] } } } },
          { state: { type: { eq: 'triage' } } },
          { priority: { eq: 2 } },
        ],
      },
      resolver(),
    );
    expect(out.rules).toEqual([{ field: 'priority', op: 'is', values: ['high'] }]);
    expect(out.dropped).toBe(6);
  });

  it('"yo" solo vale en una vista personal', () => {
    expect(convertLinearFilter({ assignee: { isMe: { eq: true } } }, resolver({ me: null })).dropped).toBe(1);
    expect(convertLinearFilter({ creator: { isMe: { eq: false } } }, resolver()).rules).toEqual([{ field: 'creator', op: 'is_not', values: ['me-id'] }]);
  });

  it('labels: no incluye ninguno, sin labels, por nombre', () => {
    expect(convertLinearFilter({ labels: { every: { id: { nin: ['l-1'] } } } }, resolver()).rules).toEqual([{ field: 'label', op: 'is_not', values: ['label:l-1'] }]);
    expect(convertLinearFilter({ labels: { none: { name: { eq: 'Bug' } } } }, resolver()).rules).toEqual([{ field: 'label', op: 'is_not', values: ['label:Bug'] }]);
    expect(convertLinearFilter({ labels: { null: true } }, resolver()).rules).toEqual([{ field: 'label', op: 'empty', values: [] }]);
    expect(convertLinearFilter({ labels: { every: { id: { eq: 'l-1' } } } }, resolver()).dropped).toBe(1);
  });

  it('filtros vacíos o rotos dan una vista sin reglas', () => {
    expect(convertLinearFilter(null, resolver())).toEqual({ match: 'and', rules: [], q: '', dropped: 0 });
    expect(convertLinearFilter({}, resolver()).rules).toEqual([]);
    expect(convertLinearFilter({ priority: 'x' }, resolver()).dropped).toBe(1);
  });
});

describe('vistas de Linear: fechas, agrupado, orden', () => {
  it('fechas relativas de Linear (ISO 8601) a las de Track', () => {
    expect(linearDateValue('P2W')).toBe('+14d');
    expect(linearDateValue('-P1M')).toBe('-30d');
    expect(linearDateValue('P1D', -1)).toBe('today');
    expect(linearDateValue('2026-03-01T10:00:00.000Z')).toBe('2026-03-01');
    expect(linearDateValue('2026-03-01', -1)).toBe('2026-02-28');
    expect(linearDateValue('soon')).toBeNull();
  });

  it('una fecha "es" o "no es" un día (Hoy, Ayer, una fecha) pasa a is / is not', () => {
    const out = convertLinearFilter(
      {
        and: [
          { dueDate: { eq: 'P0D' } },
          { createdAt: { eq: '-P1D' } },
          { updatedAt: { neq: '2026-12-31T00:00:00.000Z' } },
        ],
      },
      resolver(),
    );
    expect(out.dropped).toBe(0);
    expect(out.rules).toEqual([
      { field: 'due', op: 'is', values: ['today'] },
      { field: 'created', op: 'is', values: ['-1d'] },
      { field: 'updated', op: 'is_not', values: ['2026-12-31'] },
    ]);
    expect(normalizeFilter({ match: out.match, rules: out.rules }).rules).toEqual(out.rules);
    // Igual en un OR arriba, cada parte una regla.
    expect(convertLinearFilter({ or: [{ dueDate: { eq: 'P0D' } }, { priority: { eq: 1 } }] }, resolver()).rules).toEqual([
      { field: 'due', op: 'is', values: ['today'] },
      { field: 'priority', op: 'is', values: ['urgent'] },
    ]);
  });

  it('lo que una regla de fecha no expresa se cuenta y no se adivina', () => {
    // Track compara un solo día por regla: un OR de días del mismo campo no se junta.
    const merged = convertLinearFilter({ priority: { eq: 1 }, or: [{ dueDate: { eq: 'P0D' } }, { dueDate: { eq: '-P1D' } }] }, resolver());
    expect(merged.rules).toEqual([{ field: 'priority', op: 'is', values: ['urgent'] }]);
    expect(merged.dropped).toBe(1);
    expect(convertLinearFilter({ dueDate: { in: ['P0D', 'P1D'] } }, resolver()).dropped).toBe(1);
    expect(convertLinearFilter({ dueDate: { eq: 'pronto' } }, resolver()).dropped).toBe(1);
  });

  it('agrupado, orden, layout y completados', () => {
    expect(linearGrouping('workflowState', 'team')).toBe('status');
    expect(linearGrouping('project', 'workspace')).toBe('plan');
    expect(linearGrouping('project', 'team')).toBe('none');
    expect(linearGrouping('team', 'workspace')).toBe('project');
    expect(linearOrdering('createdAt')).toBe('newest');
    expect(linearOrdering('somethingNew')).toBe('priority');
    expect(linearLayout('board')).toBe('board');
    expect(linearLayout('timeline')).toBe('gantt');
    expect(linearLayout('spreadsheet')).toBe('list');
    expect(linearCompleted('all')).toBe('all');
    expect(linearCompleted('none')).toBe('none');
    expect(linearCompleted('pastWeek')).toBe('week');
  });

  it('solo las vistas de issues', () => {
    const ext = (t: { name?: string }) => `name:${(t.name ?? '').toLowerCase()}`;
    expect(linearCustomViewToItem({ id: 'v', name: 'Roadmap', modelName: 'Project' }, ext)).toBeNull();
    expect(linearCustomViewToItem({ id: 'v', name: 'Bugs', modelName: 'Issue', team: { name: 'Eng' }, shared: true, filterData: { a: 1 } }, ext)).toMatchObject({
      extId: 'v',
      teamExtId: 'name:eng',
      shared: true,
      filterData: { a: 1 },
    });
  });
});
