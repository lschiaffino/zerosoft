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

/**
 * Tono por chat, como "Notificaciones personalizadas" de WhatsApp en el teléfono: cada chat puede sonar distinto, o
 * no sonar (sin silenciarlo: sigue contando no leídos y avisando en el ícono). También es de este navegador.
 */
export const CHAT_TONES = ['default', 'chime', 'pop', 'bell', 'ping', 'none'] as const;
export type ChatTone = (typeof CHAT_TONES)[number];

export const CHAT_TONES_KEY = 'zs.wa.tones';

/** Chats con tono propio que se recuerdan: los más viejos se olvidan primero. */
const TONES_MAX = 500;

export function isChatTone(v: unknown): v is ChatTone {
  return typeof v === 'string' && (CHAT_TONES as readonly string[]).includes(v);
}

/** Lo guardado → { chat: tono } (solo los que no son el de siempre). Lo roto o desconocido se ignora. */
export function parseChatTones(raw: string | null | undefined): Record<string, ChatTone> {
  if (!raw) return {};
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const out: Record<string, ChatTone> = {};
  for (const [id, tone] of Object.entries(v as Record<string, unknown>)) {
    if (id && id.length <= 120 && isChatTone(tone) && tone !== 'default') out[id] = tone;
  }
  return out;
}

/** El tono de un chat (el de siempre si no eligió otro). */
export function chatToneOf(tones: Readonly<Record<string, ChatTone>>, id: string): ChatTone {
  return tones[id] ?? 'default';
}

/** Cambia el tono de un chat y devuelve lo que se guarda (null: no queda nada guardado). */
export function withChatTone(tones: Readonly<Record<string, ChatTone>>, id: string, tone: ChatTone): string | null {
  const next: Record<string, ChatTone> = { ...tones };
  delete next[id];
  if (tone !== 'default') next[id] = tone;
  const ids = Object.keys(next);
  for (const old of ids.slice(0, Math.max(0, ids.length - TONES_MAX))) delete next[old];
  return Object.keys(next).length ? JSON.stringify(next) : null;
}

/**
 * Qué tono suena para los chats que recibieron algo: el del primero que tenga uno (en el orden de la lista). Si
 * todos están en "Ninguno", null: no suena.
 */
export function cueToneFor(fresh: readonly string[], tones: Readonly<Record<string, ChatTone>>): Exclude<ChatTone, 'none'> | null {
  for (const id of fresh) {
    const tone = chatToneOf(tones, id);
    if (tone !== 'none') return tone;
  }
  return null;
}
