import { describe, expect, it } from 'vitest';
import {
  clampColWidth,
  deleteCol,
  deleteColWidth,
  deleteRow,
  duplicateCol,
  duplicateColWidth,
  duplicateRow,
  insertCol,
  insertColWidth,
  insertRow,
  moveCol,
  moveColWidth,
  moveRow,
  normalizeColWidths,
  parseGrid,
  pasteGrid,
  TABLE_MAX_COL_WIDTH,
  TABLE_MAX_COLS,
  TABLE_MAX_ROWS,
  TABLE_MIN_COL_WIDTH,
} from '@/lib/docs-table-ops';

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

describe('docs table column widths', () => {
  it('keeps widths inside the limits', () => {
    expect(clampColWidth(10)).toBe(TABLE_MIN_COL_WIDTH);
    expect(clampColWidth(99999)).toBe(TABLE_MAX_COL_WIDTH);
    expect(clampColWidth(200.4)).toBe(200);
    expect(clampColWidth(Number.NaN)).toBe(TABLE_MIN_COL_WIDTH);
  });
  it('normalizes saved widths to one per column, or nothing when no column has one', () => {
    expect(normalizeColWidths([200, 0, 5], 3)).toEqual([200, 0, TABLE_MIN_COL_WIDTH]);
    expect(normalizeColWidths([200], 3)).toEqual([200, 0, 0]);
    expect(normalizeColWidths([200, 300, 400], 2)).toEqual([200, 300]);
    expect(normalizeColWidths([0, 0], 2)).toBeUndefined();
    expect(normalizeColWidths(undefined, 2)).toBeUndefined();
    expect(normalizeColWidths(['x', null, -4] as unknown, 3)).toBeUndefined();
    expect(normalizeColWidths('200', 1)).toBeUndefined();
  });
  it('widths follow the column that is inserted or deleted', () => {
    expect(insertColWidth([100, 200], 2, 1)).toEqual([100, 0, 200]);
    expect(insertColWidth([100, 200], 2, 2)).toEqual([100, 200, 0]);
    expect(insertColWidth(undefined, 2, 1)).toBeUndefined();
    expect(deleteColWidth([100, 200, 300], 3, 1)).toEqual([100, 300]);
    expect(deleteColWidth([0, 200], 2, 1)).toBeUndefined();
    expect(deleteColWidth([100], 1, 0)).toEqual([100]);
  });
});

describe('docs table paste from a spreadsheet', () => {
  it('reads tab-separated cells, with or without the trailing line break', () => {
    expect(parseGrid('a\tb\nc\td\n')).toEqual([['a', 'b'], ['c', 'd']]);
    expect(parseGrid('a\tb\r\nc\td')).toEqual([['a', 'b'], ['c', 'd']]);
    expect(parseGrid('a\t\tc')).toEqual([['a', '', 'c']]);
  });
  it('plain text without tabs is not a grid', () => {
    expect(parseGrid('just a sentence')).toBeNull();
    expect(parseGrid('two\nlines')).toBeNull();
    expect(parseGrid('')).toBeNull();
  });
  it('quoted cells keep their line breaks and quotes', () => {
    expect(parseGrid('"line 1\nline 2"\tb\nc\t"say ""hi"""')).toEqual([['line 1\nline 2', 'b'], ['c', 'say "hi"']]);
    // Una comilla que no encierra la celda es texto.
    expect(parseGrid('5" nails\tb')).toEqual([['5" nails', 'b']]);
    expect(parseGrid('"open\tb')).toEqual([['"open', 'b']]);
  });
  it('fills the grid from the active cell and grows it', () => {
    expect(pasteGrid([['a', 'b'], ['c', 'd']], 1, 1, [['x', 'y'], ['z', 'w']])).toEqual([
      ['a', 'b', ''],
      ['c', 'x', 'y'],
      ['', 'z', 'w'],
    ]);
    expect(pasteGrid([['a', 'b'], ['c', 'd']], 0, 0, [['x']])).toEqual([['x', 'b'], ['c', 'd']]);
  });
  it('drops what does not fit in the limits', () => {
    const wide = [Array.from({ length: TABLE_MAX_COLS + 5 }, (_, i) => String(i))];
    expect(pasteGrid([['a']], 0, 0, wide)[0]).toHaveLength(TABLE_MAX_COLS);
    const tall = Array.from({ length: TABLE_MAX_ROWS + 5 }, (_, i) => [String(i)]);
    expect(pasteGrid([['a']], 0, 0, tall)).toHaveLength(TABLE_MAX_ROWS);
  });
});

