import { describe, expect, it } from 'vitest';
import { unreadMarkShown } from '@/lib/wa-unread-mark';

interface M {
  id: string;
  mine: boolean;
}
const m = (id: string, mine = false): M => ({ id, mine });
const own = (x: M) => x.mine;
const mark = { id: 'c', n: 2 };

describe('unreadMarkShown', () => {
  it('sin responder, el separador sigue', () => {
    expect(unreadMarkShown(mark, [m('a', true), m('b'), m('c'), m('d')], own)).toBe(mark);
  });

  it('un mensaje propio después del primero sin leer lo saca', () => {
    expect(unreadMarkShown(mark, [m('a'), m('c'), m('d'), m('e', true)], own)).toBeNull();
  });

  it('un mensaje propio de antes no cuenta', () => {
    expect(unreadMarkShown(mark, [m('a', true), m('c'), m('d')], own)).toBe(mark);
  });

  it('sin separador, nada; y si el mensaje del separador no está cargado, sigue', () => {
    expect(unreadMarkShown(null, [m('a')], own)).toBeNull();
    expect(unreadMarkShown(mark, [m('x'), m('y', true)], own)).toBe(mark);
  });
});
