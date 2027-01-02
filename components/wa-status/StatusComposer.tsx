'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { STATUS_BACKGROUNDS, STATUS_TEXT_MAX } from '@/lib/wa-statuses-core';
import type { StatusLine } from './StatusView';

/**
 * Publicar un estado de texto propio, como en WhatsApp: el texto sobre el fondo elegido, la línea o cuenta desde
 * donde sale (si hay más de una) y Publicar. Modal de la app: Esc y el telón cierran, Enter con Cmd/Ctrl publica.
 */
export default function StatusComposer({ base, lines, onClose, onPosted }: { base: string; lines: StatusLine[]; onClose: () => void; onPosted: () => void }) {
  const t = useTranslations('inboxWa.stories');
  const ref = useRef<HTMLDialogElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState('');
  const [bg, setBg] = useState<string>(STATUS_BACKGROUNDS[0]);
  const [line, setLine] = useState(lines[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const titleId = useId();

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    textRef.current?.focus();
  }, []);

  const post = async () => {
    const body = text.trim();
    if (!body || busy || !line) return;
    setBusy(true);
    setError('');
    const res = await fetch(base, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'post', numberId: line, accountId: line, text: body, bg }),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) return onPosted();
    const code = ((await res?.json().catch(() => null)) as { error?: string } | null)?.error;
    setError(code === 'unsupported' ? t('unsupported') : t('postFailed'));
  };

  return (
    <dialog
      ref={ref}
      className="ui-modal ws-compose"
      aria-labelledby={titleId}
      data-testid="wa-status-compose"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <form
        className="ws-compose-body"
        onSubmit={(e) => {
          e.preventDefault();
          void post();
        }}
      >
        <h2 id={titleId} className="ws-compose-title">
          {t('composeTitle')}
        </h2>
        <div className="ws-compose-card" style={{ background: bg }}>
          <textarea
            ref={textRef}
            className="ws-compose-text"
            data-testid="wa-status-text"
            aria-label={t('composePlaceholder')}
            placeholder={t('composePlaceholder')}
            value={text}
            maxLength={STATUS_TEXT_MAX}
            rows={4}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void post();
              }
            }}
          />
        </div>
        <div className="ws-compose-row">
          <div className="ws-swatches" role="radiogroup" aria-label={t('background')}>
            {STATUS_BACKGROUNDS.map((c, i) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={bg === c}
                aria-label={t('color', { n: i + 1 })}
                className="ws-swatch"
                style={{ background: c }}
                data-testid="wa-status-bg"
                onClick={() => setBg(c)}
              />
            ))}
          </div>
          <span className="ws-compose-count" aria-live="polite">
            {text.length}/{STATUS_TEXT_MAX}
          </span>
        </div>
        {lines.length > 1 && (
          <label className="ws-compose-line">
            <span>{t('from')}</span>
            <select className="input" value={line} onChange={(e) => setLine(e.target.value)} data-testid="wa-status-line">
              {lines.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {error && (
          <p className="ui-error ws-compose-error" role="alert">
            {error}
          </p>
        )}
        <div className="ws-compose-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            {t('cancel')}
          </button>
          <button type="submit" className="btn btn-primary" data-testid="wa-status-post" disabled={busy || !text.trim()}>
            {busy ? t('posting') : t('post')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
