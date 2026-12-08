'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { NEVER_LOG_MAX } from '@/lib/crm-email-never-log-shared';

/**
 * Ajustes › Integraciones › Nunca registrar: direcciones y dominios cuyos
 * emails no se registran en el CRM (lib/crm-email-never-log.ts). Una entrada
 * por línea, como los resultados de llamadas; solo admins guardan.
 */
export default function NeverLogSetting({ initial, canEdit }: { initial: string[]; canEdit: boolean }) {
  const t = useTranslations('crm');
  const [text, setText] = useState(initial.join('\n'));
  const [count, setCount] = useState(initial.length);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setSaved(false);
    setError(null);
    const res = await fetch('/api/crm/email-settings', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ neverLog: text.split('\n') }),
    }).catch(() => null);
    setBusy(false);
    const body = (await res?.json().catch(() => null)) as { neverLog?: string[]; error?: string; invalid?: string[] } | null;
    if (!res?.ok || !body?.neverLog) {
      if (body?.error === 'invalid_entries' && body.invalid?.length) setError(t('settings.neverLogInvalid', { list: body.invalid.join(', ') }));
      else if (body?.error === 'too_many') setError(t('settings.neverLogTooMany', { max: NEVER_LOG_MAX }));
      else setError(t('errors.generic'));
      return;
    }
    // Lo guardado vuelve normalizado (minúsculas, sin repetidos ni "*@").
    setText(body.neverLog.join('\n'));
    setCount(body.neverLog.length);
    setSaved(true);
  }

  return (
    <div className="ui-field" data-testid="crm-never-log">
      <label className="label" htmlFor="crm-never-log-input">
        {t('settings.neverLogLabel')}
      </label>
      <textarea
        id="crm-never-log-input"
        className="textarea"
        rows={6}
        value={text}
        disabled={!canEdit || busy}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        placeholder={'example.com\nname@example.com'}
        onChange={(e) => {
          setText(e.target.value);
          setSaved(false);
        }}
        aria-describedby="crm-never-log-help"
        aria-invalid={error ? true : undefined}
        data-testid="crm-never-log-input"
      />
      <p className="ui-help" id="crm-never-log-help">
        {t('settings.neverLogHelp', { max: NEVER_LOG_MAX })} <span data-testid="crm-never-log-count">{t('settings.neverLogCount', { count })}</span>
      </p>
      {canEdit ? (
        <div className="form-actions">
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void save()} data-testid="crm-never-log-save">
            {t('common.save')}
          </button>
          {saved && (
            <span className="saved-note" role="status">
              {t('common.saved')}
            </span>
          )}
        </div>
      ) : (
        <p className="ui-help">{t('settings.trackingAdminOnly')}</p>
      )}
      {error && (
        <p className="form-error" role="alert" data-testid="crm-never-log-error">
          {error}
        </p>
      )}
    </div>
  );
}
