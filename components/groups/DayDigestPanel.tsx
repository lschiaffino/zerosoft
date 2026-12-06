'use client';

import { useEffect, useId, useRef, type KeyboardEvent } from 'react';
import { useTranslations } from 'next-intl';
import { composeErrorKey } from '@/lib/ai-compose';
import { Sparkle } from './wa/icons';
import type { DigestState } from './DailyBrief';

/**
 * El resumen del día con IA dentro de la tarjeta "Hoy" (Lines e Inbox; lib/wa-day-digest.ts): un botón lo pide (no
 * gasta IA al abrir la bandeja) y abajo quedan un panorama corto y, por chat de hoy, qué pasó, qué quedó pendiente y el
 * ánimo del contacto. Cada chat se abre con un clic. Solo con los mensajes de hoy que quien mira ve; no se guarda nada.
 * Esc o "Ocultar" lo pliegan (el resultado queda para volver a verlo sin pedirlo de nuevo).
 */
export default function DayDigestPanel({
  today,
  digest,
  onRun,
  onToggle,
  onOpenChat,
}: {
  /** Chats con mensajes hoy (0: no hay qué resumir y el botón no aparece). */
  today: number;
  digest: DigestState;
  onRun: () => void;
  onToggle: (open: boolean) => void;
  onOpenChat: (id: string) => void;
}) {
  const t = useTranslations('groups.wa.brief.digest');
  const tb = useTranslations('groups.wa.brief');
  const tm = useTranslations('groups.wa.details.ai.moods');
  const te = useTranslations('common.aiCompose.errors');
  const panelId = useId();
  const titleId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const { status, open, result, error } = digest;
  // Al abrir o plegar, el botón que se tocó desaparece: el foco pasa al del otro estado (y no se pierde en la página).
  useEffect(() => {
    if (document.activeElement === document.body) toggleRef.current?.focus();
  }, [open]);
  if (today === 0 && !result) return null;
  const busy = status === 'busy';

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    onToggle(false);
  };

  if (!open)
    return (
      <div className="wa-brief-digest-bar">
        <button
          ref={toggleRef}
          type="button"
          className="btn btn-ghost btn-sm wa-brief-digest-run"
          aria-expanded={false}
          data-testid="daily-brief-digest"
          onClick={() => (result ? onToggle(true) : onRun())}
        >
          <Sparkle size={16} /> {result ? t('show') : t('run', { n: today })}
        </button>
      </div>
    );

  return (
    <div className="wa-brief-digest" id={panelId} role="region" aria-labelledby={titleId} data-testid="daily-brief-digest-panel" onKeyDown={onKey}>
      <div className="wa-brief-digest-head">
        <h3 className="wa-brief-digest-title" id={titleId}>
          <Sparkle size={16} /> {t('title')}
        </h3>
        <button ref={toggleRef} type="button" className="btn btn-ghost btn-sm" aria-expanded aria-controls={panelId} data-testid="daily-brief-digest-hide" onClick={() => onToggle(false)}>
          {t('hide')}
        </button>
      </div>
      {busy && (
        <p className="ui-help" role="status" data-testid="daily-brief-digest-busy">
          {t('working')}
        </p>
      )}
      {!busy && status === 'error' && (
        <p className="ui-error" role="alert" data-testid="daily-brief-digest-error" data-code={error}>
          {error === 'no_messages' ? t('noMessages') : te(composeErrorKey(error))}
        </p>
      )}
      {!busy && result && (
        <div data-testid="daily-brief-digest-result">
          {result.overview && <p className="wa-brief-digest-overview">{result.overview}</p>}
          {result.total > result.chats.length && <p className="ui-help">{t('partial', { n: result.chats.length, total: result.total })}</p>}
          <ul className="wa-brief-digest-list">
            {result.chats.map((c) => (
              <li key={c.id} className="wa-brief-digest-item">
                <button type="button" className="wa-brief-digest-chat" data-testid="daily-brief-digest-chat" data-chat-id={c.id} onClick={() => onOpenChat(c.id)}>
                  <span className="wa-brief-digest-name">{c.name || tb('unnamed')}</span>
                  <span className="wa-brief-digest-mood wa-ai-mood" data-mood={c.sentiment}>
                    {tm(c.sentiment)}
                  </span>
                </button>
                {c.summary && <p className="wa-brief-digest-summary">{c.summary}</p>}
                {c.pending && <p className="wa-brief-digest-pending">{t('pending', { text: c.pending })}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="wa-brief-digest-foot">
        <p className="ui-help">{t('privacy')}</p>
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy} data-testid="daily-brief-digest-again" onClick={onRun}>
          {result ? t('again') : t('retry')}
        </button>
      </div>
    </div>
  );
}
