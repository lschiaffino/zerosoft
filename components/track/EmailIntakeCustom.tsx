'use client';

import { useEffect, useId, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { IntakeAddressDto } from '@/lib/track-email-intake';
import type { EmailDomainDto } from '@/lib/track-email-domains';
import { formatDate } from '@/lib/utils';
import { pushNotice } from './trackUndo';

export type PatchResult = { ok: boolean; status: number; error?: string; domain?: EmailDomainDto };

/**
 * La dirección propia del equipo para una dirección de entrada (como las "custom email addresses" de Linear Asks):
 * soporte@empresa.com reenvía a la dirección track+…, la fila muestra si ya llegó el primer email reenviado, cómo
 * configurar el reenvío (con el código de confirmación de Gmail cuando llega) y, con el dominio verificado por DNS,
 * las respuestas salen desde esa dirección.
 */
export default function EmailIntakeCustom({
  row,
  canManage,
  busy,
  domain,
  domainsAvailable,
  onPatch,
}: {
  row: IntakeAddressDto;
  canManage: boolean;
  busy: boolean;
  domain: EmailDomainDto | null;
  domainsAvailable: boolean;
  onPatch: (body: Record<string, unknown>) => Promise<PatchResult>;
}) {
  const t = useTranslations('track.emailIntake.custom');
  const locale = useLocale();
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(row.customEmail ?? '');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!editing) setValue(row.customEmail ?? '');
  }, [row.customEmail, editing]);

  const fail = (r: PatchResult) => {
    const known = ['invalid_email', 'custom_taken', 'unavailable', 'domain_taken', 'provider_error'];
    setError(t(`errors.${r.error && known.includes(r.error) ? r.error : 'generic'}`));
  };

  const save = async (next: string | null) => {
    setError(null);
    const r = await onPatch({ customEmail: next });
    if (!r.ok) return fail(r);
    setEditing(false);
    pushNotice(next ? t('saved') : t('removed'));
  };

  const domainAction = async (action: 'setup' | 'check') => {
    setError(null);
    const r = await onPatch({ replyDomain: action });
    if (!r.ok) return fail(r);
    if (action === 'check' && r.domain) pushNotice(r.domain.verified ? t('verifiedNotice') : t('notYet'));
  };

  const showForm = canManage && (editing || !row.customEmail);
  const inputId = `${id}-custom`;

  if (!row.customEmail && !canManage) return null;
  return (
    <div className="track-intake-custom" data-testid="track-email-intake-custom">
      {showForm ? (
        <form
          className="track-intake-custom-form"
          onSubmit={(e) => {
            e.preventDefault();
            void save(value.trim() || null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && editing) {
              // Solo cancela el cambio: sin preventDefault el <dialog> de los ajustes también se cerraría.
              e.preventDefault();
              e.stopPropagation();
              setEditing(false);
              setError(null);
            }
          }}
        >
          <label className="track-intake-label" htmlFor={inputId}>
            {t('label')}
          </label>
          <div className="track-intake-addr">
            <input
              id={inputId}
              className="input"
              type="email"
              inputMode="email"
              autoComplete="off"
              spellCheck={false}
              placeholder={t('placeholder')}
              value={value}
              maxLength={254}
              disabled={busy}
              onChange={(e) => setValue(e.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={`${inputId}-help`}
              data-testid="track-email-intake-custom-input"
            />
            <button type="submit" className="btn btn-sm" disabled={busy || !value.trim()} data-testid="track-email-intake-custom-save">
              {t('save')}
            </button>
            {editing ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>
                {t('cancel')}
              </button>
            ) : null}
          </div>
          <p className="ui-help" id={`${inputId}-help`}>
            {t('help')}
          </p>
        </form>
      ) : row.customEmail ? (
        <div className="track-intake-custom-head">
          <span className="track-intake-label">{t('label')}</span>
          <span className="track-intake-custom-email data" data-testid="track-email-intake-custom-email">
            {row.customEmail}
          </span>
          {canManage ? (
            <span className="track-intake-custom-actions">
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setEditing(true)} data-testid="track-email-intake-custom-edit">
                {t('change')}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void save(null)} data-testid="track-email-intake-custom-remove">
                {t('remove')}
              </button>
            </span>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p className="ui-error" role="alert">
          {error}
        </p>
      ) : null}

      {row.customEmail && !editing ? (
        <>
          <p className="ui-help track-intake-status" data-testid="track-email-intake-custom-status" data-state={row.customSeenAt ? 'receiving' : 'waiting'}>
            <span className={`track-intake-dot${row.customSeenAt ? ' is-ok' : ''}`} aria-hidden />
            {row.customSeenAt ? t('receiving', { date: formatDate(row.customSeenAt, locale) }) : t('waiting')}
          </p>
          {row.gmailCode && canManage ? (
            <p className="ui-help" data-testid="track-email-intake-gmail-code">
              {t('gmailCode')} <strong className="data">{row.gmailCode}</strong>
            </p>
          ) : null}
          <details className="track-intake-guide" data-testid="track-email-intake-guide">
            <summary>{t('guideTitle')}</summary>
            <ol>
              <li>{t('guideWorkspace')}</li>
              <li>{t('guideMicrosoft')}</li>
              <li>{t('guideGmail')}</li>
            </ol>
            <p className="ui-help">{t('guideCheck')}</p>
          </details>

          <div className="track-intake-replies" data-testid="track-email-intake-replies" data-state={domain ? (domain.verified ? 'verified' : 'pending') : 'none'}>
            <span className="track-intake-label">{t('repliesTitle')}</span>
            {domain?.verified ? (
              <p className="ui-help track-intake-status">
                <span className="track-intake-dot is-ok" aria-hidden />
                {t('repliesFromCustom', { email: row.customEmail })}
              </p>
            ) : (
              <p className="ui-help">{domain ? t('repliesPending') : t('repliesFromApp')}</p>
            )}
            {domain && !domain.verified ? (
              <>
                <ul className="track-intake-dns" role="list" data-testid="track-email-intake-dns">
                  {domain.records.map((r, i) => (
                    <li key={`${r.type}-${r.name}-${i}`} className="track-intake-dns-row" data-testid="track-email-intake-dns-record">
                      <span className="track-intake-dns-type">{r.type}</span>
                      <span className="track-intake-dns-field">
                        <span className="track-intake-label">{t('dnsName')}</span>
                        <code className="data">{r.name}</code>
                      </span>
                      <span className="track-intake-dns-field">
                        <span className="track-intake-label">{t('dnsValue')}</span>
                        <code className="data">{r.priority != null ? `${r.priority} ${r.value}` : r.value}</code>
                      </span>
                    </li>
                  ))}
                </ul>
                {domain.reason ? (
                  <p className="ui-help" data-testid="track-email-intake-dns-reason">
                    {t(`reasons.${['txt_missing', 'dns_pending', 'domain_taken', 'send_rejected', 'unavailable'].includes(domain.reason) ? domain.reason : 'provider_error'}`)}
                  </p>
                ) : null}
                <p className="ui-help">{t('dmarc')}</p>
                {canManage ? (
                  <button type="button" className="btn btn-sm" disabled={busy} aria-busy={busy} onClick={() => void domainAction('check')} data-testid="track-email-intake-dns-check">
                    {t('check')}
                  </button>
                ) : null}
              </>
            ) : null}
            {!domain && canManage ? (
              domainsAvailable ? (
                <button type="button" className="btn btn-sm" disabled={busy} aria-busy={busy} onClick={() => void domainAction('setup')} data-testid="track-email-intake-dns-setup">
                  {t('setup', { email: row.customEmail })}
                </button>
              ) : (
                <p className="ui-help">{t('noDomains')}</p>
              )
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
