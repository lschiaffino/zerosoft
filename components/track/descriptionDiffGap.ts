import type { TextSegment } from '@/lib/docs-diff';

/**
 * En el diff de la descripción, una palabra quitada y la que la reemplaza salen pegadas ("~~First~~Second"):
 * el diff parte por palabras y el espacio queda afuera del par. Devuelve true si `seg` es un cambio que sigue a
 * otro cambio del tipo contrario sin espacio entre los dos: ahí va un aire (solo visual, el texto no cambia).
 */
export function runsIntoPrevious(prev: TextSegment | undefined, seg: TextSegment): boolean {
  if (!prev || prev.op === 'eq' || seg.op === 'eq' || prev.op === seg.op) return false;
  if (!prev.text || !seg.text) return false;
  return !/\s$/.test(prev.text) && !/^\s/.test(seg.text);
}
