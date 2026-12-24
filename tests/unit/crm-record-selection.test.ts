import { describe, expect, it } from 'vitest';
import { keepShown, nextSelection } from '@/components/crm/recordSelectionModel';

describe('selección de filas de tickets y leads', () => {
  it('una casilla agrega y saca su fila', () => {
    const one = nextSelection(new Set(), ['a', 'b'], 'a');
    expect([...one]).toEqual(['a']);
    expect([...nextSelection(one, ['a', 'b'], 'a')]).toEqual([]);
  });

  it('la de la cabecera elige todas, y con todas elegidas las suelta', () => {
    const all = nextSelection(new Set(['a']), ['a', 'b', 'c'], 'all');
    expect([...all].sort()).toEqual(['a', 'b', 'c']);
    expect(nextSelection(all, ['a', 'b', 'c'], 'all').size).toBe(0);
  });

  it('sin filas, la cabecera no elige nada', () => {
    expect(nextSelection(new Set(), [], 'all').size).toBe(0);
  });

  it('al cambiar las filas queda solo lo que sigue a la vista', () => {
    const prev = new Set(['a', 'b']);
    expect(keepShown(prev, ['a', 'b', 'c'])).toBe(prev);
    expect([...keepShown(prev, ['b', 'c'])]).toEqual(['b']);
    expect(keepShown(new Set(['a']), []).size).toBe(0);
  });
});
