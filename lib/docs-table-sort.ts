/**
 * Ordenar una tabla simple por una columna (sin pasarla a base de datos). Puro: el editor arma con
 * `tableSortOrder` una permutación de filas y la aplica a la vez al texto y a los fondos.
 *   - La fila de encabezado no se mueve.
 *   - Natural y sin distinguir mayúsculas ni tildes: "item 2" antes que "item 10", "árbol" junto a "arbol".
 *   - Las celdas vacías van al final en los dos sentidos; empates, en el orden de antes.
 */

export type TableSortDir = 'asc' | 'desc';

/** El orden nuevo de las filas: `order[i]` es el índice viejo de la fila que queda en la posición i. */
export function tableSortOrder(texts: string[][], col: number, dir: TableSortDir, headerRow: boolean, locale?: string): number[] {
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
  const start = headerRow ? 1 : 0;
  const keyed = texts.slice(start).map((row, i) => ({ i: i + start, key: (row[col] ?? '').replace(/\s+/g, ' ').trim() }));
  keyed.sort((a, b) => {
    if (!a.key || !b.key) return a.key ? -1 : b.key ? 1 : a.i - b.i;
    const c = collator.compare(a.key, b.key);
    return (dir === 'asc' ? c : -c) || a.i - b.i;
  });
  return [...Array.from({ length: start }, (_, i) => i), ...keyed.map((k) => k.i)];
}

/** Aplica el orden a una matriz (texto o fondos); una fila que falta queda vacía. */
export function applyRowOrder<T>(matrix: T[][], order: number[]): T[][] {
  return order.map((i) => [...(matrix[i] ?? [])]);
}

/** Si el orden no cambia nada (ya estaba ordenada). */
export function isIdentityOrder(order: number[]): boolean {
  return order.every((v, i) => v === i);
}
