'use client';

import { useEffect, useRef, useState } from 'react';
import { LOTTIE_MAX_FILE, lottieFromBytes, type LottieData } from '@/lib/wa-lottie';
import { StickerMissing } from './MediaParts';

/** Lo que usamos de lottie-web light (sin expresiones: no ejecuta código de la animación). */
interface LottieAnimation {
  destroy(): void;
  goToAndStop(value: number, isFrame?: boolean): void;
}
interface LottiePlayer {
  loadAnimation(o: { container: Element; renderer: 'svg'; loop: boolean; autoplay: boolean; animationData: LottieData; rendererSettings?: Record<string, unknown> }): LottieAnimation;
}

let player: Promise<LottiePlayer> | null = null;
/** lottie-web se baja recién con el primer sticker Lottie, una sola vez. */
function loadPlayer(): Promise<LottiePlayer> {
  player ??= import('lottie-web/build/player/lottie_light').then((m: { default?: unknown }) => (m.default ?? m) as LottiePlayer);
  player.catch(() => {
    player = null;
  });
  return player;
}

type State = 'idle' | 'loading' | 'playing' | 'still' | 'failed';

/**
 * Sticker animado de WhatsApp hecho con Lottie (application/was), en Lines y en Inbox: chico y sin burbuja como los
 * demás stickers. El archivo y lottie-web se bajan cuando el sticker se acerca a la pantalla; con movimiento reducido
 * queda quieto en el primer cuadro. Si algo falla (el archivo, la animación o el reproductor), el lugar del sticker.
 */
export function LottieSticker({ url, label, missingLabel }: { url: string; label: string; missingLabel: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const [state, setState] = useState<State>('idle');

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let cancelled = false;
    let anim: LottieAnimation | null = null;
    setState('idle');

    async function start(container: HTMLElement) {
      setState('loading');
      try {
        const res = await fetch(url, { credentials: 'same-origin' });
        if (!res.ok || Number(res.headers.get('content-length') || 0) > LOTTIE_MAX_FILE) throw new Error('lottie_fetch');
        const data = await lottieFromBytes(new Uint8Array(await res.arrayBuffer()));
        if (!data) throw new Error('lottie_data');
        const lottie = await loadPlayer();
        if (cancelled) return;
        const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
        container.replaceChildren();
        anim = lottie.loadAnimation({ container, renderer: 'svg', loop: true, autoplay: !still, animationData: data, rendererSettings: { preserveAspectRatio: 'xMidYMid meet' } });
        if (still) anim.goToAndStop(0, true);
        setState(still ? 'still' : 'playing');
      } catch {
        if (!cancelled) setState('failed');
      }
    }

    const target = el.querySelector<HTMLElement>('.wa-lottie') ?? el;
    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver === 'undefined') void start(target);
    else {
      io = new IntersectionObserver(
        (entries) => {
          if (!entries.some((e) => e.isIntersecting)) return;
          io?.disconnect();
          io = null;
          void start(target);
        },
        { rootMargin: '300px' },
      );
      io.observe(el);
    }
    return () => {
      cancelled = true;
      io?.disconnect();
      anim?.destroy();
    };
  }, [url]);

  if (state === 'failed') return <StickerMissing label={missingLabel} />;
  return (
    <span ref={box} className="wa-image is-sticker is-lottie" role="img" aria-label={label} aria-busy={state === 'idle' || state === 'loading'} data-testid="lottie-sticker" data-state={state}>
      <span className="wa-lottie" aria-hidden="true" />
    </span>
  );
}
