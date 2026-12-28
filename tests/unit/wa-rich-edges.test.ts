import { describe, expect, it } from 'vitest';
import { parseWa, plainWa } from '@/components/groups/wa/rich';

const b = (t: string) => ({ kind: 'b', children: [t] });

describe('WhatsApp formatting next to emoji and typographic punctuation (Lines and Inbox)', () => {
  it('a mark right after or before an emoji still formats', () => {
    expect(parseWa('👉*Promo* today')).toEqual(['👉', b('Promo'), ' today']);
    expect(parseWa('*Thanks*🙏')).toEqual([b('Thanks'), '🙏']);
    expect(parseWa('✅ _done_✨')).toEqual(['✅ ', { kind: 'i', children: ['done'] }, '✨']);
  });

  it('curly quotes, ellipsis, dashes and guillemets (what phones type for you)', () => {
    expect(parseWa('“*important*”')).toEqual(['“', b('important'), '”']);
    expect(parseWa('‘*a*’')).toEqual(['‘', b('a'), '’']);
    expect(parseWa('*wait*…')).toEqual([b('wait'), '…']);
    expect(parseWa('*yes*—no')).toEqual([b('yes'), '—no']);
    expect(parseWa('«*hola*»')).toEqual(['«', b('hola'), '»']);
    expect(parseWa('*a*/*b*')).toEqual([b('a'), '/', b('b')]);
  });

  it('still no format inside words or numbers', () => {
    expect(parseWa('snake_case_name')).toEqual(['snake_case_name']);
    expect(parseWa('2*3*4')).toEqual(['2*3*4']);
    expect(parseWa('hola*mundo*')).toEqual(['hola*mundo*']);
    expect(parseWa('*hola*mundo')).toEqual(['*hola*mundo']);
    expect(parseWa('canción*x*')).toEqual(['canción*x*']);
    expect(parseWa('**double**')).toEqual(['**double**']);
    expect(parseWa('__init__')).toEqual(['__init__']);
  });

  it('the chat list preview drops the marks too', () => {
    expect(plainWa('👉*Promo*…')).toBe('👉Promo…');
  });
});
