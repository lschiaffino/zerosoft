/**
 * Dónde se estaba leyendo un chat, para volver ahí al abrirlo de nuevo (Lines e Inbox), como en Telegram o Slack.
 * Leer mensajes viejos de un chat, mirar otro y volver ya no tira al final de todo.
 *
 * - Se anota el primer mensaje a la vista (`m-<id>`) y a qué distancia del borde de arriba de la lista estaba.
 * - Abajo de todo no se anota nada: el chat se abre al final, como siempre.
 * - Solo en memoria, en esta pestaña (como components/groups/chat-cache.ts): nada queda guardado en el navegador.
 * - Los últimos 30 chats, por 30 minutos. Pasado eso, el chat vuelve a abrir al final.
 *
 * Lo que manda al abrir sigue igual: un mensaje pedido (`#m-<id>`, un resultado de búsqueda) y lo sin leer van antes.
 */
import { atBottom, pickAnchor, type Anchor } from '@/lib/scroll-anchor';

export const SPOT_MAX_CHATS = 30;
export const SPOT_TTL_MS = 30 * 60_000;

const spots = new Map<string, Anchor & { at: number }>();

/** Anota dónde se está leyendo (o lo borra con `null`: abajo de todo). */
export function saveChatSpot(key: string, spot: Anchor | null, now = Date.now()): void {
  if (!key) return;
  spots.delete(key);
  if (!spot) return;
  spots.set(key, { id: spot.id, offset: spot.offset, at: now });
  // El más viejo afuera (el Map guarda el orden en que se anotaron).
  while (spots.size > SPOT_MAX_CHATS) {
    const oldest = spots.keys().next().value;
    if (oldest === undefined) break;
    spots.delete(oldest);
  }
}

/** Dónde había quedado este chat, si fue hace menos de 30 minutos. */
export function chatSpot(key: string, now = Date.now()): Anchor | null {
  const s = spots.get(key);
  if (!s) return null;
  if (now - s.at > SPOT_TTL_MS) {
    spots.delete(key);
    return null;
  }
  return { id: s.id, offset: s.offset };
}

/** Para los tests. */
export function resetChatSpots(): void {
  spots.clear();
}

type Box = Pick<HTMLElement, 'scrollTop' | 'scrollHeight' | 'clientHeight' | 'getBoundingClientRect' | 'querySelectorAll' | 'querySelector'>;

/** El primer mensaje a la vista en la lista, o `null` si se está abajo de todo. */
export function readChatSpot(box: Box): Anchor | null {
  if (atBottom(box)) return null;
  const viewTop = box.getBoundingClientRect().top;
  const items: Array<{ id: string; top: number; bottom: number }> = [];
  for (const el of Array.from(box.querySelectorAll<HTMLElement>('[id^="m-"]'))) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    items.push({ id: el.id, top: r.top, bottom: r.bottom });
    // Alcanza con llegar al primero que se ve.
    if (r.bottom > viewTop + 0.5) break;
  }
  return pickAnchor(items, viewTop);
}

/** Deja la lista con ese mensaje donde estaba. `false` si el mensaje no está cargado (el chat abre como siempre). */
export function restoreChatSpot(box: Box, spot: Anchor): boolean {
  let el: Element | null = null;
  try {
    el = box.querySelector(`#${CSS.escape(spot.id)}`);
  } catch {
    return false;
  }
  if (!el) return false;
  const now = el.getBoundingClientRect().top - box.getBoundingClientRect().top;
  box.scrollTop = box.scrollTop + (now - spot.offset);
  return true;
}
