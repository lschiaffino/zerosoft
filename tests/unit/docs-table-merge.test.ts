import { inflateSync } from 'zlib';
import { describe, expect, it } from 'vitest';
import { clearCovered, mergeAt, mergeRange, normalizeCellMerges, normalizeMerges, spanGrid, transformMerges, unmergeAt, type TableMerge } from '@/lib/docs-table-merge';
import { deleteCol, deleteRow, duplicateCol, duplicateRow, insertCol, insertRow, moveRow } from '@/lib/docs-table-ops';
import { sanitizeBlocks } from '@/lib/docs-sanitize';
import { blocksToHtmlBody } from '@/lib/docs-html-export';
import { blocksToMarkdown } from '@/lib/docs-markdown';
import { blocksToPdf } from '@/lib/docs-pdf';
import { sanitizeDocsHtml } from '@/lib/docs-sanitize';
import { docsBlockSchema } from '@/lib/docs-schema';
import type { DocsBlock } from '@/lib/docs-types';

const grid = (r: number, c: number) => Array.from({ length: r }, (_, i) => Array.from({ length: c }, (_, j) => `${i}${j}`));
const table = (extra: Partial<DocsBlock> = {}): DocsBlock => ({ id: 't', type: 'table', content: '', cells: 'html', rows: grid(3, 3), ...extra });

