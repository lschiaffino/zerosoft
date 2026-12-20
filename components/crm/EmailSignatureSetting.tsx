'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { SIGNATURE_MAX } from '@/lib/crm-email-signature-shared';

/**
 * Ajustes › Integraciones › Firma de email: la firma de quien está logueado
 * (lib/crm-email-signature.ts). Texto plano; va al final de los emails que
 * manda desde una ficha, si deja el tilde puesto en el composer.
 */
export default function EmailSignatureSetting({ initial }: { initial: string }) {
  const t = useTranslations('crm');
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setSaved(false);
    setError(null);
    const res = await fetch('/api/crm/email-settings/personal', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ signature: text }),
    }).catch(() => null);
    setBusy(false);
    const body = (await res?.json().catch(() => null)) as { signature?: string; error?: string } | null;
    if (!res?.ok || typeof body?.signature !== 'string') {
      setError(body?.error === 'signature_too_long' ? t('settings.signatureTooLong', { max: SIGNATURE_MAX }) : t('errors.generic'));
      return;
    }
    // Vuelve como quedó guardada (sin espacios de más).
    setText(body.signature);
    setSaved(true);
  }

  return (
    <div className="ui-field" data-testid="crm-email-signature">
      <label className="label" htmlFor="crm-email-signature-input">
        {t('settings.signatureLabel')}
      </label>
      <textarea
        id="crm-email-signature-input"
        className="textarea"
        rows={5}
        value={text}
        disabled={busy}
        maxLength={SIGNATURE_MAX}
        onChange={(e) => {
          setText(e.target.value);
          setSaved(false);
        }}
        placeholder={t('settings.signaturePlaceholder')}
        aria-describedby="crm-email-signature-help"
        aria-invalid={error ? true : undefined}
        data-testid="crm-email-signature-input"
      />
      <p className="ui-help" id="crm-email-signature-help">
        {t('settings.signatureHelp')}
      </p>
      <div className="form-actions">
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void save()} data-testid="crm-email-signature-save">
          {t('common.save')}
        </button>
        {saved && (
          <span className="saved-note" role="status">
            {t('common.saved')}
          </span>
        )}
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
