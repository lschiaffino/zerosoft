import { describe, expect, it } from 'vitest';
import { filterTrash, foldTitle, runEach } from '@/lib/docs-trash';

const pages = [
  { id: 'a', title: 'Plan del año' },
  { id: 'b', title: 'Old draft' },
  { id: 'c', title: null },
  { id: 'd', title: 'Draft: pricing' },
];

describe('filterTrash', () => {
  it('returns every page for an empty or blank query', () => {
    expect(filterTrash(pages, '')).toEqual(pages);
    expect(filterTrash(pages, '   ')).toEqual(pages);
  });

  it('matches without case or accents, keeping the order', () => {
    expect(filterTrash(pages, 'DRAFT').map((p) => p.id)).toEqual(['b', 'd']);
    expect(filterTrash(pages, 'ano').map((p) => p.id)).toEqual(['a']);
    expect(filterTrash(pages, 'Año').map((p) => p.id)).toEqual(['a']);
  });

  it('needs every word, in any order', () => {
    expect(filterTrash(pages, 'pricing draft').map((p) => p.id)).toEqual(['d']);
    expect(filterTrash(pages, 'draft missing')).toEqual([]);
  });

  it('finds untitled pages by the untitled label', () => {
    expect(filterTrash(pages, 'untitled', 'Untitled').map((p) => p.id)).toEqual(['c']);
    expect(filterTrash(pages, 'untitled').map((p) => p.id)).toEqual([]);
  });

  it('folds titles', () => {
    expect(foldTitle('  Ação Él ')).toBe('acao el');
  });
});

describe('runEach', () => {
  it('runs every id and returns the failed ones in their order', async () => {
    const seen: string[] = [];
    const failed = await runEach(['1', '2', '3', '4', '5'], async (id) => {
      seen.push(id);
      if (id === '4') throw new Error('boom');
      return id !== '2';
    });
    expect(seen.sort()).toEqual(['1', '2', '3', '4', '5']);
    expect(failed).toEqual(['2', '4']);
  });

  it('never has more than `limit` calls in flight', async () => {
    let live = 0;
    let peak = 0;
    await runEach(
      Array.from({ length: 10 }, (_, i) => String(i)),
      async () => {
        live++;
        peak = Math.max(peak, live);
        await new Promise((r) => setTimeout(r, 5));
        live--;
        return true;
      },
      3,
    );
    expect(peak).toBe(3);
  });

  it('does nothing for no ids', async () => {
    expect(await runEach([], async () => true)).toEqual([]);
  });
});
