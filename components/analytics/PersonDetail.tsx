'use client';

import { useMounted } from '@/components/ui/useMounted';
import { Fragment, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import PageHeader from '@/components/ui/PageHeader';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { personLabel, type LiveEvent, type PersonRow } from '@/lib/analytics/types';
import type { PersonCohort } from '@/lib/analytics/persons';
import { api, fmtTime } from './client';

/** Una persona: propiedades, distinct_ids, cohortes, línea de tiempo de eventos y borrar (admins). */
export default function PersonDetail({
  person,
  events: initial,
  cohorts,
  canDelete,
  recordings,
}: {
  person: PersonRow;
  events: LiveEvent[];
  cohorts?: { cohorts: PersonCohort[]; truncated: boolean };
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

  const more = async () => {
    const last = events[events.length - 1];
    if (!last) return;
    const r = await api<{ events: LiveEvent[] }>(`/api/analytics/persons/${person.id}?before=${last.ts}`);
    setEvents((e) => [...e, ...r.events]);
    setHasMore(r.events.length >= 100);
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
          <p className="an-muted an-small">
            {t('firstSeen', { date: (mounted ? fmtTime(person.createdAt, locale) : '') })} · {t('lastSeenAt', { date: (mounted ? fmtTime(person.lastSeen, locale) : '') })}
          </p>
        </section>
        <section className="an-panel" aria-labelledby="an-timeline-h">
          <h2 id="an-timeline-h" className="an-h3">
            {t('timeline')}
          </h2>
          {events.length === 0 ? (
            <p className="an-muted an-small">{t('noEvents')}</p>
          ) : (
            <ol className="an-timeline" role="list">
              {events.map((e) => (
                <li key={e.id}>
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
            <button type="button" className="btn btn-sm" onClick={() => void more()}>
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
