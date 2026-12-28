import { describe, expect, it } from 'vitest';
import { plainWa, snippetParts } from '@/components/groups/wa/rich';
import { highlightParts } from '@/lib/lines-search-hits';

const S = '\u0002';
const E = '\u0003';
const text = (parts: Array<{ text: string }>) => parts.map((p) => p.text).join('');
const hits = (parts: Array<{ text: string; hit: boolean }>) => parts.filter((p) => p.hit).map((p) => p.text);

describe('search snippets drop WhatsApp formatting marks (Lines and Inbox)', () => {
  it('a marked hit inside bold keeps the hit and loses the asterisks', () => {
    const parts = snippetParts(`*${S}Invoice${E}* for March`);
    expect(text(parts)).toBe('Invoice for March');
    expect(hits(parts)).toEqual(['Invoice']);
  });

  it('italic, strike and code around and next to hits', () => {
    const parts = snippetParts(`_see_ the ~old~ ${S}price${E} \`v2\``);
    expect(text(parts)).toBe('see the old price v2');
    expect(hits(parts)).toEqual(['price']);
  });

  it('a hit that covers the whole bold span, and a partial word', () => {
    expect(text(snippetParts(`*${S}total${E}*: 10`))).toBe('total: 10');
    const parts = snippetParts(`*${S}Fact${E}ura* lista`);
    expect(text(parts)).toBe('Factura lista');
    expect(hits(parts)).toEqual(['Fact']);
  });

  it('marks that do not format (cut off, inside links, math) stay as written', () => {
    expect(text(snippetParts(`…del mes *${S}pago${E}`))).toBe('…del mes *pago');
    expect(text(snippetParts(`2*3*4 ${S}ok${E}`))).toBe('2*3*4 ok');
    expect(text(snippetParts(`https://x.co/a_${S}b${E}_c`))).toBe('https://x.co/a_b_c');
  });

  it('plain text and empty snippets', () => {
    expect(snippetParts('no hits')).toEqual([{ text: 'no hits', hit: false }]);
    expect(snippetParts('')).toEqual([]);
  });

  it('the Lines list highlight runs on the plain text', () => {
    const parts = highlightParts(plainWa('*Factura* de _marzo_'), 'factura');
    expect(text(parts)).toBe('Factura de marzo');
    expect(hits(parts)).toEqual(['Factura']);
  });
});
