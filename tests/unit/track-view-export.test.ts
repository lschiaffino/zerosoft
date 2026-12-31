import { describe, expect, it } from 'vitest';
import { parseCsv } from '@/lib/csv-parse';
import { EXPORT_COLUMNS } from '@/lib/track-import-map';
import { descriptionText, fetchViewIssues, viewCsv, viewCsvFilename, viewExportOrder, type ViewExportIssue } from '@/lib/track-view-export';

let n = 0;
const issue = (over: Partial<ViewExportIssue>) =>
  ({
    id: `i${++n}`,
    identifier: `ENG-${n}`,
    title: `Issue ${n}`,
    description: '',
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
    estimate: null,
    due_date: null,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-02T10:00:00Z',
    ...over,
  }) as ViewExportIssue;

const ids = (rows: ViewExportIssue[]) => rows.map((r) => r.identifier);

describe('viewExportOrder', () => {
  const statuses = [
    { id: 'todo', name: 'Todo', color: '#888', category: 'todo', position: 1 },
    { id: 'doing', name: 'In Progress', color: '#fa0', category: 'in_progress', position: 2 },
    { id: 'done', name: 'Done', color: '#0a0', category: 'done', position: 3 },
  ];
  const ctx = { statuses: statuses as never };
  const a = issue({ identifier: 'A', status_id: 'done' });
  const b = issue({ identifier: 'B', status_id: 'todo' });
  const c = issue({ identifier: 'C', status_id: 'doing' });
  const d = issue({ identifier: 'D', status_id: 'todo' });
  // Orden del servidor (el sort de la vista): A, B, C, D.
  const rows = [a, b, c, d];

  it('without grouping keeps the view sort', () => {
    expect(ids(viewExportOrder(rows, { groupBy: 'none' }))).toEqual(['A', 'B', 'C', 'D']);
  });

  it('groups like the list: each status in its place, the sort inside', () => {
    expect(ids(viewExportOrder(rows, { groupBy: 'status', ctx }))).toEqual(['B', 'D', 'C', 'A']);
  });

  it('follows the custom group order dragged in the view', () => {
    expect(ids(viewExportOrder(rows, { groupBy: 'status', ctx, groupOrder: ['done', 'todo', 'doing'] }))).toEqual(['A', 'B', 'D', 'C']);
  });

  it('sub-groups go inside their group, without repeating an issue', () => {
    const hi = issue({ identifier: 'H', status_id: 'todo', priority: 'high' });
    const lo = issue({ identifier: 'L', status_id: 'todo', priority: 'low' });
    const out = viewExportOrder([lo, hi, c], { groupBy: 'status', subGroupBy: 'priority', ctx });
    expect(ids(out)).toEqual(['H', 'L', 'C']);
    expect(new Set(ids(out)).size).toBe(out.length);
  });
});

describe('viewCsv', () => {
  it('uses the workspace export columns and reads back with the CSV parser', () => {
    const row = issue({
      identifier: 'ENG-7',
      title: 'Fix "login", now',
      description: JSON.stringify([{ text: 'line one' }, { text: 'line two' }]),
      status_name: 'Todo',
      priority: 'high',
      assignee_email: 'ana@example.com',
      labels: JSON.stringify([{ id: 'l1', name: 'Bug', color: '#f00' }, { id: 'l2', name: 'Web', color: '#00f' }]),
      estimate: 3,
      cycle_name: 'Cycle 4',
      due_date: '2027-01-10',
      project_id: 'p1',
    });
    const csv = viewCsv([row], (id) => (id === 'p1' ? 'Engineering' : ''));
    const parsed = parseCsv(csv);
    expect(parsed[0]).toEqual([...EXPORT_COLUMNS]);
    const cells = Object.fromEntries(EXPORT_COLUMNS.map((h, i) => [h, parsed[1][i]]));
    expect(cells).toMatchObject({
      ID: 'ENG-7',
      Title: 'Fix "login", now',
      Description: 'line one\nline two',
      Status: 'Todo',
      Priority: 'high',
      Assignee: 'ana@example.com',
      Labels: 'Bug, Web',
      Estimate: '3',
      Cycle: 'Cycle 4',
      'Due date': '2027-01-10',
      Project: 'Engineering',
    });
  });

  it('neutralizes spreadsheet formulas in titles', () => {
    const csv = viewCsv([issue({ title: '=HYPERLINK("x")' })], () => '');
    expect(parseCsv(csv)[1][1]).toBe(`'=HYPERLINK("x")`);
  });

  it('broken label JSON or a plain-text description do not break the row', () => {
    const csv = viewCsv([issue({ labels: 'not json', description: 'plain old text' })], () => 'T');
    const row = parseCsv(csv)[1];
    expect(row[EXPORT_COLUMNS.indexOf('Labels')]).toBe('');
    expect(row[EXPORT_COLUMNS.indexOf('Description')]).toBe('plain old text');
  });
});

describe('descriptionText and filename', () => {
  it('turns blocks into lines and keeps legacy text', () => {
    expect(descriptionText(JSON.stringify([{ text: 'a' }, { type: 'divider' }, { text: 'b' }]))).toBe('a\n\nb');
    expect(descriptionText('hello')).toBe('hello');
    expect(descriptionText(null)).toBe('');
  });

  it('slugs the view name', () => {
    expect(viewCsvFilename('Bugs de la Semana — Ñandú', '2026-12-31')).toBe('track-bugs-de-la-semana-nandu-2026-12-31.csv');
    expect(viewCsvFilename('!!!', '2026-12-31')).toBe('track-issues-2026-12-31.csv');
    expect(viewCsvFilename('x'.repeat(100), '2026-12-31').length).toBeLessThanOrEqual('track--2026-12-31.csv'.length + 60);
  });
});

describe('fetchViewIssues', () => {
  const server = (total: number, pageSize: number) => {
    const all = Array.from({ length: total }, (_, i) => ({ id: `r${i}` }));
    const calls: number[] = [];
    const fetchPage = async (page: number) => {
      calls.push(page);
      return { rows: all.slice((page - 1) * pageSize, page * pageSize), total };
    };
    return { fetchPage, calls };
  };

  it('walks every page of the view query', async () => {
    const s = server(250, 100);
    const res = await fetchViewIssues(s.fetchPage, 100);
    expect(res.rows).toHaveLength(250);
    expect(res.total).toBe(250);
    expect(s.calls).toEqual([1, 2, 3]);
  });

  it('stops at the cap and reports the real total', async () => {
    const s = server(450, 100);
    const res = await fetchViewIssues(s.fetchPage, 100, 300);
    expect(res.rows).toHaveLength(300);
    expect(res.total).toBe(450);
    expect(s.calls).toEqual([1, 2, 3]);
  });

  it('an empty view makes one request', async () => {
    const s = server(0, 100);
    const res = await fetchViewIssues(s.fetchPage, 100);
    expect(res).toEqual({ rows: [], total: 0 });
    expect(s.calls).toEqual([1]);
  });

  it('a failed page rejects (the caller shows the error, nothing is downloaded)', async () => {
    await expect(fetchViewIssues(async () => Promise.reject(new Error('500')), 100)).rejects.toThrow('500');
  });
});
