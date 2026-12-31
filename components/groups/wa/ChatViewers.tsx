'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useVisiblePoll } from '@/lib/use-visible-poll';
import { TYPING_FRESH_MS, VIEWER_BEAT_MS, viewerNames, type ChatViewer } from '@/lib/chat-viewers-shared';
import { PencilIcon, Person } from './icons';

/**
 * "Alguien más está respondiendo": quién más del equipo tiene abierto este chat y si está escribiendo una respuesta
 * (detección de colisiones, como Front o Missive), arriba del campo de Lines y de Inbox. Cada pocos segundos (con la
 * pestaña a la vista) manda un latido con lo propio y recibe a los demás; al cerrar el chat avisa que salió.
 *
 * `target` dice a qué chat: un chat de Lines o un hilo de Inbox (que solo se comparte con quien la dueña elige: sin
 * compartir no hay a quién avisarle y el latido se espacia). `input` es el campo donde se escribe la respuesta, para
 * saber si se está escribiendo (con texto y tocado hace poco). `replying` en falso (una nota interna) cuenta como
 * mirar, no como responder.
 */
export type ViewersTarget = { app: 'lines'; chatId: string } | { app: 'inbox'; threadId: string };

/** Sin compartir (Inbox), cada cuánto se vuelve a mirar si ya se compartió. */
const IDLE_BEAT_MS = 30_000;

function beatRequest(target: ViewersTarget, typing: boolean | null): { url: string; init: RequestInit } {
  if (target.app === 'lines') {
    const url = `/api/groups/chats/${encodeURIComponent(target.chatId)}/viewers`;
    return typing === null
      ? { url, init: { method: 'DELETE', keepalive: true } }
      : { url, init: { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ typing }) } };
  }
  const body = typing === null ? { op: 'leave', thread: target.threadId } : { op: 'viewing', thread: target.threadId, typing };
  return { url: '/api/inbox/team', init: { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: typing === null } };
}

/**
 * Avisar que se salió del chat. Al cerrar la pestaña o navegar a otra página (`unloading`), con sendBeacon: el
 * navegador lo entrega aunque la página ya no exista (un fetch con keepalive en `pagehide` a veces no llega, y la
 * marca quedaba hasta vencer). Lines lo recibe como POST { leave: true } (sendBeacon solo hace POST).
 */
function sendLeave(target: ViewersTarget, unloading: boolean): void {
  if (unloading && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    const url = target.app === 'lines' ? `/api/groups/chats/${encodeURIComponent(target.chatId)}/viewers` : '/api/inbox/team';
    const body = target.app === 'lines' ? { leave: true } : { op: 'leave', thread: target.threadId };
    try {
      if (navigator.sendBeacon(url, new Blob([JSON.stringify(body)], { type: 'application/json' }))) return;
    } catch {
      // Sin beacon: el fetch de abajo.
    }
  }
  const { url, init } = beatRequest(target, null);
  void fetch(url, init).catch(() => {});
}

export default function ChatViewers({ target, input, replying = true }: { target: ViewersTarget; input: () => HTMLTextAreaElement | null | undefined; replying?: boolean }) {
  const t = useTranslations('groups.wa.viewers');
  const locale = useLocale();
  const [others, setOthers] = useState<ChatViewer[]>([]);
  const [shared, setShared] = useState(true);
  const key = target.app === 'lines' ? `l:${target.chatId}` : `i:${target.threadId}`;
  const keyRef = useRef(key);
  keyRef.current = key;
  const targetRef = useRef(target);
  targetRef.current = target;
  const inputRef = useRef(input);
  inputRef.current = input;
  const replyingRef = useRef(replying);
  replyingRef.current = replying;
  /** Cuándo se tocó el campo por última vez, y lo último que se mandó (para latir en el acto al empezar o parar). */
  const typedAt = useRef(0);
  const sentTyping = useRef(false);
  const inFlight = useRef(false);

  const typingNow = useCallback(() => {
    const el = inputRef.current();
    return replyingRef.current && !!el?.value.trim() && Date.now() - typedAt.current < TYPING_FRESH_MS;
  }, []);

  const beat = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    const forKey = key;
    const typing = typingNow();
    sentTyping.current = typing;
    try {
      const { url, init } = beatRequest(targetRef.current, typing);
      const res = await fetch(url, init);
      if (!res.ok) return;
      const data = (await res.json()) as { others?: ChatViewer[]; shared?: boolean };
      // Otro chat ya abierto mientras volvía la respuesta: no se mezcla.
      if (forKey !== keyRef.current) return;
      setOthers(Array.isArray(data.others) ? data.others : []);
      if (typeof data.shared === 'boolean') setShared(data.shared);
    } catch {
      // Sin red: queda lo último que se supo; la marca de los demás vence sola en el servidor.
    } finally {
      inFlight.current = false;
    }
  }, [key, typingNow]);

  // Otro chat: se empieza de cero y se avisa que se dejó el anterior.
  useEffect(() => {
    setOthers([]);
    setShared(true);
    typedAt.current = 0;
    sentTyping.current = false;
    const leaving = targetRef.current;
    const onHide = () => sendLeave(leaving, true);
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      sendLeave(leaving, false);
    };
  }, [key]);

  // Escribir en el campo: si cambia de "mirando" a "escribiendo" (o al revés, al borrar), se late en el acto.
  useEffect(() => {
    const onInput = (e: Event) => {
      const el = inputRef.current();
      if (!el || e.target !== el) return;
      typedAt.current = Date.now();
      if (typingNow() !== sentTyping.current) void beat();
    };
    document.addEventListener('input', onInput, true);
    return () => document.removeEventListener('input', onInput, true);
  }, [beat, typingNow]);

  // Al pasar a una nota interna (o volver), lo mismo.
  useEffect(() => {
    if (typingNow() !== sentTyping.current) void beat();
  }, [replying, beat, typingNow]);

  // El latido: cada VIEWER_BEAT_MS con la pestaña a la vista; "escribiendo" se apaga solo si el campo quedó quieto.
  useVisiblePoll(beat, shared ? VIEWER_BEAT_MS : IDLE_BEAT_MS, { minGapMs: 2_000 });

  if (!others.length) return null;
  const typing = others.filter((o) => o.typing);
  const more = (n: number) => t('more', { n });
  const text = typing.length
    ? t('replying', { names: viewerNames(typing.map((o) => o.name), locale, more), count: typing.length })
    : t('viewing', { names: viewerNames(others.map((o) => o.name), locale, more), count: others.length });
  return (
    <p className="wa-viewers" role="status" data-testid="chat-viewers" data-typing={typing.length ? 'true' : undefined}>
      <span className="wa-viewers-icon" aria-hidden="true">
        {typing.length ? <PencilIcon size={14} /> : <Person size={14} />}
      </span>
      <span className="wa-viewers-text">{text}</span>
    </p>
  );
}
