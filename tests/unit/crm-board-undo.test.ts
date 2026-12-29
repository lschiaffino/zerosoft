import { describe, expect, it } from 'vitest';
import { restoreBoardItem, undoableBoardMove } from '@/lib/crm-board-undo';

/**
 * "Deshacer" en los boards de leads y de tickets: cuándo se ofrece y cómo la
 * tarjeta vuelve a la columna y a la posición que tenía.
 */
type Col = { id: string; count: number; items: Array<{ id: string }> };
const items = (c: Col) => c.items;
const withItems = (c: Col, next: Array<{ id: string }>, delta: number): Col => ({ ...c, items: next, count: c.count + delta });

function board(): Col[] {
  return [
    { id: 'new', count: 3, items: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] },
    { id: 'work', count: 2, items: [{ id: 'x' }, { id: 'y' }] },
  ];
}

describe('undoableBoardMove', () => {
  it('solo entre dos etapas abiertas', () => {
    expect(undoableBoardMove('open', 'open')).toBe(true);
    expect(undoableBoardMove('open', 'closed')).toBe(false);
    expect(undoableBoardMove('closed', 'open')).toBe(false);
    expect(undoableBoardMove('open', 'qualified')).toBe(false);
    expect(undoableBoardMove('open', 'disqualified')).toBe(false);
    expect(undoableBoardMove('disqualified', 'open')).toBe(false);
  });
});

describe('restoreBoardItem', () => {
  it('mueve la tarjeta arriba de la otra columna con índice 0, y ajusta los contadores', () => {
    const next = restoreBoardItem(board(), items, withItems, 'b', 'work', 0);
    expect(next[0].items.map((x) => x.id)).toEqual(['a', 'c']);
    expect(next[0].count).toBe(2);
    expect(next[1].items.map((x) => x.id)).toEqual(['b', 'x', 'y']);
    expect(next[1].count).toBe(3);
  });

  it('deshacer la devuelve a la posición que tenía', () => {
    const moved = restoreBoardItem(board(), items, withItems, 'b', 'work', 0);
    const back = restoreBoardItem(moved, items, withItems, 'b', 'new', 1);
    expect(back).toEqual(board());
  });

  it('un índice más allá del final la pone al final', () => {
    const next = restoreBoardItem(board(), items, withItems, 'a', 'work', 99);
    expect(next[1].items.map((x) => x.id)).toEqual(['x', 'y', 'a']);
  });

  it('tarjeta o etapa que no está, o la misma etapa: no cambia nada', () => {
    expect(restoreBoardItem(board(), items, withItems, 'zz', 'work', 0)).toEqual(board());
    expect(restoreBoardItem(board(), items, withItems, 'a', 'gone', 0)).toEqual(board());
    expect(restoreBoardItem(board(), items, withItems, 'a', 'new', 2)).toEqual(board());
  });
});
