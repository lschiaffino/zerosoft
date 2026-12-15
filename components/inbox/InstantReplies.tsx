'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { api } from './api';

/**
 * Inbox: respuestas rápidas para un correo o un chat de WhatsApp, como Instant Reply de Superhuman. Al entrar al campo
 * de respuesta vacío de un hilo cuyo último mensaje es de otra persona, la IA propone tres respuestas cortas (POST
 * /api/inbox/ai con `action: 'quick'`); un clic pone una en el campo para revisarla antes de mandar (nada sale solo).
 * Se piden una vez por mensaje (la caché vive mientras la página está abierta). Sin IA configurada no se muestra nada.
 * Con el teclado: flechas izquierda y derecha entre las opciones; Esc o flecha abajo vuelven al campo (`onExit`).
 */

type State = { kind: 'idle' } | { kind: 'loading' } | { kind: 'ready'; options: string[] } | { kind: 'error' } | { kind: 'off' };

const cache = new Map<string, string[]>();
// Sin IA en el servidor: no se vuelve a pedir hasta recargar.
let aiOff = false;

export default function InstantReplies({
  threadId,
  lastKey,
  active,
  onPick,
  onExit,
  className = '',
}: {
  threadId: string;
  lastKey: string;
  active: boolean;
  onPick: (text: string) => void;
  /** Esc o flecha abajo sobre una opción: de vuelta al campo. */
  onExit?: () => void;
  className?: string;
}) {
  const t = useTranslations('inbox.quickReplies');
  const key = `${threadId}:${lastKey}`;
  const [state, setState] = useState<State>(() => (aiOff ? { kind: 'off' } : cache.has(key) ? { kind: 'ready', options: cache.get(key)! } : { kind: 'idle' }));
  const [attempt, setAttempt] = useState(0);
  const want = active && state.kind === 'idle';
  // El componente se desmonta (otro chat, otro último correo): la respuesta que llegue tarde no se usa.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!want) return;
    const hit = cache.get(key);
    if (hit) {
      setState({ kind: 'ready', options: hit });
      return;
    }
    setState({ kind: 'loading' });
    void api<{ options?: string[] }>('/api/inbox/ai', { method: 'POST', json: { action: 'quick', threadId } }).then((r) => {
      if (r.ok && Array.isArray(r.data.options)) cache.set(key, r.data.options);
      if (!mounted.current) return;
      if (r.ok && Array.isArray(r.data.options)) setState({ kind: 'ready', options: r.data.options });
      else if (r.data.error === 'ai_not_configured' || r.data.error === 'ai_disabled') {
        aiOff = true;
        setState({ kind: 'off' });
      } else setState({ kind: 'error' });
    });
  }, [want, key, threadId, attempt]);

  if (!active || state.kind === 'off' || state.kind === 'idle') return null;
  if (state.kind === 'ready' && state.options.length === 0) return null;

  return (
    <div className={`ib-quick${className ? ` ${className}` : ''}`} role="group" aria-label={t('label')} aria-busy={state.kind === 'loading' || undefined} data-testid="ib-quick-replies">
      {state.kind === 'loading' && (
        <>
          <span className="sr-only" role="status">
            {t('loading')}
          </span>
          {[0, 1, 2].map((i) => (
            <span key={i} className="ib-quick-skel" aria-hidden />
          ))}
        </>
      )}
      {state.kind === 'ready' &&
        state.options.map((o, i) => (
          <button key={i} type="button" className="ib-quick-reply" data-testid="ib-quick-reply" title={t('pickHint')} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(o)} onKeyDown={(e) => {
            const all = [...(e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[data-testid="ib-quick-reply"]') ?? [])];
            const at = all.indexOf(e.currentTarget);
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
              e.preventDefault();
              all[(at + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length]?.focus();
            } else if ((e.key === 'Escape' || e.key === 'ArrowDown') && onExit) {
              e.preventDefault();
              e.stopPropagation();
              onExit();
            }
          }}>
            {o}
          </button>
        ))}
      {state.kind === 'error' && (
        <p className="ib-quick-error ib-dim">
          {t('error')}{' '}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            data-testid="ib-quick-retry"
            onClick={() => {
              setState({ kind: 'idle' });
              setAttempt((n) => n + 1);
            }}
          >
            {t('retry')}
          </button>
        </p>
      )}
    </div>
  );
}
