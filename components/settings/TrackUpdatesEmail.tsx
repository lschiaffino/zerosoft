'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import FormSection from '@/components/ui/FormSection';

type Frequency = 'off' | 'daily' | 'weekly';
export interface TrackUpdatesPrefs {
  frequency: Frequency;
  inbox: boolean;
  email: boolean;
}

/**
 * Ajustes › Avisos: el resumen de updates de Track (lib/track-updates-email.ts), apagado, cada mañana o los lunes, y
 * por dónde llega: un aviso en la bandeja de Track (abre Track › Updates, como el Pulse de Linear) y/o un email.
 * Arranca apagado. Es de la persona.
 */
export default function TrackUpdatesEmail({ initial }: { initial: TrackUpdatesPrefs }) {
  const t = useTranslations('settings.trackUpdatesEmail');
  const [value, setValue] = useState<TrackUpdatesPrefs>(initial);
  const off = value.frequency === 'off';
  return (
    <FormSection
      setting="notifications-track-updates"
      id="track-updates-email"
      title={t('title')}
      description={t('desc')}
      onSubmit={async () => {
        const res = await fetch('/api/track-updates-email', {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...value, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
        }).catch(() => null);
        if (!res?.ok) return t('saveError');
        setValue((await res.json()) as TrackUpdatesPrefs);
      }}
    >
      <div className="ui-field">
        <label className="label" htmlFor="track-updates-email-frequency">
          {t('label')}
        </label>
        <select
          id="track-updates-email-frequency"
          className="select"
          value={value.frequency}
          onChange={(e) => setValue((v) => ({ ...v, frequency: e.target.value as Frequency }))}
          data-testid="track-updates-email"
        >
          <option value="off">{t('off')}</option>
          <option value="daily">{t('daily')}</option>
          <option value="weekly">{t('weekly')}</option>
        </select>
      </div>
      <fieldset className="st-fieldset st-email-prefs" disabled={off} data-testid="track-updates-channels">
        <legend className="label">{t('channels')}</legend>
        <label className="ui-check st-email-pref" htmlFor="track-updates-inbox">
          <input
            id="track-updates-inbox"
            type="checkbox"
            checked={value.inbox}
            onChange={(e) => setValue((v) => ({ ...v, inbox: e.target.checked }))}
            data-testid="track-updates-inbox"
          />
          <span>
            <span className="st-email-pref-label">{t('inbox')}</span>
            <span className="ui-help st-email-pref-help">{t('inboxHelp')}</span>
          </span>
        </label>
        <label className="ui-check st-email-pref" htmlFor="track-updates-by-email">
          <input
            id="track-updates-by-email"
            type="checkbox"
            checked={value.email}
            onChange={(e) => setValue((v) => ({ ...v, email: e.target.checked }))}
            data-testid="track-updates-by-email"
          />
          <span>
            <span className="st-email-pref-label">{t('email')}</span>
            <span className="ui-help st-email-pref-help">{t('emailHelp')}</span>
          </span>
        </label>
      </fieldset>
    </FormSection>
  );
}
