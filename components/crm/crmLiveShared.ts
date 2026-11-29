/**
 * CRM en vivo, lo compartido por todos los sondeos de la pestaña
 * (useCrmLive), sin React para poder probarlo:
 * - la última firma de los nombres de propiedades y opciones que se aplicó, así
 *   un cambio recarga una sola vez aunque lo vean dos sondeos;
 * - el número del último pedido aplicado, así una respuesta que salió antes
 *   (y llegó después) no vuelve la firma atrás;
 * - cuántos sondeos de tabla o ficha hay en la página, también pausados (un
 *   board en medio de un arrastre): con alguno, el de solo ajustes espera.
 */
export const liveShared = { labels: null as string | null, active: 0, sent: 0, applied: 0 };

/** Número de un pedido nuevo (en el orden en que salen). */
export function nextLiveRequest(): number {
  liveShared.sent += 1;
  return liveShared.sent;
}

/**
 * Nueva firma de nombres: true si cambió desde la última aplicada (la primera
 * solo se guarda). Una respuesta de un pedido más viejo que el último aplicado
 * se ignora.
 */
export function labelsChanged(next: string | undefined, request?: number): boolean {
  if (!next) return false;
  if (request !== undefined) {
    if (request < liveShared.applied) return false;
    liveShared.applied = request;
  }
  const changed = liveShared.labels !== null && liveShared.labels !== next;
  liveShared.labels = next;
  return changed;
}

/** La firma con la que el servidor armó el layout (los nombres que ya se ven). */
export function seedLabels(sig: string | undefined): void {
  if (sig) liveShared.labels = sig;
}

/**
 * Qué hace un sondeo con su respuesta: recargar por los nombres (`refresh`) y
 * avisar el cambio de datos a la vista (`change`), sin hacer dos veces lo
 * mismo: si la recarga por nombres ya es la de la vista (sin onChange propio,
 * o el mismo), no se avisa además.
 */
export function liveActions(input: { renamed: boolean; dataChanged: boolean; refreshIsChange: boolean }): { refresh: boolean; change: boolean } {
  return { refresh: input.renamed, change: input.dataChanged && !(input.renamed && input.refreshIsChange) };
}
