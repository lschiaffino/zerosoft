import { describe, expect, it } from 'vitest';
import { LONG_PRESS_SLOP, dragRange, pressMoved } from '@/lib/crew/diff-drag';

// Dos bloques: fila 0 encabezado, 1 a 4 código del bloque 1; fila 5 encabezado, 6 a 8 código del bloque 2.
const rows = {
  keys: [null, 'a1', 'a2', 'a3', 'a4', null, 'b1', 'b2', 'b3'],
  hunks: [1, 1, 1, 1, 1, 2, 2, 2, 2],
};

describe('dragRange', () => {
  it('va del pivote al puntero, hacia abajo o hacia arriba', () => {
    expect(dragRange(rows, 2, 4, 30)).toEqual([2, 4]);
    expect(dragRange(rows, 4, 1, 30)).toEqual([1, 4]);
    expect(dragRange(rows, 3, 3, 30)).toEqual([3, 3]);
  });

  it('se corta en el borde del bloque, sin saltar al siguiente', () => {
    expect(dragRange(rows, 2, 7, 30)).toEqual([2, 4]);
    expect(dragRange(rows, 7, 0, 30)).toEqual([6, 7]);
  });

  it('no pasa del tope de líneas por nota', () => {
    expect(dragRange(rows, 1, 4, 2)).toEqual([1, 2]);
    expect(dragRange(rows, 4, 1, 3)).toEqual([2, 4]);
  });

  it('un puntero fuera de la tabla se queda en el último lugar válido', () => {
    expect(dragRange(rows, 7, 99, 30)).toEqual([7, 8]);
    expect(dragRange(rows, 1, -5, 30)).toEqual([1, 1]);
  });
});

describe('pressMoved', () => {
  it('un temblor del dedo no cancela la pulsación larga; un deslizamiento sí (es scroll)', () => {
    const at = { x: 100, y: 200 };
    expect(pressMoved(at, at)).toBe(false);
    expect(pressMoved(at, { x: 103, y: 196 })).toBe(false);
    expect(pressMoved(at, { x: 100, y: 200 + LONG_PRESS_SLOP })).toBe(false);
    expect(pressMoved(at, { x: 100, y: 200 + LONG_PRESS_SLOP + 1 })).toBe(true);
    expect(pressMoved(at, { x: 92, y: 192 })).toBe(true);
  });
});
