/**
 * Lo sin leer dentro de una conversación, como WhatsApp, para Lines (components/groups/ChatThread.tsx) e Inbox
 * (components/inbox/wa/WaConversation.tsx):
 *
 * - `unreadMarkFor`: dónde va el separador "N mensajes sin leer" al abrir el chat (antes del primero de los últimos
 *   `n` que entraron). Con menos entrantes cargados que `n`, va antes del primero que hay.
 * - `unseenAfter`: cuántos entraron después del último que se vio abajo de todo (el número del botón para ir al
 *   final, mientras se lee más arriba).
 */

export interface UnreadMark {
  /** El mensaje antes del cual va el separador. */
  id: string;
  /** Cuántos estaban sin leer al abrir. */
  n: number;
}

export function unreadMarkFor<M extends { id: string }>(messages: readonly M[], n: number, incoming: (m: M) => boolean): UnreadMark | null {
  if (!Number.isFinite(n) || n <= 0) return null;
  const inc = messages.filter(incoming);
  if (inc.length === 0) return null;
  return { id: inc[Math.max(0, inc.length - n)].id, n };
}

/** Los entrantes que siguen a `lastSeenId`. Sin ese mensaje en la lista (otro chat, se recargó), 0. */
export function unseenAfter<M extends { id: string }>(messages: readonly M[], lastSeenId: string, incoming: (m: M) => boolean): number {
  if (!lastSeenId) return 0;
  let i = messages.length - 1;
  let n = 0;
  for (; i >= 0 && messages[i].id !== lastSeenId; i--) if (incoming(messages[i])) n++;
  return i < 0 ? 0 : n;
}
