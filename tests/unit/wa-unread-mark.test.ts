import { describe, expect, it } from 'vitest';
import { unreadMarkFor, unseenAfter } from '@/lib/wa-unread-mark';

type M = { id: string; in: boolean };
const msgs = (spec: string): M[] => spec.split('').map((c, i) => ({ id: `m${i}`, in: c === 'i' }));
const incoming = (m: M) => m.in;

describe('unreadMarkFor', () => {
  it('va antes del primero de los últimos n entrantes', () => {
    // o i o i i o i: los últimos 2 entrantes son m4 y m6.
    expect(unreadMarkFor(msgs('oioiioi'), 2, incoming)).toEqual({ id: 'm4', n: 2 });
    expect(unreadMarkFor(msgs('oioiioi'), 1, incoming)).toEqual({ id: 'm6', n: 1 });
  });

  it('salta los propios entre medio', () => {
    expect(unreadMarkFor(msgs('iiooi'), 3, incoming)).toEqual({ id: 'm0', n: 3 });
  });

  it('con menos entrantes cargados que n, va antes del primero que hay y dice n', () => {
    expect(unreadMarkFor(msgs('oio'), 5, incoming)).toEqual({ id: 'm1', n: 5 });
  });

  it('sin no leídos o sin entrantes, nada', () => {
    expect(unreadMarkFor(msgs('oii'), 0, incoming)).toBeNull();
    expect(unreadMarkFor(msgs('oii'), -1, incoming)).toBeNull();
    expect(unreadMarkFor(msgs('oii'), Number.NaN, incoming)).toBeNull();
    expect(unreadMarkFor(msgs('ooo'), 2, incoming)).toBeNull();
    expect(unreadMarkFor([], 2, incoming)).toBeNull();
  });
});

describe('unseenAfter', () => {
  it('cuenta los entrantes después del último visto', () => {
    expect(unseenAfter(msgs('ioiio'), 'm1', incoming)).toBe(2);
    expect(unseenAfter(msgs('ioiio'), 'm4', incoming)).toBe(0);
    expect(unseenAfter(msgs('ioiio'), 'm0', incoming)).toBe(2);
  });

  it('los propios no cuentan', () => {
    expect(unseenAfter(msgs('iooo'), 'm0', incoming)).toBe(0);
  });

  it('sin el visto en la lista, 0', () => {
    expect(unseenAfter(msgs('iii'), 'otro', incoming)).toBe(0);
    expect(unseenAfter(msgs('iii'), '', incoming)).toBe(0);
  });
});
