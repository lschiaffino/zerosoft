/**
 * CRM — "Deshacer" de los boards de leads y de tickets (el de deals tiene el
 * suyo en DealsBoard, con historial de etapas). Puro: lo usan los boards y
 * los tests.
 */

/** Cuánto queda el toast "Deshacer" en pantalla (igual que en el board de deals). */
export const BOARD_UNDO_MS = 8000;

/**
 * Se ofrece deshacer solo entre dos etapas abiertas. Calificar, descalificar
 * y cerrar tienen sus propios efectos (motivo, conversión, cierre del ticket)
 * y ya se piensan antes; volver de ahí es "Reabrir".
 */
export function undoableBoardMove(fromKind: string, toKind: string): boolean {
  return fromKind === 'open' && toKind === 'open';
}

/**
 * Columnas con `itemId` vuelto a `stageId` en la posición `index` (o al final
 * si la columna es más corta). Saca la tarjeta de donde esté ahora y ajusta
 * los contadores. Si la tarjeta o la etapa no están, devuelve `cols` igual.
 * `patch` se aplica a la tarjeta movida: al deshacer lleva su `position`
 * guardada, porque la copia en pantalla puede venir de un refresh que ya la
 * había puesto arriba de la otra columna (y el próximo deshacer mandaría esa).
 */
export function restoreBoardItem<T extends { id: string }, C extends { id: string; count: number }>(
  cols: readonly C[],
  items: (c: C) => readonly T[],
  withItems: (c: C, next: T[], delta: number) => C,
  itemId: string,
  stageId: string,
  index: number,
  // Sin T: un `Partial<T>` (aun con NoInfer) fija T antes de leer `items`, y la tarjeta queda en { id }.
  patch?: { position?: number },
): C[] {
  const from = cols.find((c) => items(c).some((x) => x.id === itemId));
  const found = from && items(from).find((x) => x.id === itemId);
  const item = found && patch ? { ...found, ...patch } : found;
  if (!from || !item || !cols.some((c) => c.id === stageId) || from.id === stageId) return [...cols];
  return cols.map((c) => {
    if (c.id === from.id) return withItems(c, items(c).filter((x) => x.id !== itemId), -1);
    if (c.id === stageId) {
      const next = [...items(c)];
      next.splice(Math.max(0, Math.min(index, next.length)), 0, item);
      return withItems(c, next, 1);
    }
    return c;
  });
}
