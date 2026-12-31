'use client';

import { ListCache } from '@/lib/conditional-fetch';
import type { ThreadProps } from './ChatThread';

/**
 * Lo que muestra un chat de Lines abierto (lo mismo que arma la página /app/lines/inbox/[id]), para abrirlo desde la
 * lista sin pedir la página entera (components/groups/ClientChat.tsx).
 *
 * - Un chat que ya se vio en esta pestaña aparece en el acto con la última copia (la deja el chat al cerrarse) y se
 *   pone al día cuando llega la nueva.
 * - Al apoyar el mouse sobre una fila o apretarla, el pedido sale antes del clic (`prefetchChat`).
 *
 * Solo en memoria, en esta pestaña: nada queda guardado en el navegador.
 */
export type ChatPage = ThreadProps;
/** 'locked': un chat que quien mira bloqueó y la carpeta está cerrada (lib/chat-lock.ts): pide el PIN. */
export type ChatPageResult = { state: 'ok'; data: ChatPage } | { state: 'gone' } | { state: 'locked' } | { state: 'error' };

/** Chats recordados (los últimos abiertos). */
const MAX_CHATS = 20;
/** Un pedido adelantado (al pasar el mouse) sirve para abrir el chat durante este lapso. */
export const PREFETCH_FRESH_MS = 10_000;
/** Mensajes que se recuerdan por chat (los últimos). */
const KEEP_MESSAGES = 200;

const copies = new ListCache<ChatPage>(MAX_CHATS);
const inflight = new Map<string, { at: number; p: Promise<ChatPageResult> }>();

export function cachedChat(id: string): ChatPage | undefined {
  return copies.get(id);
}

/** La copia de un chat al cerrarlo (con lo que llegó mientras estaba abierto). Sin lo que todavía no salió. */
export function rememberChat(data: ChatPage, isTemp: (id: string) => boolean = () => false): void {
  copies.set(data.chat.id, { ...data, messages: data.messages.filter((m) => !isTemp(m.id)).slice(-KEEP_MESSAGES) });
}

export function forgetChat(id: string): void {
  copies.delete(id);
  inflight.delete(id);
}

/** Para los tests. */
export function resetChatCache(): void {
  copies.clear();
  inflight.clear();
}

function request(id: string, fetcher: typeof fetch): Promise<ChatPageResult> {
  return fetcher(`/api/groups/chats/${encodeURIComponent(id)}?part=page`, { credentials: 'same-origin', headers: { accept: 'application/json' } })
    .then(async (r): Promise<ChatPageResult> => {
      if (r.ok) return { state: 'ok', data: (await r.json()) as ChatPage };
      if (r.status === 423) return { state: 'locked' };
      return r.status === 404 || r.status === 403 ? { state: 'gone' } : { state: 'error' };
    })
    .catch((): ChatPageResult => ({ state: 'error' }));
}

/** Adelanta el pedido de un chat (intención de abrirlo). Uno por chat cada PREFETCH_FRESH_MS. */
export function prefetchChat(id: string, now = Date.now(), fetcher: typeof fetch = fetch): void {
  const hit = inflight.get(id);
  if (hit && now - hit.at < PREFETCH_FRESH_MS) return;
  const p = request(id, fetcher);
  inflight.set(id, { at: now, p });
  void p.then((res) => {
    if (res.state === 'ok') rememberChat(res.data);
    else if (res.state === 'gone' || res.state === 'locked') copies.delete(id);
  });
}

/**
 * El chat al abrirlo: el pedido adelantado si es reciente, si no uno nuevo. Lo que llega queda como la copia del
 * chat; un chat que ya no existe (o que ya no se ve) se olvida.
 */
export function loadChat(id: string, now = Date.now(), fetcher: typeof fetch = fetch): Promise<ChatPageResult> {
  const hit = inflight.get(id);
  inflight.delete(id);
  const p = hit && now - hit.at < PREFETCH_FRESH_MS ? hit.p : request(id, fetcher);
  return p.then((res) => {
    if (res.state === 'ok') rememberChat(res.data);
    else if (res.state === 'gone' || res.state === 'locked') copies.delete(id);
    return res;
  });
}
