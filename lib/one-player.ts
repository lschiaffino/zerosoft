import type { SyntheticEvent } from 'react';

/**
 * Un solo sonido a la vez en Lines e Inbox, como en WhatsApp: al empezar una nota de voz, un audio o un video (en la
 * burbuja o en el visor), se pausa el que estaba sonando. Solo cuentan los elementos marcados con `data-one-player`:
 * el audio de una llamada o de una sala de Talk no se toca. Lo que va sin sonido (los GIF, en bucle) no pausa nada ni
 * se pausa.
 *
 * Cada elemento marcado lo hace en su propio `onPlay` (el que ya usa React para los eventos de medios, que no
 * burbujean). Un listener de captura en el documento no alcanzaba en la app: en CI el video del visor sonaba encima.
 */
export const ONE_PLAYER_ATTR = 'data-one-player';

type Media = Pick<HTMLMediaElement, 'paused' | 'muted' | 'hasAttribute'>;

/** Los que hay que pausar cuando empieza `started`: los otros marcados que suenan. */
export function othersToPause<T extends Media>(started: T, all: Iterable<T>): T[] {
  if (started.muted || !started.hasAttribute(ONE_PLAYER_ATTR)) return [];
  return Array.from(all).filter((m) => m !== started && !m.paused && !m.muted && m.hasAttribute(ONE_PLAYER_ATTR));
}

/** Pausa los otros medios marcados del documento que suenan. */
export function pauseOthers(started: HTMLMediaElement): void {
  for (const m of othersToPause(started, started.ownerDocument.querySelectorAll<HTMLMediaElement>(`[${ONE_PLAYER_ATTR}]`))) m.pause();
}

/** Para un <audio>/<video> de un chat: la marca y el `onPlay` que pausa los otros. Un `onPlay` propio llama a `pauseOthers`. */
export const onePlayerProps = {
  [ONE_PLAYER_ATTR]: '',
  onPlay: (e: SyntheticEvent<HTMLMediaElement>) => pauseOthers(e.currentTarget),
} as const;
