'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { TrackProjectRow } from '@/lib/db';

interface AutoCyclesSettingsProps {
  project: TrackProjectRow;
  isAdmin: boolean;
  /** El proyecto guardado (y, si se activó, los cycles nuevos ya creados). */
  onSaved: (project: TrackProjectRow) => void | Promise<void>;
}

const WEEKS = [1, 2, 3, 4, 6, 8];
const COOLDOWN = [0, 1, 2, 3, 4];
const UPCOMING = [1, 2, 3, 4, 6, 8];
/** Lunes primero, como Linear; 0 = domingo. */
const START_DAYS = [1, 2, 3, 4, 5, 6, 0];

/**
 * Cycles automáticos del proyecto (arriba del panel de ciclos): activar,
 * duración en semanas, nombre, enfriamiento entre cycles y cuántos próximos
 * tener creados y día de inicio (como Linear); y, con o sin automáticos, si
 * los issues sin cycle que pasan a empezado o terminado entran al cycle en
 * curso (se guarda al tildar). Al activarlos el server crea ya el actual y
 * el próximo; después el tick diario los mantiene y arrastra lo sin terminar.
 */
export default function AutoCyclesSettings({ project, isAdmin, onSaved }: AutoCyclesSettingsProps) {
  const t = useTranslations('track');
  const locale = useLocale();
  // 2023-01-01 fue domingo: el día 1 + d cae en el día de la semana d.
  const dayName = (d: number) => new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(Date.UTC(2023, 0, 1 + d));
  const [enabled, setEnabled] = useState(Boolean(project.cycle_auto));
  const [weeks, setWeeks] = useState(project.cycle_weeks ?? 2);
  const [prefix, setPrefix] = useState(project.cycle_name || t('autoCycles.defaultPrefix'));
  const [cooldown, setCooldown] = useState(project.cycle_cooldown ?? 0);
  const [upcoming, setUpcoming] = useState(project.cycle_upcoming ?? 1);
  const [startDay, setStartDay] = useState<number | null>(project.cycle_start_day ?? null);
  const [addStarted, setAddStarted] = useState(Boolean(project.cycle_add_started));
  const [addCompleted, setAddCompleted] = useState(Boolean(project.cycle_add_completed));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<'saved' | 'error' | null>(null);
  const dirty =
    enabled !== Boolean(project.cycle_auto) ||
    weeks !== (project.cycle_weeks ?? 2) ||
    cooldown !== (project.cycle_cooldown ?? 0) ||
    upcoming !== (project.cycle_upcoming ?? 1) ||
    startDay !== (project.cycle_start_day ?? null) ||
    prefix.trim() !== (project.cycle_name || t('autoCycles.defaultPrefix'));
  // Con los automáticos ya prendidos, cambiar duración, pausa o próximos vuelve a fechar los próximos.
  const replan =
    Boolean(project.cycle_auto) &&
    (weeks !== (project.cycle_weeks ?? 2) ||
      cooldown !== (project.cycle_cooldown ?? 0) ||
      upcoming !== (project.cycle_upcoming ?? 1) ||
      startDay !== (project.cycle_start_day ?? null));

  async function save(nextEnabled = enabled) {
    if (!isAdmin || busy) return;
    setBusy(true);
    setStatus(null);
    const res = await fetch(`/api/track/projects/${project.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cycleAuto: nextEnabled,
        cycleWeeks: weeks,
        cycleCooldown: cooldown,
        cycleUpcoming: upcoming,
        cycleStartDay: startDay,
        cycleName: prefix.trim() || t('autoCycles.defaultPrefix'),
      }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      setStatus('error');
      return;
    }
    setStatus('saved');
    await onSaved((await res.json()) as TrackProjectRow);
  }

  // Auto-agregar al cycle en curso: se guarda al tildar, solo ese campo.
  async function saveAutoAdd(field: 'cycleAddStarted' | 'cycleAddCompleted', value: boolean) {
    if (!isAdmin || busy) return;
    const set = field === 'cycleAddStarted' ? setAddStarted : setAddCompleted;
    set(value);
    setBusy(true);
    setStatus(null);
    const res = await fetch(`/api/track/projects/${project.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ [field]: value }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      set(!value);
      setStatus('error');
      return;
    }
    setStatus('saved');
    await onSaved((await res.json()) as TrackProjectRow);
  }

  return (
    <div className="track-auto-cycles" data-testid="track-auto-cycles">
      <label className="ui-switch">
        <input
          type="checkbox"
          role="switch"
          checked={enabled}
          disabled={!isAdmin || busy}
          onChange={(e) => {
            setEnabled(e.target.checked);
            void save(e.target.checked);
          }}
          aria-describedby="track-auto-cycles-help"
          data-testid="track-auto-cycles-toggle"
        />
        {t('autoCycles.enable')}
      </label>
      <p className="ui-help" id="track-auto-cycles-help">
        {t('autoCycles.help')}
      </p>
      {enabled && (
        <div className="ui-fields-2">
          <div className="ui-field">
            <label className="label" htmlFor="track-auto-cycles-weeks">
              {t('autoCycles.length')}
            </label>
            <select
              id="track-auto-cycles-weeks"
              className="select"
              value={weeks}
              disabled={!isAdmin}
              onChange={(e) => setWeeks(Number(e.target.value))}
            >
              {WEEKS.map((w) => (
                <option key={w} value={w}>
                  {t('autoCycles.weeks', { count: w })}
                </option>
              ))}
            </select>
          </div>
          <div className="ui-field">
            <label className="label" htmlFor="track-auto-cycles-start-day">
              {t('autoCycles.startDay')}
            </label>
            <select
              id="track-auto-cycles-start-day"
              className="select"
              value={startDay ?? ''}
              disabled={!isAdmin}
              onChange={(e) => setStartDay(e.target.value === '' ? null : Number(e.target.value))}
              aria-describedby="track-auto-cycles-start-day-help"
              data-testid="track-auto-cycles-start-day"
            >
              <option value="">{t('autoCycles.anyDay')}</option>
              {START_DAYS.map((d) => (
                <option key={d} value={d}>
                  {dayName(d)}
                </option>
              ))}
            </select>
            <p className="ui-help" id="track-auto-cycles-start-day-help">
              {t('autoCycles.startDayHelp')}
            </p>
          </div>
          <div className="ui-field">
            <label className="label" htmlFor="track-auto-cycles-cooldown">
              {t('autoCycles.cooldown')}
            </label>
            <select
              id="track-auto-cycles-cooldown"
              className="select"
              value={cooldown}
              disabled={!isAdmin}
              onChange={(e) => setCooldown(Number(e.target.value))}
              aria-describedby="track-auto-cycles-cooldown-help"
              data-testid="track-auto-cycles-cooldown"
            >
              {COOLDOWN.map((w) => (
                <option key={w} value={w}>
                  {w === 0 ? t('autoCycles.noCooldown') : t('autoCycles.weeks', { count: w })}
                </option>
              ))}
            </select>
            <p className="ui-help" id="track-auto-cycles-cooldown-help">
              {t('autoCycles.cooldownHelp')}
            </p>
          </div>
          <div className="ui-field">
            <label className="label" htmlFor="track-auto-cycles-upcoming">
              {t('autoCycles.upcoming')}
            </label>
            <select
              id="track-auto-cycles-upcoming"
              className="select"
              value={upcoming}
              disabled={!isAdmin}
              onChange={(e) => setUpcoming(Number(e.target.value))}
              aria-describedby="track-auto-cycles-upcoming-help"
              data-testid="track-auto-cycles-upcoming"
            >
              {UPCOMING.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <p className="ui-help" id="track-auto-cycles-upcoming-help">
              {t('autoCycles.upcomingHelp')}
            </p>
          </div>
          <div className="ui-field">
            <label className="label" htmlFor="track-auto-cycles-prefix">
              {t('autoCycles.prefix')}
            </label>
            <input
              id="track-auto-cycles-prefix"
              className="input"
              value={prefix}
              maxLength={40}
              disabled={!isAdmin}
              onChange={(e) => setPrefix(e.target.value)}
              aria-describedby="track-auto-cycles-prefix-help"
            />
            <p className="ui-help" id="track-auto-cycles-prefix-help">
              {t('autoCycles.prefixHelp')}
            </p>
          </div>
        </div>
      )}
      {enabled && isAdmin && dirty && (
        <>
          {replan && (
            <p className="ui-help" data-testid="track-auto-cycles-replan">
              {t('autoCycles.replanHelp')}
            </p>
          )}
          <div className="track-inline-form-actions">
            <button type="button" className="btn btn-sm" onClick={() => void save()} aria-busy={busy || undefined} data-testid="track-auto-cycles-save">
              {t('autoCycles.save')}
            </button>
          </div>
        </>
      )}
      <fieldset className="track-auto-cycles-add">
        <legend className="label">{t('autoCycles.autoAdd')}</legend>
        <label className="ui-check">
          <input
            type="checkbox"
            checked={addStarted}
            disabled={!isAdmin || busy}
            onChange={(e) => void saveAutoAdd('cycleAddStarted', e.target.checked)}
            data-testid="track-auto-cycles-add-started"
          />
          {t('autoCycles.addStarted')}
        </label>
        <label className="ui-check">
          <input
            type="checkbox"
            checked={addCompleted}
            disabled={!isAdmin || busy}
            onChange={(e) => void saveAutoAdd('cycleAddCompleted', e.target.checked)}
            data-testid="track-auto-cycles-add-completed"
          />
          {t('autoCycles.addCompleted')}
        </label>
        <p className="ui-help">{t('autoCycles.autoAddHelp')}</p>
      </fieldset>
      <p className="ui-help" role="status">
        {status === 'saved' ? t('autoCycles.saved') : status === 'error' ? t('autoCycles.error') : !isAdmin ? t('autoCycles.adminOnly') : ''}
      </p>
    </div>
  );
}
