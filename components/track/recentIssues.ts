/**
 * Issues vistos hace poco, por persona y workspace: viven en el servidor (/api/track/issues/recent,
 * lib/track-recent.ts), así siguen a la persona entre dispositivos y Borrar los vacía en todos. Los títulos no se
 * guardan: Track › Search y ⌘K los piden al mostrarlos, con el acceso de ese momento.
 *
 * Abrir un issue no escribe en la base cada vez (Turso cobra por fila escrita, docs/perf-budgets.md): el navegador
 * junta los abiertos en una cola (localStorage) y la sube en un solo pedido, como mucho cada RECENT_FLUSH_MS, al
 * ocultarse la página y antes de leer la lista (⌘K, Search). Recorrer issues con J/K es un pedido, no uno por issue.
 *
 * Antes la lista vivía solo en el navegador (`zs.track.recent.<id>`): la que quede se suma detrás de la cola, se sube
 * una vez y se borra.
 */
export const RECENT_URL = '/api/track/issues/recent';
export const RECENT_MAX = 12;
/** Cada cuánto, como mucho, se sube la cola de vistos al abrir issues. */
export const RECENT_FLUSH_MS = 30_000;

const legacyKey = (userId: string) => `zs.track.recent.${userId}`;
const pendingKey = (userId: string) => `zs.track.recentPending.${userId}`;
const flushedKey = (userId: string) => `zs.track.recentFlushedAt.${userId}`;

/** Los IDs guardados en el navegador, del más reciente al más viejo (vacío si no hay o no se pueden leer). */
export function parseLocalRecent(raw: string | null): string[] {
  try {
    const list = JSON.parse(raw ?? '[]') as unknown;
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 64).slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

/** `id` pasa al frente, sin repetirse, y la lista no pasa del tope. */
export function pushRecent(list: readonly string[], id: string, max = RECENT_MAX): string[] {
  if (!id) return list.slice(0, max);
  return [id, ...list.filter((x) => x !== id)].slice(0, max);
}

/** La cola sin repetidos y hasta el tope: lo nuevo primero, lo viejo detrás. */
export function mergeLocal(newer: readonly string[], older: readonly string[], max = RECENT_MAX): string[] {
  return [...new Set([...newer, ...older])].slice(0, max);
}

function read(k: string): string | null {
  try {
    return window.localStorage.getItem(k);
  } catch {
    return null;
  }
}

function write(k: string, v: string | null): void {
  try {
    if (v === null) window.localStorage.removeItem(k);
    else window.localStorage.setItem(k, v);
  } catch {
    /* sin localStorage (modo privado): se sube igual en el momento, sin cola */
  }
}

/** La cola pendiente, con la lista vieja del navegador detrás (que se borra al pasarla a la cola). */
function takeLegacy(userId: string): string[] {
  const pending = parseLocalRecent(read(pendingKey(userId)));
  const legacy = parseLocalRecent(read(legacyKey(userId)));
  if (!legacy.length) return pending;
  const merged = mergeLocal(pending, legacy);
  write(pendingKey(userId), JSON.stringify(merged));
  write(legacyKey(userId), null);
  return merged;
}

/**
 * Sube la cola en un pedido. Con `keepalive` (la página se cierra) no se espera la respuesta y la cola queda: la
 * próxima subida la repite y el servidor no escribe si el orden ya es ese. Si falla la red también queda.
 */
async function flush(userId: string, extra: string[] = [], keepalive = false): Promise<void> {
  const ids = mergeLocal(extra, takeLegacy(userId));
  if (!ids.length) return;
  write(flushedKey(userId), String(Date.now()));
  const sent = JSON.stringify(ids);
  const req = fetch(RECENT_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ids }),
    keepalive,
  });
  if (keepalive) {
    req.catch(() => undefined);
    return;
  }
  try {
    await req;
    // Contestó (aunque sea 404: nada que la persona vea): la cola se vacía si no cambió mientras tanto.
    const now = read(pendingKey(userId));
    if (now === null || now === sent) write(pendingKey(userId), null);
  } catch {
    /* sin red: la cola queda para la próxima */
  }
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();
const listening = new Set<string>();

function listen(userId: string): void {
  if (listening.has(userId)) return;
  listening.add(userId);
  const out = () => void flush(userId, [], true);
  window.addEventListener('pagehide', out);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') out();
  });
}

/** Sube lo pendiente (y la lista vieja del navegador) y espera la respuesta. Se llama antes de leer la lista. */
export function syncRecent(userId: string): Promise<void> {
  const t = timers.get(userId);
  if (t) clearTimeout(t);
  timers.delete(userId);
  return flush(userId);
}

/** Anota el issue como visto ahora: entra a la cola y se sube con la próxima tanda. */
export function rememberRecent(userId: string, id: string): void {
  if (!id) return;
  const pending = pushRecent(takeLegacy(userId), id);
  write(pendingKey(userId), JSON.stringify(pending));
  if (read(pendingKey(userId)) === null) {
    void flush(userId, [id]); // sin localStorage no hay cola: se sube en el momento
    return;
  }
  listen(userId);
  if (timers.has(userId)) return;
  const wait = RECENT_FLUSH_MS - (Date.now() - Number(read(flushedKey(userId)) ?? 0));
  if (wait <= 0) {
    void flush(userId);
    return;
  }
  timers.set(
    userId,
    setTimeout(() => {
      timers.delete(userId);
      void flush(userId);
    }, wait),
  );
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
export function clearRecent(userId: string): Promise<boolean> {
  write(pendingKey(userId), null);
  write(legacyKey(userId), null);
  return fetch(RECENT_URL, { method: 'DELETE' }).then(
    (r) => r.ok,
    () => false,
  );
}
