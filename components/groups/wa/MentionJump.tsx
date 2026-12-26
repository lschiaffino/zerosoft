'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useTranslations } from 'next-intl';
import { addPending, unreadMentionIds } from '@/lib/wa-mention-jump';

/** Un mensaje de la conversación, en orden: si lo mandaste vos y si es uno que entró y te menciona o responde a uno tuyo. */
export interface MentionJumpItem {
  id: string;
  own: boolean;
  mention: boolean;
}

/**
 * Las menciones sin leer de un grupo (lib/wa-mention-jump.ts) y el botón "@" que lleva a cada una, como WhatsApp:
 *
 * - al abrir, las que están desde el separador de lo sin leer (`markId`);
 * - mientras se lee más arriba, las que llegan;
 * - una sale cuando se ve en pantalla, al ir a ella con el botón o al llegar al final; todas, al mandar algo.
 *
 * `chatKey`: el chat abierto (Inbox reusa el componente al cambiar de chat). Los mensajes llevan id `m-<id>`.
 */
export function useMentionJump({
  chatKey,
  markId,
  items,
  atBottom,
  scroller,
}: {
  chatKey: string;
  markId: string | null | undefined;
  items: readonly MentionJumpItem[];
  atBottom: boolean;
  scroller: RefObject<HTMLElement | null>;
}): { pending: string[]; take: () => string | undefined } {
  const [pending, setPending] = useState<string[]>([]);
  const state = useRef<{ key: string; seeded: string; known: Set<string> } | null>(null);
  const atBottomRef = useRef(atBottom);
  atBottomRef.current = atBottom;

  useEffect(() => {
    const order = items.map((i) => i.id);
    let s = state.current;
    if (!s || s.key !== chatKey) {
      // Otro chat: lo cargado hasta ahora no es nuevo.
      s = state.current = { key: chatKey, seeded: '', known: new Set(order) };
      setPending([]);
    }
    if (markId && s.seeded !== markId) {
      s.seeded = markId;
      const seed = unreadMentionIds(items, markId, (i) => i.mention);
      if (seed.length) setPending((p) => addPending(p, seed, order));
    }
    const fresh = items.filter((i) => !s.known.has(i.id));
    if (!fresh.length) return;
    for (const i of fresh) s.known.add(i.id);
    // Mandaste algo: lo de antes ya lo leíste (como el separador de lo sin leer).
    if (fresh.some((i) => i.own)) {
      setPending([]);
      return;
    }
    const arrived = fresh.filter((i) => i.mention).map((i) => i.id);
    if (arrived.length && !atBottomRef.current) setPending((p) => addPending(p, arrived, order));
  }, [chatKey, markId, items]);

  // Llegar abajo de todo es haber leído todo (solo al llegar: al abrir, la conversación arranca abajo hasta que se
  // acomoda en el separador, y eso no lee nada).
  const wasAtBottom = useRef(atBottom);
  useEffect(() => {
    const arrived = atBottom && !wasAtBottom.current;
    wasAtBottom.current = atBottom;
    if (arrived) setPending((p) => (p.length ? [] : p));
  }, [atBottom]);

  // La que se ve en pantalla queda leída. Se empieza a mirar un momento después: al abrir, el chat todavía se está
  // acomodando en el separador y una mención que pasa por la pantalla en ese salto no se leyó.
  const pendingKey = pending.join(',');
  useEffect(() => {
    const root = scroller.current;
    if (!pending.length || !root || typeof IntersectionObserver === 'undefined') return;
    let io: IntersectionObserver | null = null;
    const t = window.setTimeout(() => {
      io = new IntersectionObserver(
        (entries) => {
          const seen = entries
            .filter((e) => e.isIntersecting && (e.intersectionRatio >= 0.5 || e.intersectionRect.height >= root.clientHeight * 0.4))
            .map((e) => (e.target as HTMLElement).id.slice(2));
          if (seen.length) setPending((p) => p.filter((id) => !seen.includes(id)));
        },
        { root, threshold: [0, 0.5, 1] },
      );
      for (const id of pending) {
        const el = document.getElementById(`m-${id}`);
        if (el && root.contains(el)) io.observe(el);
      }
    }, 400);
    return () => {
      window.clearTimeout(t);
      io?.disconnect();
    };
  }, [pendingKey, scroller]); // eslint-disable-line react-hooks/exhaustive-deps

  const take = useCallback(() => {
    const id = pending[0];
    if (id) setPending((p) => p.filter((x) => x !== id));
    return id;
  }, [pending]);

  return { pending, take };
}

/** El botón "@", arriba del de ir al final, con cuántas menciones sin leer quedan. */
export function MentionJumpButton({ count, onJump, raised }: { count: number; onJump: () => void; raised: boolean }) {
  const t = useTranslations('groups.wa');
  if (count <= 0) return null;
  const label = t('toMention', { n: count });
  return (
    <button type="button" className={`wa-to-end wa-to-mention${raised ? ' is-raised' : ''}`} onClick={onJump} aria-label={label} title={label} data-testid="to-mention">
      <span className="wa-to-mention-at" aria-hidden="true">
        @
      </span>
      {count > 1 && (
        <span className="wa-to-end-n" data-testid="to-mention-count">
          {count}
        </span>
      )}
    </button>
  );
}
