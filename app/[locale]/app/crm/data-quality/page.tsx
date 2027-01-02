import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { isWorkspaceAdmin, realUserId, requireUser } from '@/lib/session';
import { DQ_KINDS, DQ_LIST_MAX, formattingIssues, hasAutoFix, isLowUsage, isUnused, propertyUsage, type DqIssue, type DqKind } from '@/lib/crm-data-quality';
import { findDuplicateContacts } from '@/lib/crm-contact-email';
import { findDuplicateCompanies } from '@/lib/crm-company-merge';
import { listImportHistory } from '@/lib/crm-import-history';
import { sessionImportViewer } from '@/lib/crm-import-history-viewer';
import { getUserTimeZone } from '@/lib/user-tz';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import DataQualityFix from '@/components/crm/DataQualityFix';
import DataQualityAlertToggle from '@/components/crm/DataQualityAlertToggle';
import { getCrmNotifyPrefs } from '@/lib/crm-notify-prefs';

export const dynamic = 'force-dynamic';

const TABS = ['formatting', 'properties', 'imports'] as const;
type Tab = (typeof TABS)[number];

interface DataQualityPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * CRM › Calidad de datos (como Data Management › Data quality de HubSpot):
 * problemas de contactos, empresas y deals (también en sus propiedades propias)
 * con su corrección, duplicados, propiedades sin uso y salud de los imports. Solo admins (mira todo el workspace).
 */
