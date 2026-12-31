'use client';

import { useMounted } from '@/components/ui/useMounted';
import { Fragment, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import PageHeader from '@/components/ui/PageHeader';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { personLabel, type LiveEvent, type PersonRow, type PropertyFilter } from '@/lib/analytics/types';
import type { PersonCohort } from '@/lib/analytics/persons';
import type { PersonFlag } from '@/lib/analytics/person-flags';
import { api, fmtTime } from './client';
import { cleanFilters, FilterList, useProjectMeta } from './Filters';

/** Una persona: propiedades, distinct_ids, cohortes, feature flags, línea de tiempo de eventos y borrar (admins). */
export default function PersonDetail({
  person,
  projectId,
  events: initial,
  eventNames = [],
  cohorts,
  flags,
  canDelete,
  recordings,
}: {
  person: PersonRow;
  /** Proyecto de la persona: sus claves de propiedades alimentan los filtros. */
  projectId: string;
  events: LiveEvent[];
  /** Los eventos que mandó, con cuántas veces, para el filtro de la línea de tiempo. */
  eventNames?: Array<{ event: string; count: number }>;
  cohorts?: { cohorts: PersonCohort[]; truncated: boolean };
  flags?: { distinctId: string | null; flags: PersonFlag[] };
  canDelete: boolean;
  recordings?: ReactNode;
}) {
  const t = useTranslations('analytics.persons');
  const tc = useTranslations('analytics.common');
  const locale = useLocale();
  const mounted = useMounted();
  const router = useRouter();
  const [events, setEvents] = useState(initial);
  const [hasMore, setHasMore] = useState(initial.length >= 100);
  const [open, setOpen] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = personLabel(person);
  const props = Object.entries(person.properties).sort(([a], [b]) => a.localeCompare(b));

  // Filtros de la línea de tiempo: se piden al servidor para que "Eventos anteriores" siga el mismo filtro.
  const [eventFilter, setEventFilter] = useState('');
  const [search, setSearch] = useState('');
  const [propFilters, setPropFilters] = useState<PropertyFilter[]>([]);
  const [showProps, setShowProps] = useState(false);
  const propsPanelId = useId();
  const meta = useProjectMeta(projectId);
  const applied = useMemo(() => cleanFilters(propFilters), [propFilters]);
  const appliedKey = JSON.stringify(applied);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const filtered = Boolean(eventFilter || search.trim() || applied.length);
  const firstRun = useRef(true);
  const reqId = useRef(0);

  const eventsUrl = (before?: number) => {
    const sp = new URLSearchParams();
    if (before) sp.set('before', String(before));
    if (eventFilter) sp.set('event', eventFilter);
    if (search.trim()) sp.set('q', search.trim());
    if (applied.length) sp.set('filters', appliedKey);
    const qs = sp.toString();
    return `/api/analytics/persons/${person.id}${qs ? `?${qs}` : ''}`;
  };

  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const id = ++reqId.current;
    const timer = setTimeout(
      async () => {
        setLoading(true);
        try {
          const r = await api<{ events: LiveEvent[] }>(eventsUrl());
          if (id !== reqId.current) return;
          setEvents(r.events);
          setHasMore(r.events.length >= 100);
          setOpen(null);
          setLoadError(false);
        } catch {
          if (id === reqId.current) setLoadError(true);
        } finally {
          if (id === reqId.current) setLoading(false);
        }
      },
      search || applied.length ? 300 : 0,
    );
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventFilter, search, appliedKey]);

  const more = async () => {
    const last = events[events.length - 1];
    if (!last) return;
    try {
      const r = await api<{ events: LiveEvent[] }>(eventsUrl(last.ts));
      setEvents((e) => [...e, ...r.events]);
      setHasMore(r.events.length >= 100);
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  };

  const clearFilters = () => {
    setEventFilter('');
    setSearch('');
    setPropFilters([]);
    setShowProps(false);
  };

  return (
    <div className="app-page ui-page an-page">
      <PageHeader
        back={{ href: '/app/pulse/persons', label: t('title') }}
        title={name}
        description={person.isIdentified ? t('identified') : t('anonymous')}
        actions={
          canDelete ? (
            <button type="button" className="btn btn-ghost" onClick={() => setDeleting(true)}>
              {t('delete')}
            </button>
          ) : undefined
        }
      />
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
      <div className="an-person-grid">
        <section className="an-panel" aria-labelledby="an-props-h">
          <h2 id="an-props-h" className="an-h3">
            {t('properties')}
          </h2>
          {props.length === 0 ? (
            <p className="an-muted an-small">{t('noProperties')}</p>
          ) : (
            <dl className="an-props">
              {props.map(([k, v]) => (
                <Fragment key={k}>
                  <dt>{k}</dt>
                  <dd>{typeof v === 'string' ? v : JSON.stringify(v)}</dd>
                </Fragment>
              ))}
            </dl>
          )}
          <h3 className="an-h4">{t('distinctIds')}</h3>
          <ul className="an-ids" role="list">
            {person.distinctIds.map((d) => (
              <li key={d} className="an-mono">
                {d}
              </li>
            ))}
          </ul>
          {cohorts && (
            <>
              <h3 className="an-h4" id="an-person-cohorts-h">
                {t('cohorts')}
              </h3>
              {cohorts.cohorts.length === 0 ? (
                <p className="an-muted an-small" data-testid="an-person-cohorts-empty">
                  {t('noCohorts')}
                </p>
              ) : (
                <ul className="an-person-cohorts" role="list" aria-labelledby="an-person-cohorts-h" data-testid="an-person-cohorts">
                  {cohorts.cohorts.map((c) => (
                    <li key={c.id}>
                      <Link href={`/app/pulse/cohorts?open=${encodeURIComponent(c.id)}`} className="an-link" data-testid="an-person-cohort" data-cohort-id={c.id}>
                        {c.name}
                      </Link>
                      <span className="an-muted an-small"> · {c.static ? t('cohortStatic') : t('cohortDynamic')}</span>
                    </li>
                  ))}
                </ul>
              )}
              {cohorts.truncated && <p className="an-muted an-small">{t('cohortsTruncated', { count: 100 })}</p>}
            </>
          )}
          {flags && (
            <>
              <h3 className="an-h4" id="an-person-flags-h">
                {t('flags')}
              </h3>
              {flags.flags.length === 0 ? (
                <p className="an-muted an-small" data-testid="an-person-flags-empty">
                  {t('noFlags')}
                </p>
              ) : (
                <>
                  <ul className="an-person-flags" role="list" aria-labelledby="an-person-flags-h" data-testid="an-person-flags">
                    {flags.flags.map((f) => (
                      <li key={f.id} data-testid="an-person-flag" data-flag-key={f.key} data-value={String(f.value)} data-active={f.active}>
                        <Link href={`/app/pulse/flags/${encodeURIComponent(f.id)}`} className="an-link an-mono" title={f.name || undefined}>
                          {f.key}
                        </Link>
                        {!f.active ? (
                          <span className="badge badge-outline an-badge">{t('flagDisabled')}</span>
                        ) : f.value === false ? (
                          <span className="badge badge-outline an-badge">{t('flagOff')}</span>
                        ) : f.value === true ? (
                          <span className="badge badge-ok an-badge">{t('flagOn')}</span>
                        ) : (
                          <span className="badge badge-ok an-badge" title={f.value}>
                            <span className="an-person-flag-variant">{t('flagVariant', { variant: f.value })}</span>
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                  {flags.distinctId && <p className="an-muted an-small an-person-flags-note">{t('flagsFor', { id: flags.distinctId })}</p>}
                </>
              )}
            </>
          )}
          <p className="an-muted an-small">
            {t('firstSeen', { date: (mounted ? fmtTime(person.createdAt, locale) : '') })} · {t('lastSeenAt', { date: (mounted ? fmtTime(person.lastSeen, locale) : '') })}
          </p>
        </section>
        <section className="an-panel" aria-labelledby="an-timeline-h">
          <h2 id="an-timeline-h" className="an-h3">
            {t('timeline')}
          </h2>
          {eventNames.length > 0 && (
            <div className="an-toolbar an-person-timeline-filters" role="search" aria-label={t('timelineFilters')} data-ready={mounted ? '' : undefined} data-testid="an-person-event-filters">
              <select
                className="select"
                aria-label={t('timelineEvent')}
                value={eventFilter}
                onChange={(e) => setEventFilter(e.target.value)}
                data-testid="an-person-event-filter"
              >
                <option value="">{t('timelineAllEvents')}</option>
                {eventNames.map((n) => (
                  <option key={n.event} value={n.event}>
                    {t('timelineEventOption', { event: n.event, count: n.count })}
                  </option>
                ))}
              </select>
              <input
                className="input an-search"
                type="search"
                placeholder={t('timelineSearch')}
                aria-label={t('timelineSearch')}
                value={search}
                maxLength={200}
                onChange={(e) => setSearch(e.target.value)}
                data-testid="an-person-event-search"
              />
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                aria-expanded={showProps}
                aria-controls={propsPanelId}
                onClick={() => setShowProps((v) => !v)}
                data-testid="an-person-event-props-toggle"
              >
                {applied.length ? t('timelinePropsCount', { count: applied.length }) : t('timelineProps')}
              </button>
              {filtered && (
                <button type="button" className="btn btn-sm btn-ghost" onClick={clearFilters} data-testid="an-person-event-clear">
                  {t('timelineClear')}
                </button>
              )}
            </div>
          )}
          {showProps && eventNames.length > 0 && (
            <div id={propsPanelId} className="an-person-timeline-props" data-testid="an-person-event-props">
              <FilterList filters={propFilters} onChange={setPropFilters} meta={meta} types={['event']} />
            </div>
          )}
          {loadError && (
            <p className="ui-error" role="alert">
              {t('timelineError')}
            </p>
          )}
          {events.length === 0 ? (
            loading ? (
              <span className="ui-skeleton ui-skeleton-block" />
            ) : filtered ? (
              <p className="an-muted an-small" data-testid="an-person-events-nomatch">
                {t('timelineNoMatch')}
              </p>
            ) : (
              <p className="an-muted an-small">{t('noEvents')}</p>
            )
          ) : (
            <ol className="an-timeline" role="list" aria-busy={loading} data-testid="an-person-events">
              {events.map((e) => (
                <li key={e.id} data-testid="an-person-event" data-event={e.event}>
                  <button type="button" className="an-row-button" aria-expanded={open === e.id} onClick={() => setOpen(open === e.id ? null : e.id)}>
                    <span className="an-timeline-event">{e.event}</span>
                    <span className="an-muted an-ellipsis">{e.pathname ?? ''}</span>
                    <span className="an-muted an-nowrap an-small">{(mounted ? fmtTime(e.ts, locale) : '')}</span>
                  </button>
                  {open === e.id && (
                    <dl className="an-props">
                      {Object.entries(e.properties).map(([k, v]) => (
                        <Fragment key={k}>
                          <dt>{k}</dt>
                          <dd>{typeof v === 'string' ? v : JSON.stringify(v)}</dd>
                        </Fragment>
                      ))}
                    </dl>
                  )}
                </li>
              ))}
            </ol>
          )}
          {hasMore && (
            <button type="button" className="btn btn-sm" onClick={() => void more()} disabled={loading} data-testid="an-person-events-more">
              {t('olderEvents')}
            </button>
          )}
        </section>
      </div>
      {recordings}
      <ConfirmDialog
        open={deleting}
        title={t('deleteTitle', { name })}
        body={t('deleteBody')}
        confirmLabel={t('delete')}
        cancelLabel={tc('cancel')}
        danger
        busy={busy}
        onCancel={() => setDeleting(false)}
        onConfirm={async () => {
          setBusy(true);
          try {
            await api(`/api/analytics/persons/${person.id}`, { method: 'DELETE' });
            router.replace('/app/pulse/persons');
            router.refresh();
          } catch {
            setError(tc('error'));
            setBusy(false);
            setDeleting(false);
          }
        }}
      />
    </div>
  );
}
