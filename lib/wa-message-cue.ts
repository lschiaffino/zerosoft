/**
 * Lines e Inbox: enterarse de un mensaje nuevo con la pestaña en segundo plano, como en WhatsApp Web: la cuenta de
 * no leídos en el título de la pestaña y en el ícono, y un sonido corto cuando llega algo.
 *
 * Acá va lo puro: qué chats recibieron algo nuevo entre dos lecturas de la lista y cómo se escribe el título. El
 * sonido y el ícono viven en components/groups/wa/useMessageCue.ts. Nada de esto escribe en la base: la preferencia
 * del sonido es de este navegador (localStorage), como la de WhatsApp Web.
 */

/** Lo que hace falta de una fila de la lista (un chat de Lines o una conversación de Inbox). */
export interface CueRow {
  id: string;
  unread: number;
  muted: boolean;
  /** Fecha del último mensaje (ISO), o null si todavía no tiene. */
  at: string | null;
}

/** Lo visto hasta ahora: los no leídos de cada chat y la fecha más nueva de todas. */
export interface CueMemory {
  unread: Map<string, number>;
  newest: string;
}

/** Chats que se recuerdan: de sobra para una lista paginada, sin crecer para siempre. */
const MEMORY_MAX = 2000;

export function emptyCueMemory(): CueMemory {
  return { unread: new Map(), newest: '' };
}

/**
 * Los chats con un mensaje nuevo desde la lectura anterior, y la memoria puesta al día.
 *
 * Cuenta un chat cuando no está silenciado, tiene más no leídos que antes y su último mensaje es más nuevo que todo
 * lo visto. Así no suena al abrir la app (la primera lectura solo deja la memoria), ni al marcar un chat como no
 * leído a mano (la fecha no cambia), ni al cambiar de pestaña o de filtro y ver filas viejas por primera vez.
 */
export function newMessageChats(memory: CueMemory | null, rows: readonly CueRow[]): { fresh: string[]; memory: CueMemory } {
  const next: CueMemory = { unread: new Map(memory?.unread ?? []), newest: memory?.newest ?? '' };
  const fresh: string[] = [];
  for (const r of rows) {
    const at = r.at ?? '';
    if (memory && !r.muted && at > memory.newest && r.unread > (memory.unread.get(r.id) ?? 0)) fresh.push(r.id);
    next.unread.delete(r.id);
    next.unread.set(r.id, r.unread);
    if (at > next.newest) next.newest = at;
  }
  // Los más viejos de la memoria se van primero (el Map guarda el orden en que se tocaron).
  for (const id of next.unread.keys()) {
    if (next.unread.size <= MEMORY_MAX) break;
    next.unread.delete(id);
  }
  return { fresh, memory: next };
}

/** El título de la pestaña con la cuenta adelante, como "(3) WhatsApp". */
export function titleWithUnread(count: number, title: string): string {
  const n = Math.max(0, Math.floor(count) || 0);
  return n > 0 ? `(${n > 99 ? '99+' : n}) ${title}` : title;
}

/** Lo que va escrito en el punto del ícono: la cuenta, "99+" pasado ese número, o nada. */
export function badgeText(count: number): string {
  const n = Math.max(0, Math.floor(count) || 0);
  if (!n) return '';
  return n > 99 ? '99+' : String(n);
}

/** Preferencia del sonido en este navegador. Sin nada guardado, suena (como WhatsApp Web). */
export const CUE_SOUND_KEY = 'zs.wa.sound';

export function cueSoundOn(stored: string | null | undefined): boolean {
  return stored !== 'off';
}

/** Lapso mínimo entre dos sonidos: una ráfaga de mensajes suena una vez. */
export const CUE_SOUND_GAP_MS = 3000;

export function mayPlayCue(lastPlayedAt: number, now: number): boolean {
  return now - lastPlayedAt >= CUE_SOUND_GAP_MS;
}