describe('Docs: celdas combinadas en tablas', () => {
  it('normaliza: dentro de la tabla, de más de una celda y sin pisarse', () => {
    expect(normalizeMerges([[0, 0, 1, 2], [0, 1, 2, 1], [2, 2, 1, 1], [1, 1, 5, 1], [0, 0, 1], 'x', [1.5, 0, 1, 2]], 3, 3)).toEqual([[0, 0, 1, 2]]);
    expect(normalizeMerges(null, 3, 3)).toEqual([]);
    expect(normalizeCellMerges([[2, 2, 1, 1]], 3, 3)).toBeUndefined();
    expect(normalizeCellMerges([[1, 1, 2, 2]], 3, 3)).toEqual([[1, 1, 2, 2]]);
  });

  it('arma la grilla de spans: ancla con su tamaño y las demás tapadas', () => {
    const g = spanGrid([[0, 1, 2, 2]], 3, 3);
    expect(g[0][1]).toMatchObject({ covered: false, rowSpan: 2, colSpan: 2 });
    expect(g[0][2]).toMatchObject({ covered: true, anchor: [0, 1] });
    expect(g[1][2]).toMatchObject({ covered: true, anchor: [0, 1] });
    expect(g[1][0]).toMatchObject({ covered: false, rowSpan: 1, colSpan: 1 });
    expect(mergeAt([[0, 1, 2, 2]], 1, 2)).toEqual([0, 1, 2, 2]);
    expect(mergeAt([[0, 1, 2, 2]], 2, 2)).toBeNull();
  });

  it('combina un rango: el texto pasa al ancla y las demás quedan vacías', () => {
    const rows = [['a', '', 'c'], ['d', 'e', 'f']];
    const out = mergeRange(rows, [], 1, 1, 0, 0);
    expect(out.merges).toEqual([[0, 0, 2, 2]]);
    expect(out.rows).toEqual([['a\nd\ne', '', 'c'], ['', '', 'f']]);
    // Un rango de una celda no hace nada.
    expect(mergeRange(rows, [], 1, 1, 1, 1).merges).toEqual([]);
  });

  it('un rango que toca otra combinación crece hasta cubrirla entera', () => {
    const rows = grid(3, 3);
    const first = mergeRange(rows, [], 1, 1, 2, 2);
    const out = mergeRange(first.rows, first.merges, 0, 0, 1, 1);
    expect(out.merges).toEqual([[0, 0, 3, 3]]);
    expect(out.rows[0][0].split('\n')).toEqual(['00', '01', '02', '10', '11', '12', '21', '22', '20']);
  });

  it('separar deja el texto en el ancla', () => {
    expect(unmergeAt([[0, 0, 2, 2], [2, 0, 1, 3]], 1, 1)).toEqual([[2, 0, 1, 3]]);
    expect(unmergeAt([[0, 0, 2, 2]], 2, 2)).toEqual([[0, 0, 2, 2]]);
  });

  it('sigue a las filas y columnas: insertar adentro la agranda, afuera la corre', () => {
    const m: TableMerge[] = [[1, 1, 2, 2]];
    expect(transformMerges(m, 4, 4, (x) => insertRow(x, 0))).toEqual([[2, 1, 2, 2]]);
    expect(transformMerges(m, 4, 4, (x) => insertRow(x, 2))).toEqual([[1, 1, 3, 2]]);
    expect(transformMerges(m, 4, 4, (x) => insertRow(x, 3))).toEqual([[1, 1, 2, 2]]);
    expect(transformMerges(m, 4, 4, (x) => insertCol(x, 2))).toEqual([[1, 1, 2, 3]]);
    expect(transformMerges(m, 4, 4, (x) => deleteCol(x, 0))).toEqual([[1, 0, 2, 2]]);
    // Borrar una fila de adentro la achica; si queda de una celda, se va.
    expect(transformMerges(m, 4, 4, (x) => deleteRow(x, 2))).toEqual([[1, 1, 1, 2]]);
    expect(transformMerges([[1, 1, 2, 1]], 4, 4, (x) => deleteRow(x, 2))).toEqual([]);
    // Borrar la fila del ancla la separa (su texto ya no está).
    expect(transformMerges(m, 4, 4, (x) => deleteRow(x, 1))).toEqual([]);
  });

  it('mover una fila de adentro hacia afuera la separa; moverla entera la lleva', () => {
    const m: TableMerge[] = [[1, 0, 2, 2]];
    expect(transformMerges(m, 4, 2, (x) => moveRow(x, 2, 3))).toEqual([]);
    expect(transformMerges(m, 4, 2, (x) => moveRow(x, 0, 3))).toEqual([[0, 0, 2, 2]]);
    // El ancla bajó adentro de su propia combinación: se separa para no esconder su texto.
    expect(transformMerges(m, 4, 2, (x) => moveRow(x, 1, 2))).toEqual([]);
  });

  it('duplicar la columna del ancla adentro de la combinación no deja texto escondido', () => {
    const rows = [['a', ''], ['', '']];
    const m: TableMerge[] = [[0, 0, 2, 2]];
    const op = (x: string[][]) => duplicateCol(x, 0);
    const next = transformMerges(m, 2, 2, op);
    expect(next).toEqual([[0, 0, 2, 3]]);
    expect(clearCovered(op(rows), next)).toEqual([['a', '', ''], ['', '', '']]);
  });

  it('duplicar una fila con una combinación de costado no la agranda: la copia queda suelta', () => {
    expect(transformMerges([[0, 0, 1, 2]], 2, 2, (x) => duplicateRow(x, 0))).toEqual([[0, 0, 1, 2]]);
  });

  it('lo que llega por la API con texto en celdas tapadas lo pasa al ancla', () => {
    const [out] = sanitizeBlocks([table({ rows: [['a', 'b', 'c'], ['d', '', 'f'], ['g', 'h', 'i']], cell_merges: [[0, 0, 2, 2]] })]);
    expect(out.rows).toEqual([['a\nb\nd', '', 'c'], ['', '', 'f'], ['g', 'h', 'i']]);
  });

  it('el servidor guarda solo combinaciones válidas, y solo en tablas', () => {
    const parsed = docsBlockSchema.parse(table({ cell_merges: [[0, 0, 2, 2]] }));
    expect(parsed.cell_merges).toEqual([[0, 0, 2, 2]]);
    expect(sanitizeBlocks([table({ cell_merges: [[0, 0, 2, 2], [1, 1, 2, 2], [2, 2, 9, 9]] })])[0].cell_merges).toEqual([[0, 0, 2, 2]]);
    expect(sanitizeBlocks([table({ cell_merges: [[2, 2, 1, 1]] })])[0].cell_merges).toBeUndefined();
    expect(sanitizeBlocks([{ id: 'p', type: 'paragraph', content: 'x', cell_merges: [[0, 0, 1, 2]] }])[0].cell_merges).toBeUndefined();
  });

  it('el HTML exportado lleva rowspan y colspan; el Markdown deja el texto arriba a la izquierda', () => {
    const rows = [['Grupo', '', 'C'], ['a', 'b', 'c'], ['d', 'e', 'f']];
    const b = table({ rows, cell_merges: [[0, 0, 1, 2], [1, 2, 2, 1]] });
    const html = blocksToHtmlBody([b], { sanitize: sanitizeDocsHtml });
    expect(html).toContain('<th colspan="2">Grupo</th><th>C</th>');
    expect(html).toContain('<td>a</td><td>b</td><td rowspan="2">c</td>');
    expect(html).toContain('<tr><td>d</td><td>e</td></tr>');
    // Una celda del encabezado que baja: todo va en el cuerpo (un rowspan no cruza de thead a tbody).
    const down = blocksToHtmlBody([table({ rows, cell_merges: [[0, 2, 2, 1]] })], { sanitize: sanitizeDocsHtml });
    expect(down).not.toContain('<thead>');
    expect(down).toContain('<th rowspan="2">C</th>');
    const md = blocksToMarkdown([b]);
    expect(md).toContain('| Grupo |  | C |');
  });

  it('el PDF dibuja la tabla combinada sin romperse', async () => {
    const pdf = await blocksToPdf([table({ rows: [['Grupo', '', 'C'], ['a', 'b', 'c'], ['d', 'e', '']], cell_merges: [[0, 0, 1, 2], [1, 2, 2, 1]] })], 'Tabla');
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const text = pdf.toString('latin1');
    const streams = [...text.matchAll(/stream\n([\s\S]*?)\nendstream/g)].map((m) => {
      try {
        return inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1');
      } catch {
        return m[1];
      }
    });
    expect(streams.join('\n')).toContain('(Grupo) Tj');
  });
});
