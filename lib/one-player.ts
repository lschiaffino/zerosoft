import { useEffect } from 'react';

/**
 * Un solo sonido a la vez en Lines e Inbox, como en WhatsApp: al empezar una nota de voz, un audio o un video (en la
 * burbuja o en el visor), se pausa el que estaba sonando. Solo cuentan los elementos marcados con `data-one-player`:
 * el audio de una llamada o de una sala de Talk no se toca. Lo que va sin sonido (los GIF, en bucle) no pausa nada ni
 * se pausa.
 */
export const ONE_PLAYER_ATTR = 'data-one-player';

/** Atributos para un <audio>/<video> de un chat. */
export const onePlayerProps = { [ONE_PLAYER_ATTR]: '' } as Record<string, string>;

type Media = Pick<HTMLMediaElement, 'paused' | 'muted' | 'hasAttribute'>;

/** Los que hay que pausar cuando empieza `started`: los otros marcados que suenan. */
export function othersToPause<T extends Media>(started: T, all: Iterable<T>): T[] {
  if (started.muted || !started.hasAttribute(ONE_PLAYER_ATTR)) return [];
  return Array.from(all).filter((m) => m !== started && !m.paused && !m.muted && m.hasAttribute(ONE_PLAYER_ATTR));
}

const installed = new WeakSet<Document>();

/** Escucha (una vez por documento) el "play" de cualquier medio marcado; el evento no burbujea, va en captura. */
export function installOnePlayer(doc: Document): void {
  if (installed.has(doc)) return;
  installed.add(doc);
  doc.addEventListener(
    'play',
    (e) => {
      const el = e.target;
      if (!(el instanceof HTMLMediaElement)) return;
      for (const m of othersToPause(el, doc.querySelectorAll<HTMLMediaElement>(`[${ONE_PLAYER_ATTR}]`))) m.pause();
    },
    true,
  );
}

/** Para los componentes que muestran audio o video de un chat. */
export function useOnePlayer(): void {
  useEffect(() => installOnePlayer(document), []);
}
