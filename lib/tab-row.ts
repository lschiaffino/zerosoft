/**
 * Filas de pestañas que se deslizan de costado (.ui-tabs, .app-tabs, la nav de ajustes en el teléfono): adónde
 * correr la fila para que una pestaña quede a la vista. Del lado donde hay más pestañas el borde se esfuma
 * (32px, styles/app-shared.css); una pestaña pegada a ese borde quedaría con el texto esfumado.
 */

/** Lo que el foco del teclado deja libre junto a un borde que se esfuma (32px), con un poco de aire. */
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
 * El scrollLeft que deja la pestaña a la vista, o null si no hace falta moverla.
 * - `center` (la activa, en reposo: al entrar, al llegar la letra, al cambiar el ancho): la fila se mueve solo si
 *   la pestaña está cortada por el borde de la fila, y entonces la centra. Si ya se ve entera, aunque roce un
 *   borde esfumado, la fila no se mueve: en reposo sigue arrancando con la primera pestaña entera, sea cual sea
 *   la letra (Retro usa la del sistema).
 * - `nearest` (el foco del teclado): corre lo justo para que quede entera y fuera del borde esfumado.
 */
export function tabRowTarget(b: TabRowBox, how: 'center' | 'nearest'): number | null {
  const max = b.scrollWidth - b.clientWidth;
  if (max <= 1) return null;
  const end = b.start + b.width;
  const s0 = b.scrollLeft;
  if (how === 'center') {
    if (b.start >= s0 - 0.5 && end <= s0 + b.clientWidth + 0.5) return null;
    return Math.min(max, Math.max(0, b.start - (b.clientWidth - b.width) / 2));
  }
  const clear = b.start >= s0 + (s0 > 1 ? TAB_ROW_EDGE : 0) - 0.5 && end <= s0 + b.clientWidth - (s0 < max - 1 ? TAB_ROW_EDGE : 0) + 0.5;
  if (clear) return null;
  const target = b.start < s0 + TAB_ROW_EDGE ? b.start - TAB_ROW_EDGE : end - b.clientWidth + TAB_ROW_EDGE;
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
