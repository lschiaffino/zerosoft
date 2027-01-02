import { describe, expect, it } from 'vitest';
import { findInText } from '@/lib/docs-find';

const pick = (text: string, query: string) => findInText(text, query).map(([s, e]) => text.slice(s, e));

describe('findInText', () => {
  it('ignores case and accents in both directions', () => {
    expect(pick('Canción y CANCION', 'cancion')).toEqual(['Canción', 'CANCION']);
    expect(pick('cafe, Café', 'café')).toEqual(['cafe', 'Café']);
  });

  it('returns offsets in the original text when it has combining marks', () => {
    const text = 'xx cafe\u0301 yy'; // "café" with a separate accent mark
    expect(findInText(text, 'cafe')).toEqual([[3, 8]]);
    expect(pick(text, 'cafe yy')).toEqual(['cafe\u0301 yy']);
  });

  it('keeps offsets right after characters whose lowercase is longer', () => {
    // "İ" lowercases to two code units ("i" + a dot mark that is folded away).
    expect(pick('İstanbul İzmir', 'izmir')).toEqual(['İzmir']);
  });

  it('does not overlap matches and skips an empty or blank query', () => {
    expect(findInText('aaaa', 'aa')).toEqual([[0, 2], [2, 4]]);
    expect(findInText('abc', '')).toEqual([]);
    expect(findInText('abc', '   ')).toEqual([]);
  });

  it('matches text with spaces as typed', () => {
    expect(pick('plan de lanzamiento, plan  de', 'plan de')).toEqual(['plan de']);
  });
});

describe('findInText with match case', () => {
  it('keeps only matches written with the same case, still ignoring accents', () => {
    const text = 'Apple pie, apple juice, APPLE and Ápple';
    expect(pick(text, 'Apple')).toEqual(['Apple', 'apple', 'APPLE', 'Ápple']);
    expect(findInText(text, 'Apple', { matchCase: true }).map(([s, e]) => text.slice(s, e))).toEqual(['Apple', 'Ápple']);
    expect(findInText(text, 'apple', { matchCase: true }).map(([s, e]) => text.slice(s, e))).toEqual(['apple']);
  });

  it('works on letters whose lowercase changes length, and finds nothing for blank queries', () => {
    const text = 'İstanbul and istanbul';
    expect(findInText(text, 'İstanbul', { matchCase: true })).toEqual([[0, 8]]);
    expect(findInText(text, '  ', { matchCase: true })).toEqual([]);
  });
});
