'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import type { JobListItem } from '@/lib/hiring/core';
import type { ApplicationListItem } from '@/lib/hiring/candidates';
import type { PendingEvaluation } from '@/lib/hiring/evaluation';
import type { UpcomingInterview } from '@/lib/hiring/interviews';
import { useDate } from './ui';

export default function HiringOverview({
  jobs,
  pending,
  recent,
  approvals = [],
  upcoming = [],
  careersUrl,
  published,
  canCreate,
}: {
  jobs: JobListItem[];
  pending: PendingEvaluation[];
  recent: ApplicationListItem[];
  approvals?: Array<{ subject: 'job' | 'offer'; id: string; title: string; href: string }>;
  upcoming?: UpcomingInterview[];
  careersUrl: string;
  published: boolean;
  canCreate: boolean;
}) {
  const t = useTranslations('hiring');
  const date = useDate();
  return (
    <div className="app-page ui-page hr-page">
      <PageHeader
        title={t('nav.home')}
        description={t('overview.desc')}
        actions={
          <>
            {published && (
              <a className="btn btn-secondary" href={careersUrl} target="_blank" rel="noreferrer">
                {t('overview.careers')}
              </a>
            )}
            {canCreate && (
              <Link className="btn btn-primary" href="/app/hiring/jobs/new" data-tour="hiring-new-job">
                {t('jobs.new')}
              </Link>
            )}
          </>
        }
      />
      {/* Anclajes del tour de Hiring (lib/tours/hiring.ts): Nuevo puesto, puestos abiertos, evaluaciones y candidatos recientes. */}
      {approvals.length > 0 && (
        <section className="panel hr-approvals" aria-labelledby="hr-approvals" data-testid="hiring-approvals">
          <h2 id="hr-approvals" className="hr-panel-title">
            {t('approvals.waiting')}
          </h2>
          <ul className="hr-list">
            {approvals.map((a) => (
              <li key={`${a.subject}-${a.id}`}>
                <Link href={a.href} className="hr-list-row">
                  <span className="hr-list-main">{a.title}</span>
                  <span className="hr-rowmeta">{t(`approvals.subject.${a.subject}`)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="hr-overview">
        <section className="panel hr-span-2" aria-labelledby="hr-upcoming" data-testid="hiring-upcoming">
          <h2 id="hr-upcoming" className="hr-panel-title">
            {t('overview.upcoming')}
          </h2>
          {upcoming.length === 0 ? (
            <p className="ui-help" data-testid="hiring-upcoming-empty">
              {t('overview.noUpcoming')}
            </p>
          ) : (
            <ul className="hr-list">
              {upcoming.map((i) => (
                <li key={i.id} className="hr-upcoming-row" data-testid="hiring-upcoming-item" data-interview={i.id}>
                  <time className="hr-upcoming-when" dateTime={i.startsAt}>
                    {date(i.startsAt)}
                  </time>
                  <span className="hr-upcoming-main">
                    <Link href={`/app/hiring/candidates/${i.candidateId}?app=${i.applicationId}`} className="hr-list-main hr-upcoming-name">
                      {i.candidateName}
                    </Link>
                    <span className="hr-upcoming-meta">{[i.jobTitle, i.stageName, i.hostName ? t('overview.withHost', { name: i.hostName }) : null].filter(Boolean).join(' · ')}</span>
                  </span>
                  {i.meetingUrl && (
                    <a className="btn btn-secondary btn-sm" href={i.meetingUrl} target="_blank" rel="noreferrer" data-testid="hiring-upcoming-join">
                      {t('overview.join')}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="panel" aria-labelledby="hr-open-jobs" data-tour="hiring-jobs">
          <h2 id="hr-open-jobs" className="hr-panel-title">
            {t('overview.openJobs')}
          </h2>
          {jobs.length === 0 ? (
            <EmptyState compact quiet body={t('overview.noOpenJobs')} action={canCreate ? { label: t('jobs.new'), href: '/app/hiring/jobs/new' } : undefined} />
          ) : (
            <ul className="hr-list">
              {jobs.map((j) => (
                <li key={j.id}>
                  <Link href={`/app/hiring/jobs/${j.id}`} className="hr-list-row">
                    <span className="hr-list-main">{j.title}</span>
                    <span className="hr-list-meta">
                      {[j.department, j.location].filter(Boolean).join(' · ')}
                      {j.activeCount != null && ` · ${t('jobs.activeCount', { count: j.activeCount })}`}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="panel" aria-labelledby="hr-pending" data-tour="hiring-pending">
          <h2 id="hr-pending" className="hr-panel-title">
            {t('overview.pending')}
          </h2>
          {pending.length === 0 ? (
            <p className="ui-help">{t('overview.noPending')}</p>
          ) : (
            <ul className="hr-list">
              {pending.map((p) => (
                <li key={p.applicationId}>
                  <Link href={`/app/hiring/candidates/${p.candidateId}?app=${p.applicationId}`} className="hr-list-row">
                    <span className="hr-list-main">{p.candidateName}</span>
                    <span className="hr-list-meta">
                      {p.jobTitle} · {p.stageName}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="panel hr-span-2" aria-labelledby="hr-recent" data-tour="hiring-recent">
          <h2 id="hr-recent" className="hr-panel-title">
            {t('overview.recent')}
          </h2>
          {recent.length === 0 ? (
            <p className="ui-help">{t('overview.noRecent')}</p>
          ) : (
            <ul className="hr-list">
              {recent.map((a) => (
                <li key={a.id}>
                  <Link href={`/app/hiring/candidates/${a.candidateId}?app=${a.id}`} className="hr-list-row">
                    <span className="hr-list-main">{a.name}</span>
                    <span className="hr-list-meta">
                      {a.jobTitle} · {a.stageName} · {date(a.stageChangedAt, false)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <p className="ui-help hr-ai-note">{t('overview.aiNote')}</p>
    </div>
  );
}
