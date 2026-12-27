/** If-None-Match con varias etiquetas, o con comas adentro de una etiqueta (la del chat abierto de Inbox). */
import { describe, expect, it } from 'vitest';
import { etagMatches, parseIfNoneMatch } from '@/lib/etag';

const req = (h: string) => new Request('http://zerosoft.test/x', { headers: { 'if-none-match': h } });

describe('If-None-Match', () => {
  it('separa las etiquetas por comas fuera de las comillas', () => {
    expect(parseIfNoneMatch('W/"t-1-2-a,b,c=1"')).toEqual(['W/"t-1-2-a,b,c=1"']);
    expect(parseIfNoneMatch('"a", W/"b,c" ,"d"')).toEqual(['"a"', 'W/"b,c"', '"d"']);
    expect(parseIfNoneMatch('*')).toEqual(['*']);
    expect(parseIfNoneMatch('basura')).toEqual([]);
  });
  it('una etiqueta con comas coincide consigo misma y no con un pedazo', () => {
    const tag = 'W/"t-4-29839-x,abc,,y=3"';
    expect(etagMatches(req(tag), tag)).toBe(true);
    expect(etagMatches(req(`"otra", ${tag}`), tag)).toBe(true);
    expect(etagMatches(req('W/"t-4-29839-x"'), tag)).toBe(false);
    expect(etagMatches(req('W/"t-5-29839-x,abc,,y=3"'), tag)).toBe(false);
  });
});
