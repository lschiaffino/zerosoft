import { describe, expect, it } from 'vitest';
import { parseWa, plainWa } from '@/components/groups/wa/rich';

// File and video ids use "-" and "_": "-_ab_-" looked like italics and cut the link in two.
const DRIVE = 'https://drive.google.com/file/d/1Qx-_ab3_-Zt9/view';

describe('WhatsApp formatting leaves links whole (Lines and Inbox)', () => {
  it('no italics inside a link id', () => {
    expect(parseWa(`mirá ${DRIVE} dale`)).toEqual([`mirá ${DRIVE} dale`]);
    expect(plainWa(DRIVE)).toBe(DRIVE);
  });

  it('no bold or strike inside a www link', () => {
    expect(parseWa('www.example.com/a-*b*-c y www.example.com/x.~y~.html')).toEqual(['www.example.com/a-*b*-c y www.example.com/x.~y~.html']);
  });

  it('a mark that wraps the whole link still works', () => {
    expect(parseWa(`*${DRIVE}*`)).toEqual([{ kind: 'b', children: [DRIVE] }]);
    expect(parseWa('_ver https://example.com/a-b_ ok')).toEqual([{ kind: 'i', children: ['ver https://example.com/a-b'] }, ' ok']);
    expect(parseWa('~https://example.com/old~')).toEqual([{ kind: 's', children: ['https://example.com/old'] }]);
  });

  it('formatting after a link still works', () => {
    expect(parseWa(`${DRIVE} es *urgente*`)).toEqual([`${DRIVE} es `, { kind: 'b', children: ['urgente'] }]);
  });

  it('formatting outside links is unchanged', () => {
    expect(parseWa('hola *mundo* y _vos_')).toEqual(['hola ', { kind: 'b', children: ['mundo'] }, ' y ', { kind: 'i', children: ['vos'] }]);
  });
});
