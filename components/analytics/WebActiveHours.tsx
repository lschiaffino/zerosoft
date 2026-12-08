'use client';

import { useId, useMemo, useState, type CSSProperties } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { ActiveHours } from '@/lib/analytics/types';
import { fmtNumber } from './client';

type Metric = 'visitors' | 'pageviews';
const HOURS = Array.from({ length: 24 }, (_, h) => h);

/** Nombres de los días, lunes primero (el 1 de enero de 2024 fue lunes). */
function weekdays(locale: string, weekday: 'short' | 'long'): string[] {
  const f = new Intl.DateTimeFormat(locale, { weekday, timeZone: 'UTC' });
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2024, 0, 1 + i))));
}

/** Fuerza del color de una celda: 0 sin datos; si hay, entre 10% y 85% del color de Pulse. */
export function cellStrength(value: number, max: number): number {
  if (value <= 0 || max <= 0) return 0;
  return Math.round(10 + (Math.min(value, max) / max) * 75);
}

/**
 * Horas activas (como el mapa de calor de PostHog): visitantes o pageviews por
 * día de la semana y hora, en la zona horaria del proyecto.
 */
export default function WebActiveHours({ data }: { data: ActiveHours }) {
  const t = useTranslations('analyticsMore.web.hours');
  const locale = useLocale();
  const titleId = useId();
  const [metric, setMetric] = useState<Metric>('visitors');
  const short = useMemo(() => weekdays(locale, 'short'), [locale]);
  const long = useMemo(() => weekdays(locale, 'long'), [locale]);
  const grid = data[metric];
  const max = Math.max(0, ...grid.flat());
  const hourLabel = (h: number) => `${String(h).padStart(2, '0')}:00`;

  return (
    <section className="an-panel an-hours" aria-labelledby={titleId} data-testid="an-active-hours">
      <div className="an-hours-head">
        <h3 className="an-h3" id={titleId}>
          {t('title')}
        </h3>
        <div className="btn-group" role="group" aria-label={t('metric')}>
          {(['visitors', 'pageviews'] as const).map((m) => (
            <button key={m} type="button" className="btn btn-sm" aria-pressed={metric === m} data-testid={`an-hours-${m}`} onClick={() => setMetric(m)}>
              {t(m)}
            </button>
          ))}
        </div>
      </div>
      <p className="an-small an-muted an-hours-desc">{t('description')}</p>
      {max === 0 ? (
        <p className="an-small an-muted" data-testid="an-hours-empty">
          {t('empty')}
        </p>
      ) : (
        <table className="an-hours-grid" data-testid="an-hours-grid">
          <caption className="sr-only">{t('caption', { metric: t(metric) })}</caption>
          <thead>
            <tr>
              <th scope="col" className="an-hours-day">
                <span className="sr-only">{t('day')}</span>
              </th>
              {HOURS.map((h) => (
                <th key={h} scope="col" className="an-hours-hour">
                  <span aria-hidden="true">{h % 3 === 0 ? h : ''}</span>
                  <span className="sr-only">{hourLabel(h)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.map((row, d) => (
              <tr key={d}>
                <th scope="row" className="an-hours-day">
                  <span aria-hidden="true">{short[d]}</span>
                  <span className="sr-only">{long[d]}</span>
                </th>
                {row.map((v, h) => {
                  const label = t('cell', { day: long[d], hour: hourLabel(h), count: v, formatted: fmtNumber(v, locale), metric });
                  return (
                    <td key={h} title={label} data-value={v} style={{ '--an-hours-strength': `${cellStrength(v, max)}%` } as CSSProperties}>
                      <span className="sr-only">{fmtNumber(v, locale)}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
