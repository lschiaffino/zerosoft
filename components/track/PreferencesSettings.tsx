'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import FormSection from '@/components/ui/FormSection';
import type { TrackUserPrefs } from '@/lib/track-user-prefs';
import { setCachedTrackPrefs, type TrackPrefsState } from './trackPrefs';
import { DEFAULT_TRACK_HOME, parseTrackHome, parseTrackHomeValue, trackHomeValue, type TrackHome } from '@/lib/track-home';
import { personalViewHref } from '@/lib/track-routes';
import { fetchAllTrackTeams } from './fetchAllTeams';

/** Las vistas fijas, en el orden del selector. */
const FIXED_HOME = ['overview', 'my-issues', 'inbox', 'issues'] as const;
type HomeOption = { value: string; label: string };
type HomeOptions = { cycles: HomeOption[]; favorites: HomeOption[] };

const rowsOf = <T,>(url: string): Promise<T[] | null> =>
  fetch(url)
    .then((r) => (r.ok ? (r.json() as Promise<{ rows: T[] }>) : null))
    .then((d) => (d && Array.isArray(d.rows) ? d.rows : null))
    .catch(() => null);

/**
 * Lo que se puede elegir además de las vistas fijas: el cycle en curso de cada team que la persona ve y sus
 * vistas favoritas (las de team con estrella y las personales), con los mismos pedidos que usa el sidebar.
 */
async function loadHomeOptions(): Promise<HomeOptions> {
  const [teams, views, personal] = await Promise.all([
    fetchAllTrackTeams<{ id: string; name: string; status: string }>(),
    rowsOf<{ id: string; name: string; project_name?: string }>('/api/track/views/favorites'),
    rowsOf<{ id: string; name: string; listKey: string }>('/api/track/list-views?all=1'),
  ]);
  return {
    cycles: (teams ?? []).filter((p) => p.status === 'active').map((p) => ({ value: trackHomeValue({ view: 'current-cycle', target: p.id }), label: p.name })),
    favorites: [
      ...(personal ?? []).filter((v) => personalViewHref(v)).map((v) => ({ value: trackHomeValue({ view: 'favorite', target: `pview:${v.id}` }), label: v.name })),
      ...(views ?? []).map((v) => ({
        value: trackHomeValue({ view: 'favorite', target: `view:${v.id}` }),
        label: v.project_name ? `${v.project_name} · ${v.name}` : v.name,
      })),
    ],
  };
}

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
  const [home, setHome] = useState<TrackHome>(DEFAULT_TRACK_HOME);
  // null mientras cargan: lo elegido se sigue mostrando, sin perderse al guardar.
  const [options, setOptions] = useState<HomeOptions | null>(null);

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
        setHome(parseTrackHome(data.homeView, data.homeTarget));
      });
    void loadHomeOptions().then((o) => {
      if (alive) setOptions(o);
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
      body: JSON.stringify({ ...prefs, homeView: home.view, homeTarget: home.target }),
    }).catch(() => null);
    if (!res?.ok) return t('error');
    const data = (await res.json().catch(() => null)) as TrackPrefsState | null;
    if (data) {
      setPrefs(data.prefs);
      setHome(parseTrackHome(data.homeView, data.homeTarget));
      // El composer y copiar la rama usan las nuevas sin recargar.
      setCachedTrackPrefs(data);
    }
  }

  const homeValue = trackHomeValue(home);
  // Lo guardado que no está entre las opciones: todavía cargan, o el team o la vista ya no están a su alcance.
  const orphan = Boolean(home.target) && ![...(options?.cycles ?? []), ...(options?.favorites ?? [])].some((o) => o.value === homeValue);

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
        <div className="ui-field">
          <label className="label" htmlFor="track-pref-home">
            {t('homeView.label')}
          </label>
          <select
            id="track-pref-home"
            className="select track-pref-home"
            value={homeValue}
            disabled={!prefs}
            onChange={(e) => setHome(parseTrackHomeValue(e.target.value))}
            aria-describedby="track-pref-home-help"
            data-testid="track-pref-home"
          >
            {FIXED_HOME.map((view) => (
              <option key={view} value={view}>
                {t(`homeView.options.${view}`)}
              </option>
            ))}
            {options?.cycles.length ? (
              <optgroup label={t('homeView.groups.cycle')} data-testid="track-pref-home-cycles">
                {options.cycles.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {options?.favorites.length ? (
              <optgroup label={t('homeView.groups.favorite')} data-testid="track-pref-home-favorites">
                {options.favorites.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {orphan ? (
              <option value={homeValue} data-testid="track-pref-home-orphan">
                {options ? t('homeView.missing') : t('homeView.loading')}
              </option>
            ) : null}
          </select>
          <p className="ui-help" id="track-pref-home-help">
            {t('homeView.help')}
          </p>
        </div>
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
