import { describe, expect, it } from 'vitest';
import { applyRowOrder, isIdentityOrder, tableSortOrder } from '@/lib/docs-table-sort';

const col0 = (rows: string[][], order: number[]) => applyRowOrder(rows, order).map((r) => r[0]);

describe('tableSortOrder', () => {
  const rows = [['Name'], ['item 10'], ['Árbol'], [''], ['item 2'], ['banana'], ['arbol']];

  it('sorts naturally, ignoring case and accents, keeps the header and puts empty cells last', () => {
    expect(col0(rows, tableSortOrder(rows, 0, 'asc', true, 'en'))).toEqual(['Name', 'Árbol', 'arbol', 'banana', 'item 2', 'item 10', '']);
  });

  it('descending reverses the values but empty cells stay last and ties keep their order', () => {
    expect(col0(rows, tableSortOrder(rows, 0, 'desc', true, 'en'))).toEqual(['Name', 'item 10', 'item 2', 'banana', 'Árbol', 'arbol', '']);
  });

  it('without a header row the first row is sorted too', () => {
    const r = [['b'], ['a']];
    expect(col0(r, tableSortOrder(r, 0, 'asc', false))).toEqual(['a', 'b']);
  });

  it('sorts by the chosen column and moves whole rows; short rows count as empty', () => {
    const r = [['x', '3'], ['y', '1'], ['z']];
    expect(applyRowOrder(r, tableSortOrder(r, 1, 'asc', false))).toEqual([['y', '1'], ['x', '3'], ['z']]);
  });

  it('numbers with decimals and negatives', () => {
    const r = [['10'], ['-2'], ['2.5'], ['2']];
    expect(col0(r, tableSortOrder(r, 0, 'asc', false))).toEqual(['-2', '2', '2.5', '10']);
  });
});

describe('applyRowOrder / isIdentityOrder', () => {
  it('copies rows (no shared arrays) and fills a missing row with an empty one', () => {
    const m = [['a'], ['b']];
    const out = applyRowOrder(m, [1, 0, 2]);
    expect(out).toEqual([['b'], ['a'], []]);
    expect(out[0]).not.toBe(m[1]);
  });
  it('detects an order that changes nothing', () => {
    expect(isIdentityOrder([0, 1, 2])).toBe(true);
    expect(isIdentityOrder([0, 2, 1])).toBe(false);
  });
});
