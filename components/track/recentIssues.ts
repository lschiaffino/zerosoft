/**
 * Issues vistos hace poco, por persona y por navegador (localStorage): solo los IDs, del más reciente al más viejo.
 * Los títulos no se guardan: Track › Search los pide al mostrarlos, con el acceso de ese momento.
 */
export const RECENT_MAX = 12;

const key = (userId: string) => `zs.track.recent.${userId}`;

/** `id` pasa al frente, sin repetirse, y la lista no pasa del tope. */
export function pushRecent(list: readonly string[], id: string, max = RECENT_MAX): string[] {
  if (!id) return list.slice(0, max);
  return [id, ...list.filter((x) => x !== id)].slice(0, max);
}

export function readRecent(userId: string): string[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(key(userId)) ?? '[]') as unknown;
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

export function rememberRecent(userId: string, id: string): void {
  try {
    window.localStorage.setItem(key(userId), JSON.stringify(pushRecent(readRecent(userId), id)));
  } catch {
    /* sin localStorage (modo privado): no se recuerda */
  }
}

export function clearRecent(userId: string): void {
  try {
    window.localStorage.removeItem(key(userId));
  } catch {
    /* nada que borrar */
  }
}
