'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';

/**
 * CRM › Calidad de datos: "Avisarme de problemas nuevos". Prende o apaga el
 * evento `dataQuality` de los avisos del CRM de quien mira (bandeja; el email
 * se elige en Ajustes del CRM › Avisos). Apagarlo apaga los dos canales.
 */
export default function DataQualityAlertToggle({ initial }: { initial: boolean }) {
  const t = useTranslations('crm.dataQuality.alerts');
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function change(next: boolean) {
    const before = on;
    setOn(next);
    setBusy(true);
    setError(false);
    const res = await fetch('/api/crm/notify-prefs', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ dataQuality: next ? { inbox: true } : { inbox: false, email: false } }),
    }).catch(() => null);
    const data = res?.ok ? ((await res.json().catch(() => null)) as { prefs?: { dataQuality?: { inbox: boolean; email: boolean } } } | null) : null;
    const saved = data?.prefs?.dataQuality;
    if (saved) setOn(saved.inbox || saved.email);
    else {
      setOn(before);
      setError(true);
    }
    setBusy(false);
  }

  return (
    <div className="crm-dq-alerts" data-testid="crm-dq-alerts">
      <label className="ui-switch">
        <input
          type="checkbox"
          role="switch"
          checked={on}
          disabled={busy}
          aria-describedby="crm-dq-alerts-help"
          data-testid="crm-dq-alerts-toggle"
          onChange={(e) => change(e.target.checked)}
        />
        {t('label')}
      </label>
      <p id="crm-dq-alerts-help" className="ui-help crm-dq-alerts-help">
        {t('help')}
      </p>
      {error && (
        <p className="form-error" role="alert" data-testid="crm-dq-alerts-error">
          {t('error')}
        </p>
      )}
    </div>
  );
}