export default async function CrmDataQualityPage(props: DataQualityPageProps) {
  const { locale } = await props.params;
  const sp = await props.searchParams;
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'crm.dataQuality' });

  if (!isWorkspaceAdmin(user)) {
    return (
      <div className="ui-page crm-list-page crm-dq-page">
        <PageHeader title={t('title')} />
        <EmptyState title={t('forbidden')} />
      </div>
    );
  }

  const tabParam = typeof sp.tab === 'string' ? sp.tab : '';
  const tab: Tab = (TABS as readonly string[]).includes(tabParam) ? (tabParam as Tab) : 'formatting';
  const [issues, properties, dupContacts, dupCompanies, imports, timeZone, notify] = await Promise.all([
    formattingIssues(user.id),
    propertyUsage(user.id),
    findDuplicateContacts(user.id),
    findDuplicateCompanies(user.id),
    sessionImportViewer(user).then((v) => listImportHistory(v, 20)),
    getUserTimeZone(),
    getCrmNotifyPrefs(realUserId(user)),
  ]);
  const badImports = imports.filter((i) => !i.undoneAt && (i.failedRows > 0 || i.errors > 0));
  const unused = properties.filter(isUnused);
  const low = properties.filter(isLowUsage);
  const fmt = (n: number) => n.toLocaleString(locale);

  const counts = new Map<DqKind, number>();
  for (const i of issues) counts.set(i.kind, (counts.get(i.kind) ?? 0) + 1);
  const kinds = DQ_KINDS.filter((k) => counts.get(k));
  const kindParam = typeof sp.kind === 'string' ? sp.kind : '';
  const kind: DqKind | null = kinds.includes(kindParam as DqKind) ? (kindParam as DqKind) : (kinds[0] ?? null);
  const shown: DqIssue[] = kind ? issues.filter((i) => i.kind === kind).slice(0, DQ_LIST_MAX) : [];
  const kindTotal = kind ? (counts.get(kind) ?? 0) : 0;
  const recordHref = (i: DqIssue) => `/app/crm/${i.entity === 'contact' ? 'contacts' : i.entity === 'company' ? 'companies' : 'deals'}/${i.id}`;
  // La propia con su nombre de hoy; el nombre de un deal no es el de una empresa.
  const propertyLabel = (i: DqIssue) => i.label ?? (i.entity === 'deal' && i.field === 'name' ? t('field.dealName') : t(`field.${i.field}`));
  const when = (db: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(`${db.replace(' ', 'T')}Z`));
  const pct = (filled: number, total: number) => (total ? Math.round((filled / total) * 100) : 0);

  const tabLink = (value: Tab, label: string, count: number) => (
    <Link
      key={value}
      href={{ pathname: '/app/crm/data-quality', query: value === 'formatting' ? {} : { tab: value } }}
      className="ui-tab"
      aria-current={tab === value ? 'page' : undefined}
      data-testid={`crm-dq-tab-${value}`}
    >
      {label}
      <span className="crm-dq-tab-count">{fmt(count)}</span>
    </Link>
  );

  return (
    <div className="ui-page crm-list-page crm-dq-page">
      <PageHeader title={t('title')} description={t('description')} />

      <DataQualityAlertToggle initial={notify.dataQuality.inbox || notify.dataQuality.email} />

      <div className="stat-cards crm-dq-cards" data-testid="crm-dq-summary">
        <Link href="/app/crm/data-quality" className="panel stat-card crm-dq-card" data-testid="crm-dq-card-formatting">
          <span className="stat-num">{fmt(issues.length)}</span>
          <span className="stat-label">{t('cards.formatting')}</span>
        </Link>
        <Link href="/app/crm/contacts/duplicates" className="panel stat-card crm-dq-card" data-testid="crm-dq-card-dup-contacts">
          <span className="stat-num">{fmt(dupContacts.length)}</span>
          <span className="stat-label">{t('cards.dupContacts')}</span>
        </Link>
        <Link href="/app/crm/companies/duplicates" className="panel stat-card crm-dq-card" data-testid="crm-dq-card-dup-companies">
          <span className="stat-num">{fmt(dupCompanies.length)}</span>
          <span className="stat-label">{t('cards.dupCompanies')}</span>
        </Link>
        <Link href={{ pathname: '/app/crm/data-quality', query: { tab: 'properties' } }} className="panel stat-card crm-dq-card" data-testid="crm-dq-card-properties">
          <span className="stat-num">{fmt(unused.length)}</span>
          <span className="stat-label">{t('cards.unused')}</span>
        </Link>
        <Link href={{ pathname: '/app/crm/data-quality', query: { tab: 'imports' } }} className="panel stat-card crm-dq-card" data-testid="crm-dq-card-imports">
          <span className="stat-num">{fmt(badImports.length)}</span>
          <span className="stat-label">{t('cards.imports')}</span>
        </Link>
      </div>

      <nav className="ui-tabs crm-dq-tabs" aria-label={t('title')}>
        {tabLink('formatting', t('tabs.formatting'), issues.length)}
        {tabLink('properties', t('tabs.properties'), unused.length + low.length)}
        {tabLink('imports', t('tabs.imports'), badImports.length)}
      </nav>

      {tab === 'formatting' &&
        (issues.length === 0 ? (
          <EmptyState title={t('formatting.empty')} body={t('formatting.emptyBody')} />
        ) : (
          <section className="crm-dq-section" aria-labelledby="crm-dq-formatting">
            <h2 id="crm-dq-formatting" className="sr-only">
              {t('tabs.formatting')}
            </h2>
            <div className="table-wrap">
              <table className="table crm-table crm-dq-kinds" data-testid="crm-dq-kinds">
                <thead>
                  <tr>
                    <th>{t('col.issue')}</th>
                    <th className="num">{t('col.count')}</th>
                    <th className="cell-actions-head">
                      <span className="sr-only">{t('col.actions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {kinds.map((k) => (
                    <tr key={k} data-testid="crm-dq-kind" data-kind={k} aria-current={k === kind ? 'true' : undefined} className={k === kind ? 'is-marked' : undefined}>
                      <td>
                        <Link href={{ pathname: '/app/crm/data-quality', query: { kind: k } }} className="cell-name" data-testid="crm-dq-kind-link">
                          {t(`kind.${k}`)}
                        </Link>
                        <span className="muted cell-sub">{t(`kindHelp.${k}`)}</span>
                      </td>
                      <td className="num">{fmt(counts.get(k) ?? 0)}</td>
                      <td className="cell-actions">{hasAutoFix(k) && <DataQualityFix mode="kind" kind={k} label={t('fixAll')} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {kind && (
              <>
                <h3 className="crm-dq-subtitle">
                  {t(`kind.${kind}`)}
                  {kindTotal > shown.length && <span className="muted crm-dq-capped">{t('capped', { shown: fmt(shown.length), total: fmt(kindTotal) })}</span>}
                </h3>
                <div className="table-wrap">
                  <table className="table crm-table crm-dq-issues" data-testid="crm-dq-issues">
                    <thead>
                      <tr>
                        <th>{t('col.record')}</th>
                        <th>{t('col.property')}</th>
                        <th>{t('col.current')}</th>
                        <th>{t('col.suggestion')}</th>
                        <th className="cell-actions-head">
                          <span className="sr-only">{t('col.actions')}</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((i) => (
                        <tr key={`${i.entity}:${i.id}:${i.field}`} data-testid="crm-dq-issue" data-entity={i.entity} data-id={i.id} data-field={i.field}>
                          <td>
                            <Link href={recordHref(i)} className="cell-name" title={i.name}>
                              {i.name || t('unnamed')}
                            </Link>
                            <span className="muted cell-sub">{t(`entity.${i.entity}`)}</span>
                          </td>
                          <td className="muted" data-testid="crm-dq-property-name">
                            {propertyLabel(i)}
                          </td>
                          <td>
                            {i.value === '' ? (
                              <span className="muted" data-testid="crm-dq-current">
                                {t('none')}
                              </span>
                            ) : (
                              <code className="crm-dq-value" data-testid="crm-dq-current">
                                {i.value}
                              </code>
                            )}
                          </td>
                          <td>
                            {i.suggestion === null ? (
                              <span className="muted">{t('manual')}</span>
                            ) : (
                              <code className="crm-dq-value is-suggestion" data-testid="crm-dq-suggestion">
                                {i.suggestion}
                              </code>
                            )}
                          </td>
                          <td className="cell-actions">
                            {i.suggestion === null ? (
                              <Link href={recordHref(i)} className="btn btn-sm" data-testid="crm-dq-edit">
                                {t('edit')}
                              </Link>
                            ) : (
                              <DataQualityFix mode="one" target={{ entity: i.entity, id: i.id, field: i.field }} label={t('fix')} />
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        ))}

      {tab === 'properties' &&
        (properties.length === 0 ? (
          <EmptyState title={t('properties.empty')} body={t('properties.emptyBody')} action={{ label: t('properties.create'), href: '/app/crm/settings?tab=data' }} />
        ) : (
          <section className="crm-dq-section">
            <p className="ui-help">{t('properties.help')}</p>
            <div className="table-wrap">
              <table className="table crm-table crm-dq-props" data-testid="crm-dq-properties">
                <thead>
                  <tr>
                    <th>{t('col.property')}</th>
                    <th>{t('col.object')}</th>
                    <th className="num">{t('col.filled')}</th>
                    <th>{t('col.status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {properties.map((p) => (
                    <tr key={`${p.entity}:${p.name}`} data-testid="crm-dq-property" data-name={p.name} data-state={isUnused(p) ? 'unused' : isLowUsage(p) ? 'low' : 'ok'}>
                      <td>
                        <Link href="/app/crm/settings?tab=data" className="cell-name" title={p.label}>
                          {p.label}
                        </Link>
                        <span className="muted cell-sub">{p.name}</span>
                      </td>
                      <td className="muted">{t(`objects.${p.entity}`)}</td>
                      <td className="num">{t('filled', { filled: fmt(p.filled), total: fmt(p.total), pct: pct(p.filled, p.total) })}</td>
                      <td>{isUnused(p) ? <span className="crm-dq-flag is-bad">{t('unused')}</span> : isLowUsage(p) ? <span className="crm-dq-flag is-warn">{t('low')}</span> : <span className="muted">{t('ok')}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}

      {tab === 'imports' &&
        (badImports.length === 0 ? (
          <EmptyState title={t('imports.empty')} body={t('imports.emptyBody')} action={{ label: t('imports.history'), href: '/app/crm/settings?tab=import' }} />
        ) : (
          <section className="crm-dq-section">
            <p className="ui-help">
              {t.rich('imports.help', { link: (chunks) => <Link href="/app/crm/settings?tab=import">{chunks}</Link> })}
            </p>
            <div className="table-wrap">
              <table className="table crm-table crm-dq-imports" data-testid="crm-dq-imports">
                <thead>
                  <tr>
                    <th>{t('col.file')}</th>
                    <th className="num">{t('col.imported')}</th>
                    <th className="num">{t('col.failed')}</th>
                    <th className="cell-date">{t('col.when')}</th>
                    <th className="cell-actions-head">
                      <span className="sr-only">{t('col.actions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {badImports.map((i) => (
                    <tr key={i.id} data-testid="crm-dq-import" data-id={i.id}>
                      <td>
                        <span className="cell-name" title={i.fileName}>
                          {i.fileName || t('imports.noName')}
                        </span>
                        <span className="muted cell-sub">{i.actorName}</span>
                      </td>
                      <td className="num">{fmt(i.created + i.updated)}</td>
                      <td className="num">{t('imports.failed', { rows: fmt(i.failedRows), errors: fmt(i.errors) })}</td>
                      <td className="muted cell-date">{when(i.createdAt)}</td>
                      <td className="cell-actions">
                        {i.failedRows > 0 && (
                          <a className="btn btn-sm" href={`/api/crm/import/history/errors?id=${encodeURIComponent(i.id)}&locale=${locale}`} download data-testid="crm-dq-import-errors">
                            {t('imports.errorFile')}
                          </a>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}
    </div>
  );
}
