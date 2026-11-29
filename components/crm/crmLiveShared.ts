/**
 * CRM en vivo, lo compartido por todos los sondeos de la pestaña
 * (useCrmLive): la última firma de los nombres de propiedades y opciones que se
 * vio, así un cambio recarga una sola vez aunque lo vean dos sondeos; y cuántos
 * sondeos de tabla o ficha hay activos (con alguno, el de solo ajustes espera).
 */
export const liveShared = { labels: null as string | null, active: 0 };

/** Nueva firma de nombres: true si cambió desde la última que vio la pestaña (la primera solo se guarda). */
export function labelsChanged(next: string | undefined): boolean {
  if (!next) return false;
  const changed = liveShared.labels !== null && liveShared.labels !== next;
  liveShared.labels = next;
  return changed;
}
