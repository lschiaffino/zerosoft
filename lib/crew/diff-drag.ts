/**
 * Arrastrar el + de una línea del diff para elegir el rango de una nota, como en GitHub. Dada la fila donde empezó el
 * arrastre (`pivot`) y la fila bajo el puntero (`target`), devuelve el rango que se puede elegir: avanza desde el
 * pivote hacia el puntero y se detiene en la primera fila que no es código, que es de otro bloque (hunk) o que pasa
 * el tope de líneas por nota. Nunca salta filas.
 */
export function dragRange(
  rows: { keys: ReadonlyArray<string | null>; hunks: ReadonlyArray<number> },
  pivot: number,
  target: number,
  max: number,
): [number, number] {
  const dir = target < pivot ? -1 : 1;
  let reach = pivot;
  while (reach !== target) {
    const next = reach + dir;
    if (next < 0 || next >= rows.keys.length) break;
    if (!rows.keys[next] || rows.hunks[next] !== rows.hunks[pivot]) break;
    if (Math.abs(next - pivot) + 1 > max) break;
    reach = next;
  }
  return [Math.min(pivot, reach), Math.max(pivot, reach)];
}

/** Cuánto hay que dejar el dedo quieto sobre el + para empezar a elegir un rango (en una pantalla táctil). */
export const LONG_PRESS_MS = 450;
/** Cuánto se puede mover el dedo (en px) durante la espera sin que cuente como scroll. */
export const LONG_PRESS_SLOP = 10;

/** ¿El dedo se movió lo bastante desde donde apoyó como para que sea un scroll y no una pulsación larga? */
export function pressMoved(from: { x: number; y: number }, to: { x: number; y: number }, slop = LONG_PRESS_SLOP): boolean {
  return Math.hypot(to.x - from.x, to.y - from.y) > slop;
}
