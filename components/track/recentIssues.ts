/**
 * Issues vistos hace poco, por persona y workspace: viven en el servidor (/api/track/issues/recent,
 * lib/track-recent.ts), así siguen a la persona entre dispositivos y Borrar los vacía en todos. Los títulos no se
 * guardan: Track › Search y ⌘K los piden al mostrarlos, con el acceso de ese momento.
 *
 * Antes la lista vivía en el navegador (localStorage, solo IDs, del más reciente al más viejo). La que quede se sube
 * una vez al servidor, del más viejo al más nuevo, y se borra.
 */
export const RECENT_URL = '/api/track/issues/recent';
const key = (userId: string) => `zs.track.recent.${userId}`;

function post(id: string): Promise<void> {
  return fetch(RECENT_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id }),
    keepalive: true,
  }).then(
    () => undefined,
    () => undefined,
  );
}

/** Los IDs que guardaba el navegador, del más reciente al más viejo (vacío si no hay o no se pueden leer). */
export function parseLocalRecent(raw: string | null): string[] {
  try {
    const list = JSON.parse(raw ?? '[]') as unknown;
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 64).slice(0, 12) : [];
  } catch {
    return [];
  }
}

/** Sube al servidor la lista vieja del navegador, si queda, y la borra. Se llama antes de leer o anotar. */
export async function syncRecent(userId: string): Promise<void> {
  let ids: string[] = [];
  try {
    ids = parseLocalRecent(window.localStorage.getItem(key(userId)));
    window.localStorage.removeItem(key(userId));
  } catch {
    return; // sin localStorage (modo privado): no hay nada viejo
  }
  for (const id of [...ids].reverse()) await post(id);
}

/** Anota el issue como visto ahora. Si falla la red, no se recuerda: no es un dato que valga reintentar. */
export function rememberRecent(userId: string, id: string): void {
  void syncRecent(userId).then(() => post(id));
}

/** Cuántos vistos hace poco muestra ⌘K sin tipear (Track › Search muestra todos). */
export const RECENT_CMDK_MAX = 5;

/** Filas de /api/track/issues/recent → filas de ⌘K: título, el ID a la derecha y el link al issue. */
export function recentCmdkItems(
  rows: ReadonlyArray<{ id: string; identifier: string; title: string }>,
  max = RECENT_CMDK_MAX,
): Array<{ group: 'trackRecent'; label: string; meta: string; href: string }> {
  return rows.slice(0, max).map((r) => ({
    group: 'trackRecent',
    label: r.title,
    meta: r.identifier,
    href: `/app/track/issues/${encodeURIComponent(r.id)}`,
  }));
}

/** Borra la lista de la persona en este workspace, en todos sus dispositivos. */
export function clearRecent(): Promise<boolean> {
  return fetch(RECENT_URL, { method: 'DELETE' }).then(
    (r) => r.ok,
    () => false,
  );
}
