/**
 * Inbox › Compartidos conmigo: "como lo tiene quien compartió". Los hilos que la dueña tiene fijados van primero; el
 * resto queda en el orden en que venía (actividad más nueva primero). Puro.
 */
export function byOwnerOrder<T extends { ownerPinned: boolean }>(items: T[]): T[] {
  return [...items.filter((x) => x.ownerPinned), ...items.filter((x) => !x.ownerPinned)];
}

/** ¿Hay algo de la organización de la dueña para mostrar? Sin nada, el botón no aparece. */
export function hasOwnerOrder(items: Array<{ ownerPinned: boolean; ownerFolders: string[] }>): boolean {
  return items.some((x) => x.ownerPinned || x.ownerFolders.length > 0);
}

export const OWNER_ORDER_KEY = 'zs-inbox-shared-owner-order';

/** El orden propio: lo que quien mira se fijó para sí va primero; el resto, por actividad. Puro. */
export function byMyOrder<T extends { myPinned: boolean }>(items: T[]): T[] {
  return [...items.filter((x) => x.myPinned), ...items.filter((x) => !x.myPinned)];
}
