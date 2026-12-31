'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import FormSection from '@/components/ui/FormSection';
import AdvancedSection from '@/components/ui/AdvancedSection';

/**
 * Ajustes › Avisos: el resumen del día de Lines e Inbox (lib/daily-brief.ts).
 * El email de la mañana y, bajo Avanzado, la tarjeta "Hoy" arriba de las dos
 * apps. Los dos arrancan apagados. Son de la persona, en cualquier workspace.
 */
export default function DailyBriefEmail({ initial, initialCard }: { initial: boolean; initialCard: boolean }) {
  const t = useTranslations('settings.dailyBrief');
  const [on, setOn] = useState(initial);
  const [card, setCard] = useState(initialCard);
  return (
    <FormSection
      setting="notifications-daily-brief"
      id="daily-brief"
      title={t('title')}
      description={t('desc')}
      onSubmit={async () => {
        const res = await fetch('/api/daily-brief', {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email: on, card, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
        }).catch(() => null);
        if (!res?.ok) return t('saveError');
        const saved = (await res.json()) as { email: boolean; card: boolean };
        setOn(saved.email);
        setCard(saved.card);
      }}
    >
      <label className="ui-check st-email-pref" htmlFor="daily-brief-email">
        <input id="daily-brief-email" type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} data-testid="daily-brief-email" />
        <span>
          <span className="st-email-pref-label">{t('label')}</span>
          <span className="ui-help st-email-pref-help">{t('help')}</span>
        </span>
      </label>
      <AdvancedSection storageKey="settings.daily-brief">
        <label className="ui-check st-email-pref" htmlFor="daily-brief-card">
          <input id="daily-brief-card" type="checkbox" checked={card} onChange={(e) => setCard(e.target.checked)} data-testid="daily-brief-card" />
          <span>
            <span className="st-email-pref-label">{t('cardLabel')}</span>
            <span className="ui-help st-email-pref-help">{t('cardHelp')}</span>
          </span>
        </label>
      </AdvancedSection>
    </FormSection>
  );
}
