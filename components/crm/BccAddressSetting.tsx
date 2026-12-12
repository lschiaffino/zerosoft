'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { BCC_DEAL_MODES, BCC_UNKNOWN_MODES, type BccDealMode, type BccUnknownMode } from '@/lib/crm-bcc-parse';

/**
 * Ajustes › Integraciones › Dirección BCC y de reenvío (lib/crm-bcc.ts): cada
 * persona ve, copia y rota su dirección; el admin elige qué pasa con los
 * destinatarios que no son contactos y a qué negocio se asocia el email.
 */
export default function BccAddressSetting({
  address: initialAddress,
  unknown: initialUnknown,
  deal: initialDeal,
  canEdit,
}: {
  address: string | null;
  unknown: BccUnknownMode;
  deal: BccDealMode;
  canEdit: boolean;
}) {
  const t = useTranslations('crm');
  const [address, setAddress] = useState(initialAddress);
  const [unknown, setUnknown] = useState(initialUnknown);
  const [deal, setDeal] = useState(initialDeal);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function rotate() {
    setBusy(true);
    setError(false);
    const res = await fetch('/api/crm/bcc-address', { method: 'POST' }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { address?: string | null } | null;
    setBusy(false);
    if (!res?.ok || !body || body.address === undefined) {
      setError(true);
      return;
    }
    setAddress(body.address);
    setCopied(false);
  }

  async function patch(body: { bccUnknown: BccUnknownMode } | { bccDeal: BccDealMode }): Promise<boolean> {
    setError(false);
    const res = await fetch('/api/crm/email-settings', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (!res?.ok) setError(true);
    return Boolean(res?.ok);
  }

  async function saveUnknown(next: BccUnknownMode) {
    const prev = unknown;
    setUnknown(next);
    if (!(await patch({ bccUnknown: next }))) setUnknown(prev);
  }

  async function saveDeal(next: BccDealMode) {
    const prev = deal;
    setDeal(next);
    if (!(await patch({ bccDeal: next }))) setDeal(prev);
  }

  return (
    <div className="crm-bcc" data-testid="crm-bcc">
      {address === null ? (
        <p className="ui-help" data-testid="crm-bcc-unavailable">
          {t('settings.bccUnavailable')}
        </p>
      ) : (
        <>
          <div className="ui-field">
            <label className="label" htmlFor="crm-bcc-address">
              {t('settings.bccAddressLabel')}
            </label>
            <div className="crm-bcc-row">
              <input
                id="crm-bcc-address"
                className="input data"
                readOnly
                value={address}
                spellCheck={false}
                onFocus={(e) => e.currentTarget.select()}
                data-testid="crm-bcc-address"
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  void navigator.clipboard?.writeText(address).catch(() => {});
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                data-testid="crm-bcc-copy"
              >
                {copied ? t('settings.bccCopied') : t('settings.bccCopy')}
              </button>
            </div>
          </div>
          <ul className="crm-bcc-tips">
            <li>{t('settings.bccTipBcc')}</li>
            <li>{t('settings.bccTipForward')}</li>
            <li>{t('settings.bccTipOwner')}</li>
          </ul>
          <div className="crm-bcc-rotate">
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} aria-busy={busy} onClick={() => void rotate()} data-testid="crm-bcc-rotate">
              {t('settings.bccRotate')}
            </button>
            <p className="ui-help">{t('settings.bccRotateHelp')}</p>
          </div>
        </>
      )}
      <fieldset className="access-vis" disabled={!canEdit} data-testid="crm-bcc-unknown">
        <legend className="section-label">{t('settings.bccUnknownLabel')}</legend>
        {BCC_UNKNOWN_MODES.map((mode) => (
          <label key={mode} className="access-radio">
            <input
              type="radio"
              name="crm-bcc-unknown"
              value={mode}
              checked={unknown === mode}
              onChange={() => void saveUnknown(mode)}
              data-testid={`crm-bcc-unknown-${mode}`}
            />
            <span>{mode === 'create' ? t('settings.bccUnknownCreate') : t('settings.bccUnknownIgnore')}</span>
          </label>
        ))}
        {!canEdit && <p className="ui-help">{t('settings.trackingAdminOnly')}</p>}
      </fieldset>
      <fieldset className="access-vis" disabled={!canEdit} data-testid="crm-bcc-deal">
        <legend className="section-label">{t('settings.bccDealLabel')}</legend>
        {BCC_DEAL_MODES.map((mode) => (
          <label key={mode} className="access-radio">
            <input
              type="radio"
              name="crm-bcc-deal"
              value={mode}
              checked={deal === mode}
              onChange={() => void saveDeal(mode)}
              data-testid={`crm-bcc-deal-${mode}`}
            />
            <span>{mode === 'recent_open' ? t('settings.bccDealRecentOpen') : t('settings.bccDealNone')}</span>
          </label>
        ))}
        <p className="ui-help">{t('settings.bccDealHelp')}</p>
        {!canEdit && <p className="ui-help">{t('settings.trackingAdminOnly')}</p>}
      </fieldset>
      {error && (
        <p className="form-error" role="alert" data-testid="crm-bcc-error">
          {t('errors.generic')}
        </p>
      )}
    </div>
  );
}
