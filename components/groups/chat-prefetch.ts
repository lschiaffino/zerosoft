/**
 * Lines: abrir un chat sin esperar al servidor. Con el puntero un momento sobre la fila (o al apretar el botón,
 * antes de soltarlo) se precarga la página entera del chat; el clic que sigue la muestra en el acto. Una precarga
 * sirve INTENT_FRESH_MS (= experimental.staleTimes.static en next.config.mjs, como IntentPrefetch). Si el chat se
 * abre con una precarga de hace más de un segundo, el hilo pide lo de ahora apenas se ve (chatPrefetchAge).
 */
import type { PrefetchKind } from 'next/dist/client/components/router-reducer/router-reducer-types';
import { INTENT_DWELL_MS, INTENT_FRESH_MS, needsPrefetch } from '@/lib/intent-prefetch';

/** PrefetchKind.FULL (el enum es interno de Next; su valor es estable). */
const FULL = 'full' as PrefetchKind;

/** Cuándo se precargó cada chat (por id) en esta pestaña. */
const prefetchedAt = new Map<string, number>();

type Prefetcher = { prefetch: (href: string, options?: { kind: PrefetchKind }) => void };

/** Precarga la página del chat si no hay una vigente. */
export function prefetchChat(router: Prefetcher, chatId: string, href: string, now = Date.now()): void {
  if (!needsPrefetch(prefetchedAt.get(chatId), now)) return;
  prefetchedAt.set(chatId, now);
  router.prefetch(href, { kind: FULL });
}

/** Hace cuánto se precargó la página con la que se abrió este chat (null: no vino de una precarga vigente). */
export function chatPrefetchAge(chatId: string, now = Date.now()): number | null {
  const at = prefetchedAt.get(chatId);
  if (at === undefined || now - at >= INTENT_FRESH_MS) return null;
  return now - at;
}

/** Lo que cambió del chat (un mensaje, leído, asignado) deja vieja su precarga: la próxima vez se pide de nuevo. */
export function forgetChatPrefetch(chatId: string): void {
  prefetchedAt.delete(chatId);
}

/** Una sola fila a la vez bajo el puntero: un solo temporizador (sobrevive a que la lista se vuelva a dibujar). */
let hoverTimer: ReturnType<typeof setTimeout> | null = null;
function cancelHover() {
  if (hoverTimer) clearTimeout(hoverTimer);
  hoverTimer = null;
}

/**
 * Handlers para la fila: precarga después de INTENT_DWELL_MS con el puntero encima (pasar de largo no precarga)
 * y en el acto al apretar el botón. Con el dedo no precarga (no hay hover y apoyar es también deslizar la lista).
 */
export function chatRowPrefetch(router: Prefetcher, chatId: string, href: string) {
  return {
    onPointerEnter: (e: { pointerType: string }) => {
      if (e.pointerType === 'touch') return;
      cancelHover();
      hoverTimer = setTimeout(() => {
        hoverTimer = null;
        prefetchChat(router, chatId, href);
      }, INTENT_DWELL_MS);
    },
    onPointerLeave: cancelHover,
    onPointerDown: (e: { pointerType: string }) => {
      // Con el dedo, apoyar es también empezar a deslizar la lista: no se precarga cada fila que se toca.
      if (e.pointerType === 'touch') return;
      cancelHover();
      prefetchChat(router, chatId, href);
    },
  };
}
