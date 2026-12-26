import { describe, expect, it } from 'vitest';
import { collectUnreadIds, inBatches, markAllRead } from '@/lib/wa-mark-all-read';

type Row = { id: string; unread: number };
const rows = (from: number, n: number, unread = 1): Row[] => Array.from({ length: n }, (_, i) => ({ id: `c${from + i}`, unread }));

describe('collectUnreadIds', () => {
  it('recorre todas las páginas y se queda con los no leídos, sin repetir', async () => {
    const pages: Record<string, { rows: Row[]; next: string | null }> = {
      '': { rows: [...rows(0, 2), { id: 'r0', unread: 0 }], next: 'a' },
      a: { rows: [{ id: 'c1', unread: 1 }, ...rows(2, 2)], next: 'b' },
      b: { rows: rows(4, 1), next: null },
    };
    const seen: string[] = [];
    const res = await collectUnreadIds(async (c) => (seen.push(c), pages[c]), (r) => r.unread > 0);
    expect(seen).toEqual(['', 'a', 'b']);
    expect(res).toEqual({ ids: ['c0', 'c1', 'c2', 'c3', 'c4'], complete: true });
  });

  it('una página que no llega no marca nada', async () => {
    const res = await collectUnreadIds(async (c) => (c === '' ? { rows: rows(0, 3), next: 'x' } : null), () => true);
    expect(res).toBeNull();
  });

  it('para en el tope y avisa que quedaron más', async () => {
    const res = await collectUnreadIds(async (c) => ({ rows: rows(Number(c || 0), 10), next: String(Number(c || 0) + 10) }), () => true, 25);
    expect(res?.ids).toHaveLength(25);
    expect(res?.complete).toBe(false);
  });

  it('un cursor que no avanza o una página vacía terminan el recorrido', async () => {
    let calls = 0;
    const same = await collectUnreadIds(async () => (calls++, { rows: rows(0, 2), next: '' }), () => true);
    expect(same).toEqual({ ids: ['c0', 'c1'], complete: true });
    const stuck = await collectUnreadIds(async (c) => ({ rows: c ? [] : rows(0, 1), next: 'z' }), () => true);
    expect(stuck).toEqual({ ids: ['c0'], complete: true });
    expect(calls).toBe(1);
  });
});

describe('markAllRead', () => {
  const pages = async (c: string) => (c === '' ? { rows: rows(0, 5), next: 'a' } : { rows: rows(5, 2), next: null });

  it('marca todo en tandas y devuelve lo marcado', async () => {
    const calls: string[][] = [];
    const res = await markAllRead({ fetchPage: pages, isUnread: () => true, mark: async (ids) => (calls.push(ids), true), batch: 3 });
    expect(calls).toEqual([['c0', 'c1', 'c2'], ['c3', 'c4', 'c5'], ['c6']]);
    expect(res).toEqual({ marked: ['c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6'], complete: true, error: false });
  });

  it('una tanda que falla corta y deja dicho lo que sí se marcó', async () => {
    let n = 0;
    const res = await markAllRead({ fetchPage: pages, isUnread: () => true, mark: async () => ++n < 2, batch: 4 });
    expect(res).toEqual({ marked: ['c0', 'c1', 'c2', 'c3'], complete: false, error: true });
  });

  it('sin lista no marca nada', async () => {
    let marks = 0;
    const res = await markAllRead({ fetchPage: async () => null, isUnread: () => true, mark: async () => (marks++, true), batch: 4 });
    expect(res).toEqual({ marked: [], complete: false, error: true });
    expect(marks).toBe(0);
  });
});

describe('inBatches', () => {
  it('parte en tandas del tamaño pedido', () => {
    expect(inBatches([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(inBatches([], 200)).toEqual([]);
    expect(inBatches([1, 2], 0)).toEqual([[1], [2]]);
  });
});
