import { describe, expect, it } from 'vitest';
import { READ_MORE_KEEP_CHARS, READ_MORE_KEEP_LINES, READ_MORE_MAX_CHARS, READ_MORE_MAX_LINES, readMoreCut } from '@/components/groups/wa/read-more';

const words = (n: number) => Array.from({ length: n }, (_, i) => `palabra${i}`).join(' ');

describe('readMoreCut (Leer más, como WhatsApp Web)', () => {
  it('no corta un mensaje normal', () => {
    expect(readMoreCut('hola')).toBeNull();
    expect(readMoreCut('a'.repeat(READ_MORE_MAX_CHARS))).toBeNull();
    expect(readMoreCut(Array(READ_MORE_MAX_LINES).fill('x').join('\n'))).toBeNull();
  });

  it('corta un texto largo en un espacio, sin partir palabras', () => {
    const text = words(300);
    const cut = readMoreCut(text);
    expect(cut).not.toBeNull();
    expect(cut!).toBeLessThanOrEqual(READ_MORE_KEEP_CHARS);
    expect(text[cut!]).toBe(' ');
    expect(text.slice(0, cut!)).toMatch(/palabra\d+$/);
  });

  it('corta por renglones aunque el texto sea corto', () => {
    const text = Array.from({ length: READ_MORE_MAX_LINES + 5 }, (_, i) => `renglón ${i}`).join('\n');
    const cut = readMoreCut(text)!;
    expect(text.slice(0, cut).split('\n')).toHaveLength(READ_MORE_KEEP_LINES);
  });

  it('no deja una mención ni un link por la mitad', () => {
    const text = `${'x '.repeat(445)}@5491100000000 https://example.com/una/ruta/larga ${'y '.repeat(400)}`;
    const cut = readMoreCut(text)!;
    expect(text[cut]).toMatch(/\s/);
    const last = text.slice(0, cut).split(/\s+/).pop();
    expect(['x', '@5491100000000', 'https://example.com/una/ruta/larga']).toContain(last);
  });

  it('nunca corta adentro de un bloque ```', () => {
    const text = `Intro corta\n\`\`\`\n${'código '.repeat(300)}\n\`\`\`\nfin`;
    const cut = readMoreCut(text)!;
    expect(text.slice(0, cut)).toBe('Intro corta');
  });

  it('una sola palabra enorme se corta igual', () => {
    expect(readMoreCut('z'.repeat(5000))).toBe(READ_MORE_KEEP_CHARS);
  });
});
