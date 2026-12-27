/**
 * "Llegar a cero" en Lines (components/groups/wa/LinesZeroDialog.tsx), lo mismo que el de Inbox (lib/inbox/zero.ts):
 * recorre la lista abierta con su cursor, junta los chats (sin repetir) y elige los no fijados cuya última actividad es
 * más vieja que el corte, hasta ZERO_MAX. Los cortes y qué chat entra son los de Inbox (lib/inbox/zero-rules.ts).
 * Sin base de datos: lo usa el navegador.
 */
import { ZERO_AGES, ZERO_MAX, zeroCutoff, zeroPicks, type ZeroAge } from './inbox/zero-rules';
import type { MarkAllPage } from './wa-mark-all-read';

export interface ZeroRow {
  id: string;
  pinned: boolean;
  lastMessageAt: string | null;
}

/** Cuántos chats recorre como mucho (como Inbox): más allá, el conteo dice que hay más. */
export const ZERO_SCAN_MAX = 5000;
/** Páginas como mucho: un cursor que no avanza no deja el recorrido dando vueltas. */
const MAX_PAGES = 100;

/** Toda la lista, en orden y sin repetir. null si una página no llegó. `complete` es false si quedó en el tope. */
export async function collectZeroRows<T extends ZeroRow>(fetchPage: (cursor: string) => Promise<MarkAllPage<T> | null>, max = ZERO_SCAN_MAX): Promise<{ rows: ZeroRow[]; complete: boolean } | null> {
  const seen = new Set<string>();
  const rows: ZeroRow[] = [];
  let cursor = '';
  for (let i = 0; i < MAX_PAGES; i++) {
    const page = await fetchPage(cursor);
    if (!page) return null;
    for (const r of page.rows) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      rows.push({ id: r.id, pinned: r.pinned, lastMessageAt: r.lastMessageAt });
      if (rows.length >= max) return { rows, complete: false };
    }
    if (!page.next || page.next === cursor || page.rows.length === 0) return { rows, complete: true };
    cursor = page.next;
  }
  return { rows, complete: false };
}

/**
 * Los que entran con un corte: ids hasta `max` y si quedaron más afuera (más de `max`, o una lista que no se recorrió
 * entera y podría tener más).
 */
export function zeroIds(rows: readonly ZeroRow[], age: ZeroAge, opts: { now?: Date; complete?: boolean; max?: number } = {}): { ids: string[]; more: boolean } {
  const cutoff = zeroCutoff(age, opts.now ?? new Date());
  const max = opts.max ?? ZERO_MAX;
  const picked = rows.filter((r) => zeroPicks(r, cutoff)).map((r) => r.id);
  return { ids: picked.slice(0, max), more: picked.length > max || opts.complete === false };
}

export { ZERO_AGES, ZERO_MAX, type ZeroAge };
