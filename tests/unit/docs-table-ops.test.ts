import { describe, expect, it } from 'vitest';
import { deleteCol, deleteRow, insertCol, insertRow, TABLE_MAX_COLS, TABLE_MAX_ROWS } from '@/lib/docs-table-ops';

const t = [['a', 'b'], ['c', 'd']];

describe('docs table ops', () => {
  it('inserts a row at a position', () => {
    expect(insertRow(t, 1)).toEqual([['a', 'b'], ['', ''], ['c', 'd']]);
    expect(insertRow(t, 99)).toEqual([['a', 'b'], ['c', 'd'], ['', '']]);
  });
  it('inserts a column at a position', () => {
    expect(insertCol(t, 0)).toEqual([['', 'a', 'b'], ['', 'c', 'd']]);
    expect(insertCol(t, 2)).toEqual([['a', 'b', ''], ['c', 'd', '']]);
  });
  it('deletes a row or column but keeps at least one', () => {
    expect(deleteRow(t, 0)).toEqual([['c', 'd']]);
    expect(deleteRow([['x']], 0)).toEqual([['x']]);
    expect(deleteCol(t, 1)).toEqual([['a'], ['c']]);
    expect(deleteCol([['x'], ['y']], 0)).toEqual([['x'], ['y']]);
  });
  it('pads ragged rows', () => {
    expect(insertRow([['a', 'b'], ['c']], 0)[2]).toEqual(['c', '']);
  });
  it('respects the limits', () => {
    const wide = [new Array(TABLE_MAX_COLS).fill('x')];
    expect(insertCol(wide, 0)[0]).toHaveLength(TABLE_MAX_COLS);
    const tall = Array.from({ length: TABLE_MAX_ROWS }, () => ['x']);
    expect(insertRow(tall, 0)).toHaveLength(TABLE_MAX_ROWS);
  });
});
