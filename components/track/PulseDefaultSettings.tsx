'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import FormSection from '@/components/ui/FormSection';

type Frequency = 'off' | 'daily' | 'weekly';
const FREQUENCIES: Frequency[] = ['off', 'daily', 'weekly'];

/**
 * Track › Ajustes › Avisos: la frecuencia por defecto del resumen de updates (Pulse) del workspace
 * (lib/track-updates-email.ts). La cambia un admin; vale para quien no eligió la suya en Ajustes › Avisos, y le llega
 * a la bandeja de Track. Los demás la ven sin poder cambiarla.
 */
export default function PulseDefaultSettings() {
  const t = useTranslations('track.pulseDefault');
  const [value, setValue] = useState<Frequency | null>(null);
  const [admin, setAdmin] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    void fetch('/api/track/pulse-default')
      .then((res) => (res.ok ? (res.json() as Promise<{ frequency: Frequency; admin: boolean }>) : null))
      .then((data) => {
        if (!alive) return;
        if (!data) return setLoadFailed(true);
        setValue(data.frequency);
        setAdmin(data.admin);
      })
      .catch(() => alive && setLoadFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  const save = async (): Promise<string | void> => {
    if (!value) return;
    const res = await fetch('/api/track/pulse-default', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ frequency: value }),
    }).catch(() => null);
    if (!res?.ok) return t('error');
  };

  return (
    <div data-testid="track-pulse-default">
      <FormSection
        setting="track-pulse-default"
        title={t('title')}
        description={t('help')}
        onSubmit={admin ? () => save() : undefined}
        footer={admin ? undefined : <p className="ui-help">{t('adminOnly')}</p>}
        disabled={!value || !admin}
        note={loadFailed ? t('error') : undefined}
      >
        <div className="ui-field">
          <label className="label" htmlFor="track-pulse-default-frequency">
            {t('label')}
          </label>
          <select
            id="track-pulse-default-frequency"
            className="select"
            value={value ?? ''}
            disabled={!value || !admin}
            onChange={(e) => setValue(e.target.value as Frequency)}
            aria-describedby="track-pulse-default-own"
            data-testid="track-pulse-default-frequency"
          >
            {!value && <option value="" />}
            {FREQUENCIES.map((f) => (
              <option key={f} value={f}>
                {t(f)}
              </option>
            ))}
          </select>
          <p className="ui-help" id="track-pulse-default-own">
            {t('own')}{' '}
            <Link href="/app/settings/notifications#track-updates-email" prefetch={false} className="track-help-link" data-testid="track-pulse-default-own-link">
              {t('ownLink')}
            </Link>
            .
          </p>
        </div>
      </FormSection>
    </div>
  );
}
