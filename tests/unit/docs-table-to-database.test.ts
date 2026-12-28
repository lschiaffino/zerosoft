import { describe, expect, it } from 'vitest';
import { tableBlockToDatabase, tableToDatabase, turnIntoOptionsFor } from '@/lib/docs-table-to-database';
import type { DocsBlock } from '@/lib/docs-types';

const labels = { name: 'Name', column: (n: number) => `Column ${n}` };
const NOW = '2026-12-27T00:00:00.000Z';
let n = 0;
const ids = () => `id${++n}`;

const table = (rows: string[][], extra: Partial<DocsBlock> = {}): DocsBlock =>
  ({
    id: 't1',
    type: 'table',
    content: '',
    rows,
    cells: 'html',
    ...extra,
  }) as DocsBlock;

const valuesByName = (db: ReturnType<typeof tableToDatabase>) =>
  db.rows.map((r) => Object.fromEntries(db.properties.map((p) => [p.name, r.values[p.id]])));

describe('tableToDatabase', () => {
  it('uses the header row as property names and the first column as the title', () => {
    const db = tableToDatabase(
      table(
        [
          ['Task', 'Points', 'Due', 'Owner'],
          ['<strong>Write spec</strong>', '3', '2026-12-30', 'Ana &amp; Leo'],
          ['Review', '1.5', '', 'Leo'],
        ],
        { header_row: true },
      ),
      labels,
      NOW,
      ids,
    );
    expect(db.properties.map((p) => [p.name, p.type])).toEqual([
      ['Task', 'title'],
      ['Points', 'number'],
      ['Due', 'date'],
      ['Owner', 'text'],
    ]);
    expect(valuesByName(db)).toEqual([
      { Task: 'Write spec', Points: 3, Due: '2026-12-30', Owner: 'Ana & Leo' },
      { Task: 'Review', Points: 1.5, Due: undefined, Owner: 'Leo' },
    ]);
    expect(db.views).toHaveLength(1);
    expect(db.active_view).toBe(db.views[0].id);
    expect(db.rows[0].created_at).toBe(NOW);
  });

  it('without a header row every row becomes a row and columns get default names', () => {
    const db = tableToDatabase(
      table([
        ['a', 'b'],
        ['c', 'd'],
      ]),
      labels,
      NOW,
      ids,
    );
    expect(db.properties.map((p) => p.name)).toEqual(['Name', 'Column 2']);
    expect(db.rows).toHaveLength(2);
  });

  it('keeps text when a column mixes kinds, and never guesses ambiguous numbers', () => {
    const db = tableToDatabase(
      table([
        ['x', '1.500'],
        ['y', '1,234'],
        ['z', 'v2'],
      ]),
      labels,
      NOW,
      ids,
    );
    expect(db.properties[1].type).toBe('text');
    expect(valuesByName(db).map((r) => r['Column 2'])).toEqual(['1.500', '1,234', 'v2']);
  });

  it('a column of links keeps the URL, emails become email', () => {
    const db = tableToDatabase(
      table(
        [
          ['Site', 'Link', 'Mail'],
          ['Home', '<a href="https://example.com/a?x=1&amp;y=2">home</a>', 'a@example.com'],
          ['Docs', 'https://example.com/docs', 'b@example.org'],
        ],
        { header_row: true },
      ),
      labels,
      NOW,
      ids,
    );
    expect(db.properties.map((p) => p.type)).toEqual(['title', 'url', 'email']);
    expect(valuesByName(db).map((r) => r.Link)).toEqual(['https://example.com/a?x=1&y=2', 'https://example.com/docs']);
  });

  it('drops empty rows, dedupes header names and reads plain (old) tables', () => {
    const db = tableToDatabase(
      {
        id: 't',
        type: 'table',
        content: '',
        header_row: true,
        rows: [
          ['Name', 'name', ''],
          ['a < b', '', ''],
          ['', '', ''],
        ],
      } as DocsBlock,
      labels,
      NOW,
      ids,
    );
    expect(db.properties.map((p) => p.name)).toEqual(['Name', 'name 2', 'Column 3']);
    expect(valuesByName(db)).toEqual([{ Name: 'a < b', 'name 2': undefined, 'Column 3': undefined }]);
  });

  it('a merged cell keeps its value once', () => {
    const db = tableToDatabase(
      table(
        [
          ['a', 'wide', 'gone'],
          ['b', 'x', 'y'],
        ],
        { cell_merges: [[0, 1, 1, 2]] },
      ),
      labels,
      NOW,
      ids,
    );
    expect(valuesByName(db)[0]).toEqual({
      Name: 'a',
      'Column 2': 'wide',
      'Column 3': undefined,
    });
  });

  it('only a header row gives a database with its properties and no rows', () => {
    const db = tableToDatabase(table([['A', 'B']], { header_row: true }), labels, NOW, ids);
    expect(db.properties.map((p) => p.name)).toEqual(['A', 'B']);
    expect(db.rows).toEqual([]);
  });
});

describe('tableBlockToDatabase', () => {
  it('keeps id, indent and color and drops the table fields', () => {
    const block = table([['a']], {
      indent: 1,
      color: 'red',
      header_row: true,
      header_col: true,
      cell_bg: [['red']],
      col_widths: [200],
    });
    const out = tableBlockToDatabase(block, labels, NOW);
    expect(out).toMatchObject({
      id: 't1',
      type: 'database',
      indent: 1,
      color: 'red',
      content: '',
    });
    for (const f of ['rows', 'cells', 'header_row', 'header_col', 'cell_bg', 'cell_merges', 'col_widths'])
      expect(out).not.toHaveProperty(f);
    expect(out.db?.properties[0].name).toBe('a');
  });
});

describe('turnIntoOptionsFor', () => {
  const opts = [
    { key: 'p', type: 'paragraph' as const },
    { key: 'table', type: 'table' as const },
    { key: 'database', type: 'database' as const },
    { key: 'linkedDatabase', type: 'database' as const, linked: true },
  ];
  it('a table can only become a database; a database is not converted; text keeps everything', () => {
    expect(turnIntoOptionsFor('table', opts).map((o) => o.key)).toEqual(['database']);
    expect(turnIntoOptionsFor('database', opts)).toEqual([]);
    expect(turnIntoOptionsFor('paragraph', opts)).toBe(opts);
  });
  it('blocks that keep their data outside the text are not converted (they would vanish)', () => {
    for (const type of ['image', 'file', 'video', 'audio', 'pdf', 'bookmark', 'embed', 'board', 'design', 'equation', 'toc', 'button', 'breadcrumb', 'meeting', 'columns', 'column', 'synced'] as const)
      expect(turnIntoOptionsFor(type, opts), type).toEqual([]);
  });
  it('text blocks, the divider and a subpage keep every option', () => {
    for (const type of ['heading', 'bulleted_list_item', 'numbered_list_item', 'todo', 'quote', 'code', 'toggle', 'callout', 'divider', 'subpage'] as const)
      expect(turnIntoOptionsFor(type, opts), type).toBe(opts);
  });
});
