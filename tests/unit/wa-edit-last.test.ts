import { describe, expect, it } from 'vitest';
import { isPlainArrowUp, lastOwnEditable } from '@/lib/wa-edit-last';

interface M {
  id: string;
  mine: boolean;
  editable: boolean;
}
const m = (id: string, mine: boolean, editable = false): M => ({ id, mine, editable });
const pick = (list: M[]) => lastOwnEditable(list, (x) => x.mine, (x) => x.editable)?.id ?? null;

describe('lastOwnEditable', () => {
  it('el último mensaje propio, si se puede editar', () => {
    expect(pick([m('a', true, true), m('b', false), m('c', true, true), m('d', false)])).toBe('c');
  });

  it('si el último propio ya no se puede editar, nada: no va a buscar uno más viejo', () => {
    expect(pick([m('a', true, true), m('b', true, false)])).toBeNull();
  });

  it('sin mensajes propios, nada', () => {
    expect(pick([m('a', false), m('b', false)])).toBeNull();
    expect(pick([])).toBeNull();
  });
});

describe('isPlainArrowUp', () => {
  const key = (over: Partial<Parameters<typeof isPlainArrowUp>[0]> = {}) => ({ key: 'ArrowUp', shiftKey: false, altKey: false, metaKey: false, ctrlKey: false, ...over });

  it('la flecha arriba sola', () => {
    expect(isPlainArrowUp(key())).toBe(true);
  });

  it('con un modificador (seleccionar, saltar) o componiendo un carácter, no', () => {
    expect(isPlainArrowUp(key({ shiftKey: true }))).toBe(false);
    expect(isPlainArrowUp(key({ altKey: true }))).toBe(false);
    expect(isPlainArrowUp(key({ metaKey: true }))).toBe(false);
    expect(isPlainArrowUp(key({ ctrlKey: true }))).toBe(false);
    expect(isPlainArrowUp(key({ isComposing: true }))).toBe(false);
    expect(isPlainArrowUp(key({ key: 'ArrowDown' }))).toBe(false);
  });
});
