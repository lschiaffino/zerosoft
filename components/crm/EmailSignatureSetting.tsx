'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { SIGNATURE_MAX } from '@/lib/crm-email-signature-shared';
import { plainToMarkdown } from '@/lib/crm-note-format';
import type { Mentionable } from '@/lib/crm-mentions';
import NoteEditor from './RichNote';

const NO_PEOPLE: Mentionable[] = [];

/**
 * Ajustes › Integraciones › Firma de email: la firma de quien está logueado
 * (lib/crm-email-signature.ts). Con formato (negrita, cursiva, links con
 * texto), como la de HubSpot; va al final de los emails que manda desde una
 * ficha, si deja el tilde puesto en el composer. Una firma de antes, en texto
 * plano, se abre tal como se leía y queda con formato al guardarla.
 */
export default function EmailSignatureSetting({ initial, initialFormat = 'text' }: { initial: string; initialFormat?: 'text' | 'md' }) {
  const t = useTranslations('crm');
  const [text, setText] = useState(() => (initialFormat === 'md' ? initial : plainToMarkdown(initial)));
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
      body: JSON.stringify({ signature: text, signatureFormat: 'md' }),
    }).catch(() => null);
    setBusy(false);
    const body = (await res?.json().catch(() => null)) as { signature?: string; error?: string } | null;
    if (!res?.ok || typeof body?.signature !== 'string') {
      setError(body?.error === 'signature_too_long' ? t('settings.signatureTooLong', { max: SIGNATURE_MAX }) : t('errors.generic'));
      return;
    }
    setSaved(true);
  }

  return (
    <div className="ui-field" data-testid="crm-email-signature">
      <span className="label" id="crm-email-signature-label">
        {t('settings.signatureLabel')}
      </span>
      <div className="sig-editor" aria-describedby="crm-email-signature-help">
        <NoteEditor
          value={text}
          onChange={(md) => {
            setText(md);
            setSaved(false);
          }}
          people={NO_PEOPLE}
          ariaLabel={t('settings.signatureLabel')}
          placeholder={t('settings.signaturePlaceholder')}
          testId="crm-email-signature-input"
        />
      </div>
      {text.length > SIGNATURE_MAX && (
        <p className="form-error" role="alert">
          {t('settings.signatureTooLong', { max: SIGNATURE_MAX })}
        </p>
      )}
      <p className="ui-help" id="crm-email-signature-help">
        {t('settings.signatureHelp')}
      </p>
      <div className="form-actions">
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy || text.length > SIGNATURE_MAX} onClick={() => void save()} data-testid="crm-email-signature-save">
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
