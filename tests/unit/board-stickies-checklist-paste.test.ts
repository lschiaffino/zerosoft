import { describe, expect, it } from 'vitest';
import { parseBulkStickies } from '@/lib/board-stickies';

describe('board-stickies: pegar una checklist de Markdown', () => {
  it('saca la viñeta y la casilla juntas ("- [ ] ", "* [x] ", "1. [ ] ")', () => {
    const drafts = parseBulkStickies('- [ ] Comprar dominio\n* [x] Mandar propuesta #ventas\n1. [ ] Revisar contrato\n- [X] Listo');
    expect(drafts.map((d) => d.text)).toEqual(['Comprar dominio', 'Mandar propuesta', 'Revisar contrato', 'Listo']);
    expect(drafts[1].tags).toEqual(['ventas']);
  });

  it('acepta "+ " como viñeta de Markdown', () => {
    expect(parseBulkStickies('+ Idea suelta\n+ [ ] Tarea').map((d) => d.text)).toEqual(['Idea suelta', 'Tarea']);
  });

  it('no toca el texto que solo se parece a una viñeta', () => {
    expect(parseBulkStickies('+1 a la idea\n-5 grados\n[link] sin espacio\n- [link] con viñeta').map((d) => d.text)).toEqual([
      '+1 a la idea',
      '-5 grados',
      '[link] sin espacio',
      '[link] con viñeta',
    ]);
  });
});
