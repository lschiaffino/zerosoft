'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { ScheduledEmailView } from '@/lib/crm-email-scheduled';
import { checkSendAt } from '@/lib/crm-email-schedule-shared';

/** Valor de un datetime-local (hora de quien mira) para un instante. */
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** "lun 22 dic, 08:00" en el idioma de la página y la hora de quien mira. */
export function formatSendAt(iso: string | Date, locale: string): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/**
 * Los emails programados de quien mira en esta ficha (como los "Scheduled" del timeline de HubSpot): para quién, el
 * asunto y cuándo salen, con Enviar ahora, Cambiar hora y Cancelar. Los que no salieron muestran el motivo, y se
 * pueden mandar de nuevo o descartar. Sin ninguno, no ocupa lugar. `version` cambia cuando el composer programa uno.
 */
export default function ScheduledEmails({
  recordType,
  recordId,
  locale,
  version,
  onSent,
}: {
  recordType: 'contact' | 'company' | 'deal' | 'ticket';
  recordId: string;
  locale: string;
  version: number;
  /** Después de mandar uno: el timeline se vuelve a pedir para que aparezca el email. */
  onSent: () => void;
}) {
  const t = useTranslations('crm');
  const [items, setItems] = useState<ScheduledEmailView[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const errorText = useCallback(
    (code: string | null | undefined) => (code && t.has(`errors.${code}`) ? t(`errors.${code}` as 'errors.generic') : t('errors.generic')),
    [t],
  );

  const load = useCallback(async () => {
    const qs = new URLSearchParams({ recordType, recordId });
    const res = await fetch(`/api/crm/emails/scheduled?${qs.toString()}`, { cache: 'no-store' }).catch(() => null);
    if (!res || !res.ok) {
      setLoadError(true);
      return;
    }
    const data = (await res.json().catch(() => null)) as { scheduled?: ScheduledEmailView[] } | null;
    setLoadError(false);
    setItems(data?.scheduled ?? []);
  }, [recordType, recordId]);

  useEffect(() => {
    void load();
  }, [load, version]);

  async function act(id: string, run: () => Promise<Response | null>, done: (res: Response) => Promise<void> | void) {
    setBusy(id);
    setError(null);
    setNotice(null);
    const res = await run().catch(() => null);
    if (res && res.ok) await done(res);
    else {
      const data = (await res?.json().catch(() => null)) as { error?: string } | null;
      setError(errorText(data?.error));
    }
    setBusy(null);
    await load();
  }

  function sendNow(id: string) {
    void act(
      id,
      () => fetch('/api/crm/emails/scheduled', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, sendNow: true }) }),
      () => {
        setNotice(t('email.scheduledSent'));
        onSent();
      },
    );
  }

  function cancel(id: string) {
    void act(
      id,
      () => fetch(`/api/crm/emails/scheduled?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),
      () => setNotice(t('email.scheduledCanceled')),
    );
  }

  function saveTime(id: string) {
    const check = checkSendAt(editValue ? new Date(editValue) : null);
    if (!check.ok) {
      setError(errorText(check.error));
      return;
    }
    const at = check.at;
    void act(
      id,
      () => fetch('/api/crm/emails/scheduled', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, sendAt: at.toISOString() }) }),
      async (res) => {
        const data = (await res.json().catch(() => null)) as { scheduled?: ScheduledEmailView } | null;
        setEditing(null);
        setNotice(t('email.scheduledRescheduled', { when: formatSendAt(data?.scheduled?.sendAt ?? at.toISOString(), locale) }));
      },
    );
  }

  if (loadError && !items) {
    return (
      <div className="em-scheduled" data-testid="crm-scheduled-emails-error">
        <p className="form-error">{t('email.scheduledLoadError')}</p>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
          {t('email.scheduledRetry')}
        </button>
      </div>
    );
  }
  if (!items || (items.length === 0 && !notice && !error)) return null;

  return (
    <section className="em-scheduled" aria-label={t('email.scheduledTitle')} data-testid="crm-scheduled-emails">
      {items.length > 0 && <h3 className="atl-group-title">{t('email.scheduledTitle')}</h3>}
      {items.length > 0 && (
        <ul className="em-scheduled-list">
          {items.map((s) => {
            const failed = s.status === 'failed';
            const isBusy = busy === s.id;
            return (
              <li key={s.id} className={`em-scheduled-item${failed ? ' is-failed' : ''}`} data-testid="crm-scheduled-email" data-status={s.status}>
                <div className="em-scheduled-main">
                  <span className="em-scheduled-subject">{s.subject || s.body.slice(0, 80)}</span>
                  <span className="em-scheduled-to muted">
                    {t('email.scheduledTo', { to: s.to })}
                    {s.attachments > 0 ? ` · ${t('email.scheduledFiles', { count: s.attachments })}` : ''}
                  </span>
                  <span className="em-scheduled-when" data-testid="crm-scheduled-email-when">
                    {failed ? (
                      <span className="em-scheduled-failed">
                        {t('email.scheduledFailed')}: {errorText(s.error)}
                      </span>
                    ) : (
                      t('email.sendsAt', { when: formatSendAt(s.sendAt, locale) })
                    )}
                  </span>
                </div>
                {editing === s.id ? (
                  <form
                    className="em-scheduled-edit"
                    onSubmit={(e) => {
                      e.preventDefault();
                      saveTime(s.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.stopPropagation();
                        setEditing(null);
                      }
                    }}
                  >
                    <input
                      className="input"
                      type="datetime-local"
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      aria-label={t('email.sendAt')}
                      data-testid="crm-scheduled-email-time"
                      autoFocus
                    />
                    <button type="submit" className="btn btn-solid btn-sm" disabled={isBusy} data-testid="crm-scheduled-email-save">
                      {t('email.saveTime')}
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(null)}>
                      {t('email.cancelChange')}
                    </button>
                  </form>
                ) : (
                  <div className="em-scheduled-actions">
                    <button type="button" className="btn btn-secondary btn-sm" disabled={isBusy} onClick={() => sendNow(s.id)} data-testid="crm-scheduled-email-send-now">
                      {isBusy ? t('email.sendingNow') : t('email.sendNow')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={isBusy}
                      onClick={() => {
                        setEditing(s.id);
                        setEditValue(toLocalInput(s.sendAt));
                        setError(null);
                      }}
                      data-testid="crm-scheduled-email-change"
                    >
                      {t('email.changeTime')}
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" disabled={isBusy} onClick={() => cancel(s.id)} data-testid="crm-scheduled-email-cancel">
                      {failed ? t('email.discardFailed') : t('email.cancelScheduled')}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && !error && (
        <p className="muted em-notice" role="status" data-testid="crm-scheduled-email-notice">
          {notice}
        </p>
      )}
    </section>
  );
}
