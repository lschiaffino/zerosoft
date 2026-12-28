/**
 * Hiring: mover un elemento de una lista una posición (preguntas del
 * formulario de postulación, etapas del pipeline). Puro, sin efectos.
 */

/** Devuelve una copia con el elemento `i` movido `delta` lugares; la misma lista si no se puede. */
export function moveAt<T>(list: readonly T[], i: number, delta: -1 | 1): T[] {
  const j = i + delta;
  if (!Number.isInteger(i) || i < 0 || i >= list.length || j < 0 || j >= list.length) return [...list];
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}
