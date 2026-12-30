/**
 * Un solo sonido a la vez en Lines e Inbox, como en WhatsApp: al empezar una nota de voz, un audio o un video (en la
 * burbuja o en el visor), se pausa el que estaba sonando. Solo cuentan los elementos marcados con `data-one-player`:
 * el audio de una llamada o de una sala de Talk no se toca. Lo que va sin sonido (los GIF, en bucle) no pausa nada ni
 * se pausa.
 *
 * Cada elemento marcado escucha su propio "play" con un listener nativo puesto desde su ref (`onePlayerRef`). Ni un
 * listener de captura en el documento ni el `onPlay` de React alcanzaban en la app: en CI el video del visor (que
 * arranca solo) sonaba encima de la nota de voz. "playing" también cuenta: es el que llega cuando arranca de verdad.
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

/**
 * Para un medio que arranca solo (el video del visor): pausa los otros apenas se monta, sin esperar su "play". En CI
 * el "play" del video del visor no alcanzaba para pausar la nota de voz; al montarlo, ya no suena nada más.
 */
export function startsOnItsOwnRef(el: HTMLMediaElement | null): (() => void) | undefined {
  if (!el) return undefined;
  pauseOthers(el);
  return watchOnePlayer(el);
}

/** Escucha el arranque de `el` (nativo) y pausa los otros; devuelve con qué dejar de escuchar. */
export function watchOnePlayer(el: HTMLMediaElement): () => void {
  const onStart = () => pauseOthers(el);
  el.addEventListener('play', onStart);
  el.addEventListener('playing', onStart);
  return () => {
    el.removeEventListener('play', onStart);
    el.removeEventListener('playing', onStart);
  };
}

/** Ref de un <audio>/<video> de un chat (React 19: la limpieza que devuelve se llama al desmontarlo). */
export function onePlayerRef(el: HTMLMediaElement | null): (() => void) | undefined {
  return el ? watchOnePlayer(el) : undefined;
}

/** El video del visor (arranca solo): la marca y la ref que pausa lo otro al montarlo. */
export const autoPlayerProps = {
  [ONE_PLAYER_ATTR]: '',
  ref: startsOnItsOwnRef,
} as const;

/** Para un <audio>/<video> de un chat sin ref propia: la marca y la ref que pausa los otros. Con ref propia, `watchOnePlayer` en un efecto. */
export const onePlayerProps = {
  [ONE_PLAYER_ATTR]: '',
  ref: onePlayerRef,
} as const;
