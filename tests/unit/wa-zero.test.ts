import { describe, expect, it } from 'vitest';
import { collectZeroRows, zeroIds, type ZeroRow } from '@/lib/wa-zero';

const now = new Date('2026-12-27T12:00:00Z');
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();

describe('Llegar a cero en Lines', () => {
  it('recorre todas las páginas sin repetir y corta en el tope', async () => {
    const pages: Record<string, { rows: ZeroRow[]; next: string | null }> = {
      '': { rows: [{ id: 'a', pinned: false, lastMessageAt: daysAgo(1) }, { id: 'b', pinned: true, lastMessageAt: daysAgo(40) }], next: 'p2' },
      p2: { rows: [{ id: 'b', pinned: true, lastMessageAt: daysAgo(40) }, { id: 'c', pinned: false, lastMessageAt: null }], next: null },
    };
    const all = await collectZeroRows(async (cursor) => pages[cursor] ?? null);
    expect(all).toEqual({ rows: [pages[''].rows[0], pages[''].rows[1], pages.p2.rows[1]], complete: true });
    expect(await collectZeroRows(async (cursor) => pages[cursor] ?? null, 2)).toMatchObject({ complete: false, rows: [{ id: 'a' }, { id: 'b' }] });
    // Una página que no llega: no se marca nada a medias.
    expect(await collectZeroRows(async (cursor) => (cursor ? null : pages['']))).toBeNull();
    // Un cursor que no avanza no queda dando vueltas.
    expect(await collectZeroRows(async () => ({ rows: [{ id: 'x', pinned: false, lastMessageAt: null }], next: 'same' }))).toMatchObject({ rows: [{ id: 'x' }] });
  });

  it('elige los no fijados más viejos que el corte, con tope', () => {
    const rows: ZeroRow[] = [
      { id: 'new', pinned: false, lastMessageAt: daysAgo(0.5) },
      { id: 'twoDays', pinned: false, lastMessageAt: daysAgo(2) },
      { id: 'tenDays', pinned: false, lastMessageAt: daysAgo(10) },
      { id: 'pinnedOld', pinned: true, lastMessageAt: daysAgo(90) },
      { id: 'empty', pinned: false, lastMessageAt: null },
      { id: 'twoMonths', pinned: false, lastMessageAt: daysAgo(60) },
    ];
    expect(zeroIds(rows, 'day', { now })).toEqual({ ids: ['twoDays', 'tenDays', 'empty', 'twoMonths'], more: false });
    expect(zeroIds(rows, 'week', { now }).ids).toEqual(['tenDays', 'empty', 'twoMonths']);
    expect(zeroIds(rows, 'month', { now }).ids).toEqual(['empty', 'twoMonths']);
    expect(zeroIds(rows, 'all', { now }).ids).toEqual(['new', 'twoDays', 'tenDays', 'empty', 'twoMonths']);
    expect(zeroIds(rows, 'all', { now, max: 2 })).toEqual({ ids: ['new', 'twoDays'], more: true });
    // Una lista que no se recorrió entera puede tener más.
    expect(zeroIds(rows, 'month', { now, complete: false }).more).toBe(true);
  });
});
