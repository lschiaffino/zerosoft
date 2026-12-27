import { describe, expect, it } from 'vitest';
import { bgMatrix, hasTableBg, normalizeCellBg, paintTableBg, tableBgAt, tableBgColor, transformTableBg } from '@/lib/docs-table-colors';
import { deleteCol, deleteRow, duplicateRow, insertCol, insertRow, moveCol, moveRow } from '@/lib/docs-table-ops';
import { sanitizeBlocks } from '@/lib/docs-sanitize';
import { docsBlockSchema } from '@/lib/docs-schema';
import { blocksToHtmlBody } from '@/lib/docs-html-export';

const empty = (r: number, c: number) => bgMatrix(undefined, r, c);

describe('Docs: fondo de las celdas de una tabla', () => {
  it('solo valen los colores de Docs', () => {
    expect(tableBgColor('yellow')).toBe('yellow');
    expect(tableBgColor('yellow_bg')).toBe('');
    expect(tableBgColor('url(x)')).toBe('');
    expect(tableBgColor(3)).toBe('');
  });

  it('la matriz se ajusta al tamaño de la tabla', () => {
    expect(bgMatrix([['red', 'nope', 'blue', 'green'], 'x', ['gray']], 2, 3)).toEqual([
      ['red', '', 'blue'],
      ['', '', ''],
    ]);
    expect(normalizeCellBg([['', '']], 1, 2)).toBeUndefined();
    expect(normalizeCellBg('no', 1, 2)).toBeUndefined();
    expect(normalizeCellBg([['', 'pink']], 2, 2)).toEqual([['', 'pink'], ['', '']]);
    expect(hasTableBg(empty(2, 2))).toBe(false);
  });

  it('pinta una celda, una fila o una columna, y las despinta', () => {
    let bg = paintTableBg(empty(3, 3), 'cell', 1, 1, 'red');
    expect(bg).toEqual([['', '', ''], ['', 'red', ''], ['', '', '']]);
    bg = paintTableBg(bg, 'row', 0, 2, 'blue');
    expect(bg[0]).toEqual(['blue', 'blue', 'blue']);
    bg = paintTableBg(bg, 'col', 0, 2, 'green');
    expect(bg.map((r) => r[2])).toEqual(['green', 'green', 'green']);
    expect(tableBgAt(bg, 'col', 0, 2)).toBe('green');
    expect(tableBgAt(bg, 'row', 0, 0)).toBe('');
    expect(tableBgAt(bg, 'cell', 1, 1)).toBe('red');
    bg = paintTableBg(bg, 'col', 0, 2, '');
    expect(bg.map((r) => r[2])).toEqual(['', '', '']);
    // Un color que no existe despinta.
    expect(paintTableBg(bg, 'cell', 1, 1, 'fucsia')[1][1]).toBe('');
  });

  it('los fondos acompañan a mover, duplicar y borrar filas y columnas', () => {
    const bg = [
      ['red', '', ''],
      ['', 'blue', ''],
      ['', '', 'green'],
    ];
    expect(transformTableBg(bg, (m) => moveRow(m, 0, 2))).toEqual([['', 'blue', ''], ['', '', 'green'], ['red', '', '']]);
    expect(transformTableBg(bg, (m) => moveCol(m, 2, 0))).toEqual([['', 'red', ''], ['', '', 'blue'], ['green', '', '']]);
    expect(transformTableBg(bg, (m) => deleteRow(m, 1))).toEqual([['red', '', ''], ['', '', 'green']]);
    expect(transformTableBg(bg, (m) => deleteCol(m, 0))).toEqual([['', ''], ['blue', ''], ['', 'green']]);
    expect(transformTableBg(bg, (m) => duplicateRow(m, 1))[2]).toEqual(['', 'blue', '']);
    // La matriz original no se toca.
    expect(bg[0]).toEqual(['red', '', '']);
  });

  it('una fila nueva hereda las columnas pintadas enteras; una columna nueva, las filas pintadas enteras', () => {
    const cols = paintTableBg(paintTableBg(empty(2, 3), 'col', 0, 1, 'yellow'), 'cell', 0, 0, 'red');
    expect(transformTableBg(cols, (m) => insertRow(m, 1))).toEqual([
      ['red', 'yellow', ''],
      ['', 'yellow', ''],
      ['', 'yellow', ''],
    ]);
    expect(transformTableBg(cols, (m) => insertRow(m, 2))[2]).toEqual(['', 'yellow', '']);
    const rows = paintTableBg(empty(2, 2), 'row', 1, 0, 'blue');
    expect(transformTableBg(rows, (m) => insertCol(m, 0))).toEqual([
      ['', '', ''],
      ['blue', 'blue', 'blue'],
    ]);
    // Sin nada parejo, lo nuevo entra sin fondo.
    const one = paintTableBg(empty(2, 2), 'cell', 0, 0, 'red');
    expect(transformTableBg(one, (m) => insertRow(m, 0))).toEqual([['', ''], ['red', ''], ['', '']]);
  });
});

describe('Docs: el servidor sanea los fondos de celda', () => {
  const table = (extra: Record<string, unknown>) => ({ id: 't', type: 'table' as const, content: '', rows: [['a', 'b'], ['c', 'd']], ...extra });

  it('quedan al tamaño de la tabla y con colores válidos', () => {
    const [out] = sanitizeBlocks([table({ cell_bg: [['red', 'javascript:alert(1)', 'blue'], ['', 'green'], ['pink']] })]);
    expect(out.cell_bg).toEqual([['red', ''], ['', 'green']]);
  });

  it('sin ningún fondo, o fuera de una tabla, el campo se va', () => {
    expect(sanitizeBlocks([table({ cell_bg: [['', ''], ['', '']] })])[0].cell_bg).toBeUndefined();
    const [para] = sanitizeBlocks([{ id: 'p', type: 'paragraph', content: 'x', cell_bg: [['red']] }]);
    expect(para.cell_bg).toBeUndefined();
    expect(sanitizeBlocks([table({})])[0]).not.toHaveProperty('cell_bg');
  });

  it('el esquema acepta la matriz y rechaza una desmedida', () => {
    expect(docsBlockSchema.safeParse(table({ cell_bg: [['red', ''], ['', 'blue']] })).success).toBe(true);
    expect(docsBlockSchema.safeParse(table({ cell_bg: [Array(21).fill('red')] })).success).toBe(false);
    expect(docsBlockSchema.safeParse(table({ cell_bg: 'red' })).success).toBe(false);
  });

  it('el export HTML lleva el fondo de cada celda', () => {
    const html = blocksToHtmlBody([table({ cell_bg: [['', 'yellow'], ['red', '']] })], { sanitize: (h) => h });
    expect(html).toMatch(/<th style="background:#[0-9a-f]{6};color:#37352f">b<\/th>/);
    expect(html).toMatch(/<td style="background:#[0-9a-f]{6};color:#37352f">c<\/td>/);
    expect(html).toContain('<td>d</td>');
  });
});
