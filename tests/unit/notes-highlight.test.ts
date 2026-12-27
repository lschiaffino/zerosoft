import { describe, expect, it } from 'vitest';
import { highlightParts, parseNoteQuery } from '@/lib/notes-query';

describe('highlightParts', () => {
  it('marks matches without changing the text', () => {
    const parts = highlightParts('Plan de Viaje: viaje a Lima', ['viaje']);
    expect(parts.map((p) => p.text).join('')).toBe('Plan de Viaje: viaje a Lima');
    expect(parts.filter((p) => p.match).map((p) => p.text)).toEqual(['Viaje', 'viaje']);
  });
  it('returns the text as is with no terms', () => {
    expect(highlightParts('hola', [])).toEqual([{ text: 'hola', match: false }]);
  });
  it('escapes regex characters', () => {
    expect(highlightParts('a (b) c', ['(b)']).filter((p) => p.match).map((p) => p.text)).toEqual(['(b)']);
    expect(highlightParts('abc', ['.']).some((p) => p.match)).toBe(false);
    expect(() => highlightParts('x', ['.*', '[', '\\'])).not.toThrow();
  });
  it('uses free terms from a query with operators', () => {
    const q = parseNoteQuery('tag:work receta intitle:pasta');
    expect(highlightParts('Receta de pasta', [...q.terms, ...q.intitle]).filter((p) => p.match).length).toBe(2);
  });
});
