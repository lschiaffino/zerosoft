'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { FOLLOWUP_STYLES, MAILTO_MAX, mailtoHref, type FollowUpDraft, type FollowUpStyle } from '@/lib/calls/followup';
import { api, CallsDialog, useErrorText } from './ui';

/**
 * Borrador del email de seguimiento: se pide al abrir, se edita acá y se
 * manda desde el correo de cada uno (mailto:) o se copia. No se guarda.
 */
export default function FollowUpDialog({ open, callId, shared, onClose }: { open: boolean; callId: string; shared: boolean; onClose: () => void }) {
  const t = useTranslations('calls.followup');
  const locale = useLocale();
  const err = useErrorText();
  const [style, setStyle] = useState<FollowUpStyle>('recap');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [ready, setReady] = useState(false);
  const [copied, setCopied] = useState(false);
  const asked = useRef(false);

  const generate = useCallback(
    async (s: FollowUpStyle) => {
      setBusy(true);
      setError(null);
      const res = await api<{ draft?: FollowUpDraft }>(`/api/calls/calls/${callId}/followup`, { method: 'POST', json: { style: s, locale } });
      setBusy(false);
      if (!res.ok || !res.data.draft) return setError(err(res.data.error));
      const d = res.data.draft;
      // Los destinatarios que ya se escribieron a mano se respetan al regenerar.
      setTo((cur) => cur || d.to.join(', '));
      setSubject(d.subject);
      setBody(d.body);
      setReady(true);
    },
    [callId, locale, err],
  );

  useEffect(() => {
    if (open && !asked.current) {
      asked.current = true;
      void generate(style);
    }
  }, [open, generate, style]);

  const draft: FollowUpDraft = { to: to.split(/[,;\s]+/).filter((x) => x.includes('@')), subject, body };
  const href = mailtoHref(draft);
  const tooLong = href.length > MAILTO_MAX;

  return (
    <CallsDialog open={open} title={t('title')} onClose={onClose} wide>
      <div className="ui-modal-body cl-form" data-testid="calls-followup">
        <div className="cl-row cl-followup-style">
          <div className="ui-field cl-grow">
            <label htmlFor="cl-followup-style">{t('style')}</label>
            <select id="cl-followup-style" className="select" value={style} disabled={busy} onChange={(e) => setStyle(e.target.value as FollowUpStyle)} data-testid="calls-followup-style">
              {FOLLOWUP_STYLES.map((s) => (
                <option key={s} value={s}>
                  {t(`styles.${s}`)}
                </option>
              ))}
            </select>
          </div>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void generate(style)} data-testid="calls-followup-generate">
            {ready ? t('regenerate') : t('generate')}
          </button>
        </div>
        {busy && (
          <p className="cl-muted" role="status" data-testid="calls-followup-loading">
            {t('writing')}
          </p>
        )}
        {error && (
          <p className="ui-error" role="alert" data-testid="calls-followup-error">
            {error}
          </p>
        )}
        {ready && (
          <>
            <div className="ui-field">
              <label htmlFor="cl-followup-to">{t('to')}</label>
              <input id="cl-followup-to" className="input" type="text" inputMode="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder={t('toPlaceholder')} data-testid="calls-followup-to" />
            </div>
            <div className="ui-field">
              <label htmlFor="cl-followup-subject">{t('subject')}</label>
              <input id="cl-followup-subject" className="input" maxLength={200} value={subject} onChange={(e) => setSubject(e.target.value)} data-testid="calls-followup-subject" />
            </div>
            <div className="ui-field">
              <label htmlFor="cl-followup-body">{t('body')}</label>
              <textarea id="cl-followup-body" className="textarea cl-followup-body" rows={12} maxLength={6000} value={body} onChange={(e) => setBody(e.target.value)} data-testid="calls-followup-body" />
              <p className="ui-help">{shared ? t('help') : `${t('help')} ${t('shareHint')}`}</p>
              {tooLong && <p className="ui-help">{t('tooLong')}</p>}
            </div>
          </>
        )}
        <div className="ui-modal-foot cl-followup-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('close')}
          </button>
          {ready && (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={async () => {
                  await navigator.clipboard?.writeText(`${subject}\n\n${body}`).catch(() => undefined);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 2000);
                }}
                data-testid="calls-followup-copy"
              >
                {copied ? t('copied') : t('copy')}
              </button>
              {tooLong ? (
                <button type="button" className="btn btn-primary" disabled data-testid="calls-followup-open">
                  {t('open')}
                </button>
              ) : (
                <a className="btn btn-primary" href={href} data-testid="calls-followup-open">
                  {t('open')}
                </a>
              )}
            </>
          )}
        </div>
      </div>
    </CallsDialog>
  );
}
