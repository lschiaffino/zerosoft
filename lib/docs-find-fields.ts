/**
 * Dónde busca Cmd+F en Docs: el título, el texto de los bloques, las celdas de las tablas simples y
 * lo que muestran las filas de las bases (en cualquier vista: tabla, board, galería, lista,
 * calendario y timeline). De las bases solo los valores de las filas, no los botones, los nombres de
 * las vistas ni los encabezados, y no el "Sin título" que se muestra cuando una fila no tiene nombre.
 */

/** Campos editables de la página (se pueden reemplazar). */
const PAGE_FIELDS = ['.docs-title', '.docs-editable', '.docs-table-cell'];

/** Lo que muestra cada fila de una base, por vista (solo lectura para buscar). */
const DB_FIELDS = [
  '.docs-db-cell-value', // tabla
  '.docs-db-bcard-title',
  '.docs-db-bcard-prop', // board
  '.docs-db-card-title',
  '.docs-db-prop-value', // galería
  '.docs-db-list-title',
  '.docs-db-list-prop', // lista y calendario
  '.docs-db-calcard-title',
  '.docs-db-tl-side-row', // timeline
].map((s) => `.docs-db-wrap ${s}`);

export const FIND_FIELDS = [...PAGE_FIELDS, ...DB_FIELDS].join(', ');

/** Campos donde buscar, en el orden de la página. */
export function findFields(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FIND_FIELDS)).filter(
    // El "Sin título" de una fila vacía es un texto de relleno, no del documento.
    (el) => !(el.classList.contains('empty') && el.closest('.docs-db-wrap')),
  );
}

/** Si el campo es de una base (se encuentra pero no se reemplaza desde la barra). */
export function isDatabaseField(el: Element): boolean {
  return !!el.closest('.docs-db-wrap');
}

/** Texto que no se ve (para lectores de pantalla, como "Estado: " en las tarjetas del board): no se busca. */
export function isHiddenText(node: Node): boolean {
  return !!node.parentElement?.closest('.sr-only');
}
