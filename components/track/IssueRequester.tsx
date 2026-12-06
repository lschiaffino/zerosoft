'use client';

/**
 * Quién pidió el issue por email (entrada por email del team) y "Responder
 * por email": manda solo el texto escrito al remitente, en el mismo hilo, y
 * queda como comentario. Sin remitente (no vino por email) no se muestra.
 */
import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';

interface Data {
  requester: { email: string; name: string | null; verified: boolean; repliesSent: number; autoSent?: Array<'created' | 'done' | 'canceled'> } | null;
  canReply: boolean;
}

const ERRORS = ['send_failed', 'unavailable', 'rate_limited', 'forbidden', 'in_progress'] as const;

/** Uno por respuesta que se escribe: un reintento (después de un corte) usa el mismo y no la vuelve a mandar. */
function newNonce(): string {
  return crypto.randomUUID().replace(/-/g, '');
}

export function IssueRequesterPanel({ issueId, onSent }: { issueId: string; onSent?: () => void }) {
  const t = useTranslations('track');
  const id = useId();
  const [data, setData] = useState<Data | null>(null);
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [nonce, setNonce] = useState(newNonce);

  const load = useCallback(async () => {
    const res = await fetch(`/api/track/email-replies?issueId=${encodeURIComponent(issueId)}`).catch(() => null);
    if (!res?.ok) return setData(null);
    setData((await res.json()) as Data);
  }, [issueId]);
  useEffect(() => {
    void load();
  }, [load]);

  if (!data?.requester) return null;
  const { requester } = data;
  const sender = requester.name ? `${requester.name} (${requester.email})` : requester.email;

  const close = () => {
    setOpen(false);
    setError(null);
  };
  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!body.trim() || busy) return;
    setBusy(true);
    setError(null);
    const res = await fetch('/api/track/email-replies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ issueId, body, nonce }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const code = ((await res?.json().catch(() => null)) as { error?: string } | null)?.error;
      setError(code && (ERRORS as readonly string[]).includes(code) ? t(`emailReply.errors.${code as (typeof ERRORS)[number]}`) : t('emailReply.errors.generic'));
      return;
    }
    setBody('');
    setNonce(newNonce());
    setOpen(false);
    setNotice(t('emailReply.sent'));
    onSent?.();
    void load();
  };

  return (
    <section className="track-detail-section" data-testid="track-issue-requester">
      <div className="track-links-head">
        <h2 className="track-section-title">{t('emailReply.title')}</h2>
        {data.canReply && !open ? (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setOpen(true);
              setNotice(null);
            }}
            data-testid="track-issue-requester-reply"
          >
            {t('emailReply.reply')}
          </button>
        ) : null}
      </div>
      <p className="track-requester-who" data-testid="track-issue-requester-who">
        {t('emailReply.who', { sender })}
      </p>
      {requester.verified ? null : (
        <p className="ui-help track-requester-unverified" data-testid="track-issue-requester-unverified">
          {t('emailReply.unverified')}
        </p>
      )}
      <p className="ui-help">{t('emailReply.replies', { count: requester.repliesSent })}</p>
      {requester.autoSent?.length ? (
        <p className="ui-help" data-testid="track-issue-requester-auto" data-kinds={requester.autoSent.join(' ')}>
          {t('emailReply.autoSent', { list: requester.autoSent.map((k) => t(`emailReply.autoKinds.${k}`)).join(', ') })}
        </p>
      ) : null}
      {notice ? (
        <p className="ui-help" role="status">
          {notice}
        </p>
      ) : null}
      {open ? (
        <form className="track-requester-form" onSubmit={(e) => void send(e)} data-testid="track-issue-requester-form">
          <label className="label" htmlFor={`${id}-body`}>
            {t('emailReply.label', { email: requester.email })}
          </label>
          <textarea
            id={`${id}-body`}
            className="input track-requester-body"
            rows={5}
            value={body}
            maxLength={10_000}
            autoFocus
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                close();
              }
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void send();
              }
            }}
            aria-describedby={`${id}-help`}
            data-testid="track-issue-requester-body"
          />
          <p className="ui-help" id={`${id}-help`}>
            {t('emailReply.help')}
          </p>
          {error ? (
            <p className="ui-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="track-requester-actions">
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !body.trim()} data-testid="track-issue-requester-send">
              {t('emailReply.send')}
            </button>
            <button type="button" className="btn btn-sm" onClick={close}>
              {t('emailReply.cancel')}
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
