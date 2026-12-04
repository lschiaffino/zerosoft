/**
 * Dónde va el botón de dictar (DictationHost, .vc-bar) respecto del campo enfocado. Lógica pura: el hook
 * mide el DOM y esto decide. Ver useBarPosition en components/voice/DictationHost.tsx.
 */

export const BAR = 24;
export const GAP = 8;
/** Aire alrededor del botón: tampoco se apoya sobre el borde de otro campo, del pie o del diálogo. */
export const MARGIN = 4;

export interface Box {
  top: number;
  left: number;
  right: number;
  bottom: number;
}

export interface BarPos {
  top: number;
  left: number;
  /** Dentro del campo: el campo deja libre su esquina derecha (data-vc-bar, styles/voice-host.css). */
  inset: boolean;
}

/** Por fuera del campo: arriba a la derecha, abajo a la derecha, arriba a la izquierda, abajo a la izquierda. */
export function outsideCandidates(r: Box): Array<{ top: number; left: number }> {
  return [
    { top: r.top - BAR - GAP, left: r.right - BAR },
    { top: r.bottom + GAP, left: r.right - BAR },
    { top: r.top - BAR - GAP, left: r.left },
    { top: r.bottom + GAP, left: r.left },
  ];
}

/** Dentro del campo, a la derecha: centrado en un renglón de 40px; con varios renglones, a la altura del último. */
export function insetPosition(r: Box): { top: number; left: number } {
  const h = r.bottom - r.top;
  return { top: r.bottom - BAR - Math.max(4, (Math.min(h, 40) - BAR) / 2), left: r.right - BAR - 6 };
}

const overlaps = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/**
 * ¿Entra el botón ahí? Dentro de la pantalla y, en un diálogo, dentro del diálogo y sin tocar (con margen)
 * su cabecera ni su pie: el borde entre el cuerpo y la fila de botones no queda tapado.
 */
export function fitsFrame(
  c: { top: number; left: number },
  frame: { vw: number; vh: number; modal: Box | null; blocked: readonly Box[] },
): boolean {
  const { vw, vh, modal, blocked } = frame;
  if (c.top < 4 || c.left < 4 || c.top + BAR > vh - 4 || c.left + BAR > vw - 4) return false;
  if (modal && (c.top < modal.top || c.left < modal.left || c.top + BAR > modal.bottom || c.left + BAR > modal.right)) return false;
  const halo = { top: c.top - MARGIN, left: c.left - MARGIN, right: c.left + BAR + MARGIN, bottom: c.top + BAR + MARGIN };
  return !blocked.some((b) => overlaps(halo, b));
}

/**
 * Elige el lugar. `free` es la prueba que mira el DOM (otro control o texto debajo); `fitsFrame` va antes.
 * En un diálogo, si ninguna esquina de afuera sirve, el botón va dentro del campo (antes caía sobre el pie).
 */
export function pickBarPosition(opts: {
  field: Box;
  vw: number;
  vh: number;
  /** Campo de un chat: el botón siempre va adentro. */
  inset: boolean;
  modal: Box | null;
  /** Cabecera y pie del diálogo, si el campo está en uno. */
  blocked: readonly Box[];
  free: (c: { top: number; left: number }) => boolean;
}): BarPos | null {
  const { field, vw, vh, modal, blocked } = opts;
  const onScreen = (c: { top: number; left: number }) => !(c.top < 4 || c.left < 4 || c.top + BAR > vh - 4 || c.left + BAR > vw - 4);
  if (opts.inset) {
    const c = insetPosition(field);
    return onScreen(c) ? { ...c, inset: true } : null;
  }
  const out = outsideCandidates(field).find((c) => fitsFrame(c, { vw, vh, modal, blocked }) && opts.free(c));
  if (out) return { ...out, inset: false };
  if (!modal) return null;
  // Un campo de menos de un renglón (un checkbox, un campo de 20px) no tiene lugar adentro.
  if (field.bottom - field.top < BAR + 4 || field.right - field.left < BAR * 4) return null;
  const c = insetPosition(field);
  return fitsFrame(c, { vw, vh, modal, blocked }) ? { ...c, inset: true } : null;
}
