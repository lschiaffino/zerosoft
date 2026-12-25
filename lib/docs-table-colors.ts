/**
 * Color de fondo de las celdas de una tabla simple de Docs. El bloque guarda `cell_bg`: una matriz del
 * mismo tamaño que `rows` con el nombre del color de cada celda ('' = sin fondo). Pintar una fila o una
 * columna pinta sus celdas; una fila nueva hereda el color de las columnas pintadas enteras (y una
 * columna nueva, el de las filas pintadas enteras), así una columna de color sigue siéndolo al crecer.
 * Sin dependencias: lo usan el editor, el saneado del servidor y la lectura.
 */
import { DOCS_COLOR_NAMES, type DocsColorName } from './docs-types';

export type TableBgScope = 'cell' | 'row' | 'col';

const NAMES = new Set<string>(DOCS_COLOR_NAMES);

/** El color de una celda, o '' si el valor no es uno de los colores de Docs. */
export function tableBgColor(value: unknown): DocsColorName | '' {
  return typeof value === 'string' && NAMES.has(value) ? (value as DocsColorName) : '';
}

/** La matriz de fondos al tamaño de la tabla (lo que falta va sin fondo; lo que sobra se descarta). */
export function bgMatrix(value: unknown, rowCount: number, cols: number): string[][] {
  const src = Array.isArray(value) ? value : [];
  return Array.from({ length: Math.max(0, rowCount) }, (_, r) => {
    const row = Array.isArray(src[r]) ? (src[r] as unknown[]) : [];
    return Array.from({ length: Math.max(0, cols) }, (_, c) => tableBgColor(row[c]));
  });
}

export function hasTableBg(bg: string[][] | undefined | null): boolean {
  return Boolean(bg?.some((row) => row.some(Boolean)));
}

/** Para guardar: la matriz al tamaño de la tabla, o undefined si ninguna celda tiene fondo. */
export function normalizeCellBg(value: unknown, rowCount: number, cols: number): string[][] | undefined {
  if (!Array.isArray(value)) return undefined;
  const bg = bgMatrix(value, rowCount, cols);
  return hasTableBg(bg) ? bg : undefined;
}

/** Pinta (o despinta, con '') una celda, su fila o su columna. */
export function paintTableBg(bg: string[][], scope: TableBgScope, r: number, c: number, color: string): string[][] {
  const value = tableBgColor(color);
  return bg.map((row, ri) => row.map((cell, ci) => ((scope === 'cell' ? ri === r && ci === c : scope === 'row' ? ri === r : ci === c) ? value : cell)));
}

/** El color que comparte toda la celda, fila o columna ('' si no hay o si no es parejo). */
export function tableBgAt(bg: string[][], scope: TableBgScope, r: number, c: number): string {
  if (scope === 'cell') return bg[r]?.[c] ?? '';
  const cells = scope === 'row' ? (bg[r] ?? []) : bg.map((row) => row[c] ?? '');
  return cells.length > 0 && cells.every((x) => x === cells[0]) ? cells[0] : '';
}

/**
 * La matriz de fondos después de una operación de la tabla (insertar, borrar, mover o duplicar fila o
 * columna: las mismas funciones de lib/docs-table-ops.ts sirven para las dos matrices). Si la operación
 * sumó una fila o una columna vacía, hereda el color de las columnas o filas pintadas enteras.
 */
export function transformTableBg(bg: string[][], op: (matrix: string[][]) => string[][]): string[][] {
  const next = op(bg.map((row) => [...row]));
  const oldCols = bg[0]?.length ?? 0;
  const newCols = next[0]?.length ?? 0;
  if (next.length === bg.length + 1 && newCols === oldCols && bg.length > 0) {
    const colColor = Array.from({ length: oldCols }, (_, c) => tableBgAt(bg, 'col', 0, c));
    if (colColor.some(Boolean)) {
      // Con una columna pareja ninguna fila vieja está toda vacía: la vacía es la nueva.
      const at = next.findIndex((row) => row.every((x) => !x));
      if (at >= 0) next[at] = colColor.map((x) => x);
    }
  } else if (newCols === oldCols + 1 && next.length === bg.length && oldCols > 0) {
    const rowColor = bg.map((_, r) => tableBgAt(bg, 'row', r, 0));
    if (rowColor.some(Boolean)) {
      // Con una fila pareja ninguna columna vieja está toda vacía: la vacía es la nueva.
      const at = Array.from({ length: newCols }, (_, c) => c).find((c) => next.every((row) => !row[c]));
      if (at !== undefined) {
        next.forEach((row, r) => {
          row[at] = rowColor[r];
        });
      }
    }
  }
  return next;
}
