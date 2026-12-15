'use client';

import { useMounted } from '@/components/ui/useMounted';
import { Fragment, useCallback, useEffect, useId, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { LiveEvent, PropertyFilter } from '@/lib/analytics/types';
import { activeFilterCount, activityUrl, EMPTY_ACTIVITY, eventJson, localInputToMs, type ActivityFilters } from '@/lib/analytics/events-explorer';
import { api, fmtTime } from './client';
import { cleanFilters, EventInput, FilterList, useProjectMeta } from './Filters';
import { RecordingLink, useSessionRecordings } from './replay/RecordingLink';

const POLL_MS = 3000;

/**
 * Eventos en vivo (la pestaña Activity de PostHog): los últimos 100 y, cada
 * 3 s, lo nuevo arriba. Pausa, filtro por evento, filtros de propiedades del
 * evento o la persona, un rango de fechas (con "hasta" se salta a un momento y
 * deja de seguir lo nuevo) y el detalle de cada evento como propiedades o JSON.
 */
export default function LiveEvents({ projectId, initial }: { projectId: string; initial: LiveEvent[] }) {
  const t = useTranslations('analytics.events');
  const locale = useLocale();
  const mounted = useMounted();
  const meta = useProjectMeta(projectId);
  const [events, setEvents] = useState<LiveEvent[]>(initial);
  const [paused, setPaused] = useState(false);
  const [filter, setFilter] = useState('');
  const [propFilters, setPropFilters] = useState<PropertyFilter[]>([]);
  const [since, setSince] = useState('');
  const [until, setUntil] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [view, setView] = useState<'props' | 'json'>('props');
  const [copied, setCopied] = useState<number | null>(null);
  const [error, setError] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [loading, setLoading] = useState(false);
  const [older, setOlder] = useState(initial.length >= 100);
  const latest = useRef(initial[0]?.id ?? 0);
  const recordings = useSessionRecordings(projectId, events);
  const applied = useRef<ActivityFilters>(EMPTY_ACTIVITY);
  const [appliedState, setAppliedState] = useState<ActivityFilters>(EMPTY_ACTIVITY);
  const panelId = useId();
  // Con un "hasta" se mira un momento del pasado: no se sigue lo nuevo.
  const frozen = appliedState.until != null;
  const count = activeFilterCount(appliedState);

  const q = (cursor: Record<string, string>) => activityUrl(projectId, applied.current, cursor);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const { events: rows } = await api<{ events: LiveEvent[] }>(q({}));
      setEvents(rows);
      latest.current = rows[0]?.id ?? 0;
      setOlder(rows.length >= 100);
      setOpen(null);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const apply = (next: ActivityFilters) => {
    if (next.since != null && next.until != null && next.since > next.until) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    applied.current = next;
    setAppliedState(next);
    void reload();
  };

  const clear = () => {
    setPropFilters([]);
    setSince('');
    setUntil('');
    apply({ ...EMPTY_ACTIVITY, event: filter.trim() });
  };

  useEffect(() => {
    if (paused || frozen) return;
    let busy = false;
    const tick = async () => {
      // Pestaña oculta: no se pide nada; al volver se trae lo nuevo enseguida.
      if (busy || document.visibilityState !== 'visible') return;
      busy = true;
      try {
        const { events: rows } = await api<{ events: LiveEvent[] }>(q({ after: String(latest.current) }));
        if (rows.length) {
          latest.current = rows[0].id;
          setEvents((prev) => [...rows, ...prev].slice(0, 500));
        }
        setError(false);
      } catch {
        setError(true);
      } finally {
        busy = false;
      }
    };
    const id = setInterval(tick, POLL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused, frozen, projectId]);

  const loadOlder = async () => {
    const last = events[events.length - 1];
    if (!last) return;
    try {
      const { events: rows } = await api<{ events: LiveEvent[] }>(q({ before: String(last.id) }));
      setEvents((prev) => [...prev, ...rows]);
      setOlder(rows.length >= 100);
      setError(false);
    } catch {
      setError(true);
    }
  };

  return (
    <div className="an-live">
      <form
        className="an-live-form"
        onSubmit={(e) => {
          e.preventDefault();
          apply({ event: filter.trim(), filters: cleanFilters(propFilters), since: localInputToMs(since), until: localInputToMs(until) });
        }}
      >
        <div className="an-toolbar">
          <label className="an-live-filter an-inline-field">
            <span className="label">{t('filter')}</span>
            <EventInput value={filter} onChange={setFilter} meta={meta} label={t('filter')} />
          </label>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            aria-expanded={showFilters}
            aria-controls={panelId}
            onClick={() => setShowFilters((v) => !v)}
            data-testid="an-live-filters-toggle"
          >
            {count ? t('filtersCount', { count }) : t('filters')}
          </button>
          <button type="submit" className="btn btn-sm" disabled={loading} data-testid="an-live-apply">
            {t('apply')}
          </button>
          {!frozen && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPaused((p) => !p)} aria-pressed={paused}>
              {paused ? t('resume') : t('pause')}
            </button>
          )}
          <span className="an-live-status" role="status" data-testid="an-live-status" data-state={frozen ? 'until' : paused ? 'paused' : 'live'}>
            {frozen ? t('untilStatus', { date: mounted ? fmtTime(appliedState.until ?? 0, locale) : '' }) : paused ? t('paused') : t('live')}
          </span>
        </div>
        {showFilters && (
          <div id={panelId} className="an-panel an-live-panel" data-testid="an-live-filters">
            <FilterList filters={propFilters} onChange={setPropFilters} meta={meta} />
            <div className="an-live-dates">
              <label className="an-inline-field">
                <span className="label">{t('since')}</span>
                <input
                  type="datetime-local"
                  className="input"
                  value={since}
                  onChange={(e) => setSince(e.target.value)}
                  max={until || undefined}
                  data-testid="an-live-since"
                />
              </label>
              <label className="an-inline-field">
                <span className="label">{t('until')}</span>
                <input
                  type="datetime-local"
                  className="input"
                  value={until}
                  onChange={(e) => setUntil(e.target.value)}
                  min={since || undefined}
                  data-testid="an-live-until"
                />
              </label>
            </div>
            <p className="an-muted an-small">{t('datesHint')}</p>
            <div className="an-live-panel-actions">
              <button type="submit" className="btn btn-sm" disabled={loading}>
                {t('apply')}
              </button>
              {(count > 0 || propFilters.length > 0 || since || until) && (
                <button type="button" className="btn btn-sm btn-ghost" onClick={clear} data-testid="an-live-clear">
                  {t('clear')}
                </button>
              )}
            </div>
          </div>
        )}
      </form>
      {invalid && (
        <p className="ui-error" role="alert">
          {t('invalidRange')}
        </p>
      )}
      {error && (
        <p className="ui-error" role="alert">
          {t('error')}
        </p>
      )}
      {events.length === 0 ? (
        <div className="an-callout" data-testid="an-live-empty">
          <p>{count || appliedState.event ? t('emptyFiltered') : t('empty')}</p>
        </div>
      ) : (
        <div className="table-wrap table-stack" aria-busy={loading}>
          <table className="table table-compact an-table an-live-table" data-testid="an-live-table">
            <thead>
              <tr>
                <th scope="col">{t('event')}</th>
                <th scope="col">{t('person')}</th>
                <th scope="col" className="an-hide-sm">
                  {t('url')}
                </th>
                <th scope="col">{t('time')}</th>
              </tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <Fragment key={e.id}>
                  <tr className="an-live-row" onClick={() => setOpen(open === e.id ? null : e.id)}>
                    <td>
                      <button
                        type="button"
                        className="an-row-button"
                        aria-expanded={open === e.id}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          setOpen(open === e.id ? null : e.id);
                        }}
                      >
                        {e.event}
                      </button>
                    </td>
                    <td className="an-mono an-ellipsis" data-label={t('person')}>{e.distinctId}</td>
                    <td className="an-hide-sm an-ellipsis" data-label={t('url')}>{e.pathname ?? e.url ?? ''}</td>
                    <td className="an-muted" data-label={t('time')}>
                      {mounted ? fmtTime(e.ts, locale) : ''}
                      <RecordingLink recordings={recordings} sessionId={e.properties.$session_id} />
                    </td>
                  </tr>
                  {open === e.id && (
                    <tr className="an-live-detail" data-testid="an-live-detail">
                      <td colSpan={4}>
                        <div className="an-live-detail-bar">
                          <div className="btn-group" role="group" aria-label={t('detailView')}>
                            <button type="button" className="btn btn-sm" aria-pressed={view === 'props'} onClick={() => setView('props')}>
                              {t('viewProps')}
                            </button>
                            <button type="button" className="btn btn-sm" aria-pressed={view === 'json'} onClick={() => setView('json')} data-testid="an-live-view-json">
                              {t('viewJson')}
                            </button>
                          </div>
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            data-testid="an-live-copy-json"
                            onClick={() => {
                              void navigator.clipboard?.writeText(eventJson(e)).then(
                                () => setCopied(e.id),
                                () => setCopied(null),
                              );
                            }}
                          >
                            {copied === e.id ? t('copied') : t('copyJson')}
                          </button>
                        </div>
                        {view === 'json' ? (
                          <pre className="an-code an-live-json" data-testid="an-live-json" tabIndex={0}>
                            {eventJson(e)}
                          </pre>
                        ) : (
                          <dl className="an-props">
                            {[
                              ['$browser', e.browser],
                              ['$os', e.os],
                              ['$device_type', e.device],
                              ['$geoip_country_code', e.country],
                              ...Object.entries(e.properties).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)] as const),
                            ]
                              .filter(([, v]) => v !== null && v !== undefined && v !== '')
                              .map(([k, v]) => (
                                <Fragment key={k}>
                                  <dt>{k}</dt>
                                  <dd>{String(v)}</dd>
                                </Fragment>
                              ))}
                          </dl>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {older && events.length > 0 && (
        <button type="button" className="btn btn-sm" onClick={() => void loadOlder()}>
          {t('older')}
        </button>
      )}
    </div>
  );
}
