import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { isWorkspaceAdmin, requireUser } from '@/lib/session';
import { auditCategory, auditDateParam, CRM_AUDIT_CATEGORIES, listCrmAudit, listCrmAuditActors, nextCursor, type CrmAuditCategory } from '@/lib/crm-audit';
import { auditCategoryLabel, auditDetails, auditRecordHref, describeAudit } from '@/lib/crm-audit-describe';
import { getUserTimeZone } from '@/lib/user-tz';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 50;

interface AuditPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const str = (v: string | string[] | undefined): string => (typeof v === 'string' ? v.trim().slice(0, 200) : '');
const day = (v: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');

/**
 * CRM › Registro de auditoría (como Settings › Audit logs de HubSpot): exports,
 * imports, borrados masivos y cambios de ajustes, con quién y cuándo. Solo
 * admins. Filtros por categoría (pestañas), persona y fechas; CSV de lo filtrado.
 */
export default async function CrmAuditPage(props: AuditPageProps) {
  const { locale } = await props.params;
  const sp = await props.searchParams;
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'crm.audit' });
  const tr = (key: string, values?: Record<string, string | number>) => t(key as never, values as never);

  if (!isWorkspaceAdmin(user)) {
    return (
      <div className="ui-page crm-list-page crm-audit-page">
        <PageHeader title={t('title')} />
        <EmptyState title={t('forbidden')} />
      </div>
    );
  }

  const categoryParam = str(sp.category);
  const category = (CRM_AUDIT_CATEGORIES as readonly string[]).includes(categoryParam) ? (categoryParam as CrmAuditCategory) : null;
  const actor = str(sp.actor);
  const from = day(str(sp.from));
  const to = day(str(sp.to));
  const before = str(sp.before);
  const [rows, actors, timeZone] = await Promise.all([
    listCrmAudit(user.id, { action: category, actorId: actor || null, from: auditDateParam(from), to: auditDateParam(to, true), before: before || null, limit: PAGE_SIZE }),
    listCrmAuditActors(user.id),
    getUserTimeZone(),
  ]);
  const next = nextCursor(rows, PAGE_SIZE);
  const filtered = Boolean(category || actor || from || to);

  /** La query de los filtros (sin el cursor), para pestañas, CSV y paginar. */
  const query = (over: Record<string, string | null> = {}): Record<string, string> => {
    const q: Record<string, string> = {};
    const base: Record<string, string | null> = { category, actor: actor || null, from: from || null, to: to || null, ...over };
    for (const [k, v] of Object.entries(base)) if (v) q[k] = v;
    return q;
  };
  const csvHref = (() => {
    const q = query();
    const params = new URLSearchParams({ format: 'csv' });
    if (q.category) params.set('action', q.category);
    if (q.actor) params.set('actor', q.actor);
    if (q.from) params.set('from', q.from);
    if (q.to) params.set('to', q.to);
    return `/api/crm/audit?${params.toString()}`;
  })();
  const when = (iso: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(iso));

  return (
    <div className="ui-page crm-list-page crm-audit-page">
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          <a className="btn btn-small" href={csvHref} download data-testid="crm-audit-csv">
            {t('exportCsv')}
          </a>
        }
      />

      <div className="task-controls">
        <nav className="ui-tabs" aria-label={t('filters.category')}>
          <Link href={{ pathname: '/app/crm/audit', query: query({ category: null }) }} className="ui-tab" aria-current={!category ? 'page' : undefined} data-testid="crm-audit-tab-all">
            {t('filters.allCategories')}
          </Link>
          {CRM_AUDIT_CATEGORIES.map((c) => (
            <Link
              key={c}
              href={{ pathname: '/app/crm/audit', query: query({ category: c }) }}
              className="ui-tab"
              aria-current={category === c ? 'page' : undefined}
              data-testid={`crm-audit-tab-${c}`}
            >
              {t(`category.${c}`)}
            </Link>
          ))}
        </nav>
        <form className="task-filters crm-audit-filters" action="" method="get" aria-label={t('filters.label')} data-testid="crm-audit-filters">
          {category && <input type="hidden" name="category" value={category} />}
          <label className="ui-field crm-audit-field">
            <span className="label">{t('filters.person')}</span>
            <select className="select" name="actor" defaultValue={actor} data-testid="crm-audit-actor">
              <option value="">{t('filters.allPeople')}</option>
              {actors.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <label className="ui-field crm-audit-field">
            <span className="label">{t('filters.from')}</span>
            <input className="input" type="date" name="from" defaultValue={from} data-testid="crm-audit-from" />
          </label>
          <label className="ui-field crm-audit-field">
            <span className="label">{t('filters.to')}</span>
            <input className="input" type="date" name="to" defaultValue={to} data-testid="crm-audit-to" />
          </label>
          <span className="crm-audit-filter-actions">
            <button type="submit" className="btn btn-small" data-testid="crm-audit-apply">
              {t('filters.apply')}
            </button>
            {filtered && (
              <Link href="/app/crm/audit" className="btn btn-small btn-ghost" data-testid="crm-audit-clear">
                {t('filters.clear')}
              </Link>
            )}
          </span>
        </form>
      </div>

      {rows.length === 0 ? (
        <div data-testid="crm-audit-empty" data-filtered={filtered || before ? 'true' : 'false'}>
          {filtered || before ? <EmptyState title={t('emptyFiltered')} /> : <EmptyState title={t('empty')} body={t('emptyBody')} />}
        </div>
      ) : (
        <div className="table-wrap table-stack">
          <table className="table crm-table crm-audit-table" data-testid="crm-audit">
            <thead>
              <tr>
                <th>{t('col.action')}</th>
                <th>{t('col.who')}</th>
                <th className="cell-date">{t('col.when')}</th>
                <th className="num">{t('col.records')}</th>
                <th>{t('col.details')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const details = auditDetails(tr, r);
                const recordHref = auditRecordHref(r);
                return (
                  <tr key={r.id} data-testid="crm-audit-row" data-action={r.action} data-category={auditCategory(r.action) ?? ''}>
                    <td className="crm-audit-what">
                      <span className="crm-audit-action">{describeAudit(tr, r)}</span>
                      <span className="muted cell-sub">{auditCategoryLabel(tr, r)}</span>
                    </td>
                    <td className="crm-audit-who" data-label={t('col.who')}>
                      <span className="cell-name">{r.actor_label || (r.action === 'records.workflow_edited' ? t('workflowActor') : '—')}</span>
                    </td>
                    <td className="muted cell-date" data-label={t('col.when')}>
                      {when(r.created_at)}
                    </td>
                    <td className="num" data-label={t('col.records')}>
                      {r.count === null ? null : r.count.toLocaleString(locale)}
                    </td>
                    <td className="muted crm-audit-details" data-label={t('col.details')}>
                      {details.length || recordHref ? (
                        // Un solo hijo: en el teléfono la celda apila sus hijos y el link quedaba en otra línea.
                        <span>
                          {details.join(' · ')}
                          {recordHref && (
                            <>
                              {details.length ? ' · ' : null}
                              <Link href={recordHref} className="crm-audit-record" data-testid="crm-audit-record">
                                {t('openRecord')}
                              </Link>
                            </>
                          )}
                        </span>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {(next || before) && (
        <nav className="crm-audit-pager" aria-label={t('title')}>
          {before && (
            <Link href={{ pathname: '/app/crm/audit', query: query() }} className="btn btn-small btn-ghost" data-testid="crm-audit-newest">
              {t('newest')}
            </Link>
          )}
          {next && (
            <Link href={{ pathname: '/app/crm/audit', query: { ...query(), before: next } }} className="btn btn-small" data-testid="crm-audit-older">
              {t('loadOlder')}
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
