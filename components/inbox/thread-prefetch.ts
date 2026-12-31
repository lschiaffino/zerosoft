'use client';

import { fetchIfChanged, type Conditional } from '@/lib/conditional-fetch';

/**
 * Inbox: el pedido de una conversación sale al apretar su fila, antes de soltar el botón, como en Lines
 * (components/groups/chat-cache.ts). Entre apretar y soltar pasan unos 100 ms: el chat abre ese rato antes.
 *
 * Solo al apretar (no al pasar el mouse): abrir una conversación pone al día sus datos de WhatsApp en el servidor,
 * y eso no tiene que pasar por rozar una fila. Uno por conversación cada PREFETCH_FRESH_MS; en memoria, en esta pestaña.
 */
export const PREFETCH_FRESH_MS = 10_000;
const MAX_INFLIGHT = 8;

const inflight = new Map<string, { at: number; p: Promise<Conditional<unknown>> }>();

export const threadUrl = (id: string) => `/api/inbox/threads/${id}`;

/** Adelanta el pedido de una conversación (se apretó su fila). */
export function prefetchThread(id: string, now = Date.now(), fetcher: (url: string) => Promise<Conditional<unknown>> = (url) => fetchIfChanged<unknown>(url, null)): void {
  const hit = inflight.get(id);
  if (hit && now - hit.at < PREFETCH_FRESH_MS) return;
  inflight.delete(id);
  inflight.set(id, { at: now, p: fetcher(threadUrl(id)) });
  // Filas apretadas que nunca se abrieron (se arrastró, se soltó afuera): no se juntan para siempre.
  for (const key of inflight.keys()) {
    if (inflight.size <= MAX_INFLIGHT) break;
    inflight.delete(key);
  }
}

/** El pedido adelantado de una conversación, si es de recién; se entrega una sola vez. null: hay que pedirla. */
export function takePrefetched<T>(id: string, now = Date.now()): Promise<Conditional<T>> | null {
  const hit = inflight.get(id);
  if (!hit) return null;
  inflight.delete(id);
  return now - hit.at < PREFETCH_FRESH_MS ? (hit.p as Promise<Conditional<T>>) : null;
}

/** Para los tests. */
export function resetThreadPrefetch(): void {
  inflight.clear();
}
