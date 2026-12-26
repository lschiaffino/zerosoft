/**
 * "Marcar todo como leído" de WhatsApp Web, en la pestaña No leídos de Lines e
 * Inbox (components/groups/wa/MarkAllRead.tsx): recorre la lista con su cursor,
 * junta los chats que siguen sin leer y los marca en tandas con la acción en
 * masa de cada app (app/api/groups/chats/bulk, app/api/inbox/threads).
 */

/** Cuántos chats se marcan como mucho de una vez (si hay más, el botón queda para otra pasada). */
export const MARK_ALL_MAX = 2000;
/** Páginas como mucho: un cursor que no avanza no deja el recorrido dando vueltas. */
const MAX_PAGES = 100;

export interface MarkAllPage<T> {
  rows: T[];
  next: string | null;
}

/**
 * Los ids sin leer de toda la lista, en orden y sin repetir. `fetchPage('')` es la primera página. null si una
 * página no llegó (no se marca nada a medias). `complete` es false si quedó en el tope.
 */
export async function collectUnreadIds<T extends { id: string }>(
  fetchPage: (cursor: string) => Promise<MarkAllPage<T> | null>,
  isUnread: (row: T) => boolean,
  max = MARK_ALL_MAX,
): Promise<{ ids: string[]; complete: boolean } | null> {
  const seen = new Set<string>();
  const ids: string[] = [];
  let cursor = '';
  for (let i = 0; i < MAX_PAGES; i++) {
    const page = await fetchPage(cursor);
    if (!page) return null;
    for (const row of page.rows) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      if (!isUnread(row)) continue;
      ids.push(row.id);
      if (ids.length >= max) return { ids, complete: false };
    }
    if (!page.next || page.next === cursor || page.rows.length === 0) return { ids, complete: true };
    cursor = page.next;
  }
  return { ids, complete: false };
}

/**
 * Todo el recorrido: junta los no leídos y los marca en tandas de `batch` con `mark` (true si la tanda salió).
 * `marked` son los que quedaron leídos (para deshacer); `error` si una página o una tanda falló.
 */
export async function markAllRead<T extends { id: string }>(opts: {
  fetchPage: (cursor: string) => Promise<MarkAllPage<T> | null>;
  isUnread: (row: T) => boolean;
  mark: (ids: string[]) => Promise<boolean>;
  batch: number;
  max?: number;
}): Promise<{ marked: string[]; complete: boolean; error: boolean }> {
  const found = await collectUnreadIds(opts.fetchPage, opts.isUnread, opts.max);
  if (!found) return { marked: [], complete: false, error: true };
  const marked: string[] = [];
  for (const ids of inBatches(found.ids, opts.batch)) {
    if (!(await opts.mark(ids))) return { marked, complete: false, error: true };
    marked.push(...ids);
  }
  return { marked, complete: found.complete, error: false };
}

/** La lista en tandas de `size` (la acción en masa acepta hasta 200 en Lines y 500 en Inbox). */
export function inBatches<T>(list: readonly T[], size: number): T[][] {
  const n = Math.max(1, Math.floor(size));
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}
