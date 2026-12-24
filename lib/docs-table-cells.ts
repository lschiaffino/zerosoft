/**
 * Celdas de una tabla simple de Docs. Hay dos formatos y el bloque dice cuál usa:
 *   - sin `cells`: texto plano tal cual se escribió ("a < b", "R&D"). Es el de las tablas viejas y el de
 *     quien escribe por la API sin pedir otra cosa.
 *   - `cells: 'html'`: HTML-lite, el mismo de los bloques de texto (negrita, cursiva, subrayado, tachado,
 *     código y links). El editor pasa la tabla a este formato la primera vez que se la edita.
 * Nadie adivina el formato mirando el texto: quien lee una celda pasa por `cellHtml` o `cellText`.
 * Sin dependencias: lo usan el servidor, los exports y el editor.
 */
export interface TableCellsBlock {
  rows?: string[][];
  cells?: 'html';
}

export function isRichTable(block: { cells?: unknown }): boolean {
  return block.cells === 'html';
}

/** Texto plano a HTML-lite: se escapan "&", "<" y ">"; los saltos de línea quedan como "\n". */
export function plainCellToHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&nbsp;': ' ', '&#39;': "'", '&#x27;': "'" };

/** HTML-lite a texto plano: sin etiquetas y con las entidades resueltas. */
export function htmlCellToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(amp|lt|gt|quot|nbsp|#39|#x27);/g, (m) => ENTITIES[m] ?? m)
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)));
}

/** La celda como HTML-lite, sea cual sea el formato de la tabla. */
export function cellHtml(block: { cells?: unknown }, cell: string | undefined | null): string {
  const value = cell ?? '';
  return isRichTable(block) ? value : plainCellToHtml(value);
}

/** La celda como texto plano, sea cual sea el formato de la tabla. */
export function cellText(block: { cells?: unknown }, cell: string | undefined | null): string {
  const value = cell ?? '';
  return isRichTable(block) ? htmlCellToText(value) : value;
}

/** Todas las filas como HTML-lite. */
export function htmlRows(block: TableCellsBlock): string[][] {
  return (block.rows ?? []).map((row) => row.map((cell) => cellHtml(block, cell)));
}

/** Todas las filas como texto plano. */
export function textRows(block: TableCellsBlock): string[][] {
  return (block.rows ?? []).map((row) => row.map((cell) => cellText(block, cell)));
}
