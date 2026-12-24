'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import FormSection from '@/components/ui/FormSection';
import type { TrackUserPrefs } from '@/lib/track-user-prefs';
import { setCachedTrackPrefs, type TrackPrefsState } from './trackPrefs';

type Key = keyof TrackUserPrefs;

/** Las preferencias en el orden de la pantalla, con su testid. */
const ITEMS: Array<{ key: Key; testid: string }> = [
  { key: 'assignNewToMe', testid: 'track-pref-assign-new' },
  { key: 'startAssignsMe', testid: 'track-pref-start-assigns' },
  { key: 'branchCopyStart', testid: 'track-pref-branch-start' },
  { key: 'branchCopyAssign', testid: 'track-pref-branch-assign' },
];

/**
 * Ajustes de Track › Preferencias, por persona, como Preferences › Automations
 * and workflows de Linear: asignarse los issues nuevos, asignarse lo que pasa a
 * en curso y qué hace copiar la rama de git (pasar a en curso, asignarse).
 */
export default function PreferencesSettings() {
  const t = useTranslations('track.prefs');
  const [prefs, setPrefs] = useState<TrackUserPrefs | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    void fetch('/api/track/preferences')
      .then((res) => (res.ok ? (res.json() as Promise<TrackPrefsState>) : null))
      .catch(() => null)
      .then((data) => {
        if (!alive) return;
        if (!data) {
          setLoadFailed(true);
          return;
        }
        setPrefs(data.prefs);
      });
    return () => {
      alive = false;
    };
  }, []);

  async function save(): Promise<string | void> {
    if (!prefs) return;
    const res = await fetch('/api/track/preferences', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(prefs),
    }).catch(() => null);
    if (!res?.ok) return t('error');
    const data = (await res.json().catch(() => null)) as TrackPrefsState | null;
    if (data) {
      setPrefs(data.prefs);
      // El composer y copiar la rama usan las nuevas sin recargar.
      setCachedTrackPrefs(data);
    }
  }

  return (
    <div data-testid="track-prefs-settings">
      <FormSection
        setting="track-preferences"
        title={t('title')}
        description={t('help')}
        onSubmit={() => save()}
        disabled={!prefs}
        note={loadFailed ? t('loadError') : undefined}
      >
        {ITEMS.map(({ key, testid }) => (
          <div className="ui-field" key={key}>
            <label className="ui-check" htmlFor={testid}>
              <input
                id={testid}
                type="checkbox"
                checked={prefs?.[key] ?? false}
                disabled={!prefs}
                onChange={(e) => setPrefs((cur) => (cur ? { ...cur, [key]: e.target.checked } : cur))}
                aria-describedby={`${testid}-help`}
                data-testid={testid}
              />
              <span>{t(`${key}.label`)}</span>
            </label>
            <p className="ui-help" id={`${testid}-help`}>
              {t(`${key}.help`)}
            </p>
          </div>
        ))}
      </FormSection>
    </div>
  );
}
