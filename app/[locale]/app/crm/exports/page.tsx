import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/lib/session';
import { listExportJobs, EXPORT_FILE_DAYS, type ExportJobDto } from '@/lib/crm-export-jobs';
import { EXPORT_VIEW_CAP } from '@/lib/crm-list-matching';
import { getUserTimeZone } from '@/lib/user-tz';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import ExportJobsRefresh from '@/components/crm/ExportJobsRefresh';

export const dynamic = 'force-dynamic';

interface ExportsPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const ERRORS = ['forbidden', 'invalid_view', 'not_found', 'storage_unavailable', 'failed'] as const;

/**
 * CRM › Exports: los exports por mail que pidió la persona (vistas de más de
 * EXPORT_VIEW_CAP filas, lib/crm-export-jobs.ts), con su estado y la descarga
 * mientras no vencen. `?job=<id>` (el link del mail) marca ese pedido.
 */
export default async function CrmExportsPage(props: ExportsPageProps) {
  const { locale } = await props.params;
  const searchParams = await props.searchParams;
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'crm.exportJobs' });
  const [jobs, timeZone] = await Promise.all([listExportJobs(user), getUserTimeZone()]);
  const marked = typeof searchParams.job === 'string' ? searchParams.job : null;
  const cap = EXPORT_VIEW_CAP.toLocaleString(locale);
  const pending = jobs.some((j) => j.status === 'queued' || j.status === 'running');

  const when = (db: string, withTime: boolean) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', ...(withTime ? { timeStyle: 'short' } : {}), timeZone }).format(new Date(`${db.replace(' ', 'T')}Z`));
  const entityLabel = (j: ExportJobDto) =>
    j.entity === 'contacts' || j.entity === 'companies' || j.entity === 'deals' || j.entity === 'tickets' || j.entity === 'meetings' || j.entity === 'calls' || j.entity === 'leads'
      ? t(`entity.${j.entity}`)
      : t('entity.object');
  const errorText = (j: ExportJobDto) => t(`error.${(ERRORS as readonly string[]).includes(j.error ?? '') ? (j.error as (typeof ERRORS)[number]) : 'failed'}`);

  return (
    <div className="ui-page crm-list-page crm-exports-page">
      <PageHeader title={t('title')} description={t('description', { cap, days: EXPORT_FILE_DAYS })} />
      <ExportJobsRefresh active={pending} />
      {jobs.length === 0 ? (
        <EmptyState title={t('empty')} body={t('emptyBody', { cap })} />
      ) : (
        <div className="table-wrap">
          <table className="table crm-table crm-exports-table" data-testid="crm-exports">
            <thead>
              <tr>
                <th>{t('col.file')}</th>
                <th className="num">{t('col.records')}</th>
                <th>{t('col.status')}</th>
                <th className="cell-date">{t('col.requested')}</th>
                <th className="cell-actions-head">
                  <span className="sr-only">{t('col.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.id} data-testid="crm-export-row" data-job={j.id} data-status={j.status} aria-current={marked === j.id ? 'true' : undefined} className={marked === j.id ? 'is-marked' : undefined}>
                  <td>
                    <span className="cell-name" title={j.filename ?? undefined}>
                      {j.filename ?? entityLabel(j)}
                    </span>
                    {j.filename && <span className="muted cell-sub">{entityLabel(j)}</span>}
                  </td>
                  <td className="num muted">
                    {j.rows === null ? '—' : j.total !== null && j.total > j.rows ? t('capped', { rows: j.rows.toLocaleString(locale), total: j.total.toLocaleString(locale) }) : t('rows', { rows: j.rows })}
                  </td>
                  <td>
                    <span className={`crm-export-status is-${j.status}`} role={j.status === 'failed' ? 'note' : undefined}>
                      {t(`status.${j.status}`)}
                    </span>
                    {j.status === 'failed' && <span className="muted cell-sub">{errorText(j)}</span>}
                    {j.status === 'done' && j.expiresAt && <span className="muted cell-sub">{t('expiresOn', { date: when(j.expiresAt, false) })}</span>}
                  </td>
                  <td className="muted cell-date">{when(j.createdAt, true)}</td>
                  <td className="cell-actions">
                    {j.status === 'done' && (
                      <a className="btn btn-sm" href={`/api/crm/export/jobs/file?id=${encodeURIComponent(j.id)}`} download data-testid="crm-export-download">
                        {t('download')}
                      </a>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