describe('docs table: move and duplicate', () => {
  const g = [['a', 'b', 'c'], ['d', 'e', 'f'], ['g', 'h', 'i']];
  it('moves a row and leaves the rest in order', () => {
    expect(moveRow(g, 0, 1)).toEqual([['d', 'e', 'f'], ['a', 'b', 'c'], ['g', 'h', 'i']]);
    expect(moveRow(g, 2, 0)).toEqual([['g', 'h', 'i'], ['a', 'b', 'c'], ['d', 'e', 'f']]);
  });
  it('ignores a row move out of range', () => {
    expect(moveRow(g, 0, -1)).toEqual(g);
    expect(moveRow(g, 2, 3)).toEqual(g);
    expect(moveRow(g, 1, 1)).toEqual(g);
  });
  it('moves a column in every row', () => {
    expect(moveCol(g, 0, 2)).toEqual([['b', 'c', 'a'], ['e', 'f', 'd'], ['h', 'i', 'g']]);
    expect(moveCol(g, 2, 1)).toEqual([['a', 'c', 'b'], ['d', 'f', 'e'], ['g', 'i', 'h']]);
    expect(moveCol(g, 0, 3)).toEqual(g);
  });
  it('squares ragged rows before moving a column', () => {
    expect(moveCol([['a', 'b'], ['c']], 0, 1)).toEqual([['b', 'a'], ['', 'c']]);
  });
  it('does not change the table it was given', () => {
    const before = JSON.stringify(g);
    moveRow(g, 0, 2);
    moveCol(g, 0, 2);
    duplicateRow(g, 0);
    duplicateCol(g, 0);
    expect(JSON.stringify(g)).toBe(before);
  });
  it('the width travels with the column', () => {
    expect(moveColWidth([100, 200, 0], 3, 0, 2)).toEqual([200, 0, 100]);
    expect(moveColWidth(undefined, 3, 0, 2)).toBeUndefined();
    expect(moveColWidth([100, 200, 0], 3, 0, 5)).toEqual([100, 200, 0]);
  });
  it('duplicates a row below and a column to the right', () => {
    expect(duplicateRow(g, 1)).toEqual([['a', 'b', 'c'], ['d', 'e', 'f'], ['d', 'e', 'f'], ['g', 'h', 'i']]);
    expect(duplicateCol(g, 0)).toEqual([['a', 'a', 'b', 'c'], ['d', 'd', 'e', 'f'], ['g', 'g', 'h', 'i']]);
    expect(duplicateColWidth([100, 0, 300], 3, 2)).toEqual([100, 0, 300, 300]);
  });
  it('does not duplicate past the table limits', () => {
    const tall = Array.from({ length: TABLE_MAX_ROWS }, () => ['x']);
    expect(duplicateRow(tall, 0)).toHaveLength(TABLE_MAX_ROWS);
    const wide = [Array.from({ length: TABLE_MAX_COLS }, () => 'x')];
    expect(duplicateCol(wide, 0)[0]).toHaveLength(TABLE_MAX_COLS);
    expect(duplicateColWidth(Array.from({ length: TABLE_MAX_COLS }, () => 100), TABLE_MAX_COLS, 0)).toHaveLength(TABLE_MAX_COLS);
  });
});
