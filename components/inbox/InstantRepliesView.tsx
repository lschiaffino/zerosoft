'use client';

import { useEffect, useRef, useState } from 'react';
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
// Sin IA en el servidor: no se vuelve a pedir hasta recargar (por app: Lines e Inbox tienen cada una la suya).
const aiOff = new Set<string>();

export type InstantRepliesLabels = { label: string; loading: string; pickHint: string; error: string; retry: string };

export default function InstantRepliesView({
  threadId,
  lastKey,
  active,
  onPick,
  onExit,
  className = '',
  load,
  scope,
  labels,
  testId = 'ib-quick',
}: {
  threadId: string;
  lastKey: string;
  active: boolean;
  onPick: (text: string) => void;
  /** Esc o flecha abajo sobre una opción: de vuelta al campo. */
  onExit?: () => void;
  className?: string;
  /** Otro pedido (Lines: POST /api/groups/chats/<id>/draft con mode quick). Por defecto, el de Inbox. */
  load?: () => Promise<{ ok: boolean; data: { options?: string[]; error?: string } }>;
  /** De qué app es (caché y "sin IA" van por app). */
  scope: 'inbox' | 'lines';
  /** Las frases, ya traducidas por quien la usa (InstantReplies en Inbox, LinesInstantReplies en Lines). */
  labels: InstantRepliesLabels;
  /** Prefijo de los data-testid (Lines: lines-quick). */
  testId?: string;
}) {
  const loadRef = useRef(load);
  loadRef.current = load;
  const key = `${scope}:${threadId}:${lastKey}`;
  const [state, setState] = useState<State>(() => (aiOff.has(scope) ? { kind: 'off' } : cache.has(key) ? { kind: 'ready', options: cache.get(key)! } : { kind: 'idle' }));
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
    void (loadRef.current ? loadRef.current() : api<{ options?: string[] }>('/api/inbox/ai', { method: 'POST', json: { action: 'quick', threadId } })).then((r) => {
      if (r.ok && Array.isArray(r.data.options)) cache.set(key, r.data.options);
      if (!mounted.current) return;
      if (r.ok && Array.isArray(r.data.options)) setState({ kind: 'ready', options: r.data.options });
      else if (r.data.error === 'ai_not_configured' || r.data.error === 'ai_disabled') {
        aiOff.add(scope);
        setState({ kind: 'off' });
      } else setState({ kind: 'error' });
    });
  }, [want, key, threadId, attempt, scope]);

  if (!active || state.kind === 'off' || state.kind === 'idle') return null;
  if (state.kind === 'ready' && state.options.length === 0) return null;

  return (
    <div className={`ib-quick${className ? ` ${className}` : ''}`} role="group" aria-label={labels.label} aria-busy={state.kind === 'loading' || undefined} data-testid={`${testId}-replies`}>
      {state.kind === 'loading' && (
        <>
          <span className="sr-only" role="status">
            {labels.loading}
          </span>
          {[0, 1, 2].map((i) => (
            <span key={i} className="ib-quick-skel" aria-hidden />
          ))}
        </>
      )}
      {state.kind === 'ready' &&
        state.options.map((o, i) => (
          <button key={i} type="button" className="ib-quick-reply" data-testid={`${testId}-reply`} title={labels.pickHint} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(o)} onKeyDown={(e) => {
            const all = [...(e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('.ib-quick-reply') ?? [])];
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
          {labels.error}{' '}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            data-testid={`${testId}-retry`}
            onClick={() => {
              setState({ kind: 'idle' });
              setAttempt((n) => n + 1);
            }}
          >
            {labels.retry}
          </button>
        </p>
      )}
    </div>
  );
}
