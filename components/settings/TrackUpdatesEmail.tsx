'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import FormSection from '@/components/ui/FormSection';

type Frequency = 'off' | 'daily' | 'weekly';

/**
 * Ajustes › Avisos: el resumen de updates de Track por email (lib/track-updates-email.ts), apagado, cada mañana o
 * los lunes. Arranca apagado. Es de la persona.
 */
export default function TrackUpdatesEmail({ initial }: { initial: Frequency }) {
  const t = useTranslations('settings.trackUpdatesEmail');
  const [value, setValue] = useState<Frequency>(initial);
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
          body: JSON.stringify({ frequency: value, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
        }).catch(() => null);
        if (!res?.ok) return t('saveError');
        setValue(((await res.json()) as { frequency: Frequency }).frequency);
      }}
    >
      <div className="ui-field">
        <label className="label" htmlFor="track-updates-email-frequency">
          {t('label')}
        </label>
        <select
          id="track-updates-email-frequency"
          className="select"
          value={value}
          onChange={(e) => setValue(e.target.value as Frequency)}
          data-testid="track-updates-email"
        >
          <option value="off">{t('off')}</option>
          <option value="daily">{t('daily')}</option>
          <option value="weekly">{t('weekly')}</option>
        </select>
      </div>
    </FormSection>
  );
}
