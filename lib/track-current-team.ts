/**
 * Track — el team que la persona tiene abierto (su página o la de uno de sus issues), para ⌘K.
 *
 * Lo publica el sidebar de Track (components/track/TrackBranch), que lo saca de la lista de teams que el
 * servidor le dio a esta persona: un team privado al que no entra nunca llega acá, aunque esté parada en su URL.
 * Lo lee la paleta (components/app/CommandSearch) para ofrecer lo que es de ese team ("Borrados hace poco").
 */
export interface CurrentTrackTeam {
  id: string;
  name: string;
  /** Ruta de su página (/app/track/team/WEB). */
  href: string;
}

let current: CurrentTrackTeam | null = null;
const listeners = new Set<() => void>();

export function setCurrentTrackTeam(next: CurrentTrackTeam | null): void {
  if (current?.id === next?.id && current?.name === next?.name && current?.href === next?.href) return;
  current = next;
  for (const fn of listeners) fn();
}

export function getCurrentTrackTeam(): CurrentTrackTeam | null {
  return current;
}

export function subscribeCurrentTrackTeam(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
