/**
 * Filas de pestañas que se deslizan de costado (.ui-tabs, .app-tabs, la nav de ajustes en el teléfono): adónde
 * correr la fila para que una pestaña quede entera a la vista. Del lado donde hay más pestañas el borde lleva
 * una sombra (28px en .ui-tabs, styles/app-shared.css) o se esfuma (40px en .ui-settings-nav); una pestaña
 * pegada a ese borde quedaría con el texto tapado.
 */

/** Lo que ocupa el borde sombreado o esfumado de una fila que sigue. */
export const TAB_ROW_EDGE = 40;

export interface TabRowBox {
  scrollLeft: number;
  clientWidth: number;
  scrollWidth: number;
  /** Borde izquierdo de la pestaña, medido desde el comienzo del contenido de la fila. */
  start: number;
  width: number;
}

/**
 * El scrollLeft que deja la pestaña entera y fuera de la sombra de un borde que sigue, o null si ya se ve así
 * (la fila no se mueve: en reposo sigue arrancando en la primera pestaña, entera). `center` la centra (la
 * activa al entrar); `nearest` corre lo justo (el foco del teclado).
 */
export function tabRowTarget(b: TabRowBox, how: 'center' | 'nearest'): number | null {
  const max = b.scrollWidth - b.clientWidth;
  if (max <= 1) return null;
  const end = b.start + b.width;
  const clear = (s: number) =>
    b.start >= s + (s > 1 ? TAB_ROW_EDGE : 0) - 0.5 && end <= s + b.clientWidth - (s < max - 1 ? TAB_ROW_EDGE : 0) + 0.5;
  if (clear(b.scrollLeft)) return null;
  const target =
    how === 'center'
      ? b.start - (b.clientWidth - b.width) / 2
      : b.start < b.scrollLeft + TAB_ROW_EDGE
        ? b.start - TAB_ROW_EDGE
        : end - b.clientWidth + TAB_ROW_EDGE;
  return Math.min(max, Math.max(0, target));
}

/** Corre `row` (solo la fila, de costado: la página no se mueve) para que `tab` quede a la vista. */
export function revealTab(row: HTMLElement, tab: HTMLElement, how: 'center' | 'nearest'): void {
  const r = row.getBoundingClientRect();
  const a = tab.getBoundingClientRect();
  const target = tabRowTarget(
    {
      scrollLeft: row.scrollLeft,
      clientWidth: row.clientWidth,
      scrollWidth: row.scrollWidth,
      start: row.scrollLeft + a.left - r.left - row.clientLeft,
      width: a.width,
    },
    how,
  );
  if (target !== null) row.scrollLeft = target;
}
