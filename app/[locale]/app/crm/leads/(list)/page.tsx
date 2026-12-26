import { getTranslations } from 'next-intl/server';
import { canExportCrm } from '@/lib/crm-export-access';
import ExportViewButton from '@/components/crm/ExportViewButton';
import { getUserTimeZone } from '@/lib/user-tz';
import { Link } from '@/i18n/navigation';
import { realUserId, requireUser } from '@/lib/session';
import { scopeAnd, sessionScope } from '@/lib/crm-visibility';
import { getDb } from '@/lib/db';
import { ensureLeadStages, listLeads, listLeadsForBoard } from '@/lib/crm-leads';
import { optionHelpersFor } from '@/lib/crm-property-options';
import { ownerOptions } from '@/lib/crm-owners';
import LocalDate from '@/components/ui/LocalDate';
import PageHeader from '@/components/ui/PageHeader';
import PrivateRecord from '@/components/crm/PrivateRecord';
import EmptyState from '@/components/ui/EmptyState';
import CrmPager from '@/components/crm/CrmPager';
import ListToolbar from '@/components/crm/ListToolbar';
import LeadCreate from '@/components/crm/LeadCreate';
import LeadsBoard, { type BoardColumn } from '@/components/crm/LeadsBoard';
import CrmLiveList from '@/components/crm/CrmLiveList';
import { LeadNameLink, LeadsPreviewProvider } from '@/components/crm/LeadsPreview';
import { resolveLeadCardLayout } from '@/lib/crm-layouts';
import { fieldAccessFor, sessionFieldViewer } from '@/lib/crm-field-perms';
import { listsForViewer } from '@/lib/crm-list-access';
import { RecordSelectionProvider, SelectAllHead, SelectableRow } from '@/components/crm/RecordSelection';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 25;
const STATUSES = ['open', 'qualified', 'disqualified'] as const;
const SORTS = ['newest', 'oldest', 'name', 'last_activity'] as const;

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/** Leads: tabla o board por etapa, con búsqueda, etapa, owner y estado. */
export default async function LeadsPage(props: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ locale }, sp] = await Promise.all([props.params, props.searchParams]);
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'crm' });
  // Origen: las opciones activas del workspace (Ajustes › Datos).
  const crmOpts = await optionHelpersFor(user.id, t);
  const scope = await sessionScope(user);
  // La primera vez se siembran las etapas de HubSpot en el idioma de quien entra.
  const stages = await ensureLeadStages(user.id, {
    new: t('leads.defaultStages.new'),
    attempting: t('leads.defaultStages.attempting'),
    connected: t('leads.defaultStages.connected'),
    qualified: t('leads.defaultStages.qualified'),
    disqualified: t('leads.defaultStages.disqualified'),
  });

  const view = one(sp.view) === 'board' ? 'board' : 'table';
  const q = one(sp.q) ?? '';
  const stageId = stages.some((s) => s.id === one(sp.stage)) ? (one(sp.stage) as string) : '';
  const owner = one(sp.owner) ?? '';
  const statusParam = one(sp.status) ?? '';
  const status = (STATUSES as readonly string[]).includes(statusParam) ? (statusParam as (typeof STATUSES)[number]) : undefined;
  const sortParam = one(sp.sort) ?? '';
  const sort = (SORTS as readonly string[]).includes(sortParam) ? (sortParam as (typeof SORTS)[number]) : 'newest';
  const page = Number(one(sp.page) ?? '1') || 1;
  // "Miembro de la lista": las listas estáticas de leads que la persona ve (otra id no filtra).
  const staticLists = (await listsForViewer(sessionFieldViewer(user), scope, 'leads')).filter((l) => l.kind === 'static');
  const listId = staticLists.some((l) => l.id === one(sp.list)) ? (one(sp.list) as string) : '';

  const db = getDb();
  const [owners, contactRows, companyRows] = await Promise.all([
    ownerOptions(user),
    db
      .prepare(`SELECT id, first_name, last_name, email FROM crm_contacts WHERE user_id = ?${scopeAnd('crm_contacts', scope).sql} ORDER BY created_at DESC LIMIT 300`)
      .all(user.id, ...scopeAnd('crm_contacts', scope).args) as Promise<Array<{ id: string; first_name: string; last_name: string; email: string }>>,
    db
      .prepare(`SELECT id, name FROM crm_companies WHERE user_id = ?${scopeAnd('crm_companies', scope).sql} ORDER BY name COLLATE NOCASE LIMIT 300`)
      .all(user.id, ...scopeAnd('crm_companies', scope).args) as Promise<Array<{ id: string; name: string }>>,
  ]);
  const ownerName = new Map(owners.map((o) => [o.value, o.label]));
  const query: Record<string, string> = Object.fromEntries(
    Object.entries({ view: view === 'board' ? 'board' : '', q, stage: stageId, owner, list: listId, status: status ?? '', sort: sort === 'newest' ? '' : sort }).filter(
      ([, v]) => v,
    ),
  );
  const hasFilters = !!(q || stageId || owner || status || listId);
  const contactName = (c: { first_name: string; last_name: string; email: string }) =>
    [c.first_name, c.last_name].filter(Boolean).join(' ') || c.email;

  const create = (variant: 'primary' | 'empty') => (
    <LeadCreate
      variant={variant}
      contacts={contactRows.map((c) => ({ value: c.id, label: contactName(c) }))}
      companies={companyRows.map((c) => ({ value: c.id, label: c.name }))}
      owners={owners}
      stages={stages.filter((s) => s.kind === 'open').map((s) => ({ value: s.id, label: s.name }))}
      sources={crmOpts.choices('source')}
      defaultOwner={realUserId(user)}
    />
  );

  const viewHref = (v: 'table' | 'board') => {
    const params = new URLSearchParams({ ...query, view: v === 'board' ? 'board' : '' });
    if (v === 'table') params.delete('view');
    for (const [k, val] of [...params.entries()]) if (!val) params.delete(k);
    const qs = params.toString();
    return qs ? `/app/crm/leads?${qs}` : '/app/crm/leads';
  };

  let body: React.ReactNode;
  // Leads en pantalla, en orden: la vista previa los recorre con ‹ › y j / k.
  let previewIds: string[] = [];
  if (view === 'board') {
    const board = await listLeadsForBoard(user.id, { q: q || undefined, owner: owner || undefined, listId: listId || undefined, ownerScope: scope });
    // Tarjetas del board (Ajustes › Ventas › Tarjetas del board): solo las propiedades personalizadas que la
    // tarjeta muestra y la persona ve viajan al navegador.
    const viewer = sessionFieldViewer(user);
    const [cardLayout, leadFields] = await Promise.all([resolveLeadCardLayout(viewer), fieldAccessFor(viewer, 'leads')]);
    const cardCustomDefs = leadFields.visible
      .filter((d) => cardLayout.properties.includes(`custom.${d.name}`))
      .map((d) => ({ name: d.name, label: d.label, type: d.type, options: d.options }));
    const cardCustom = (json: string): string => {
      let all: Record<string, unknown> = {};
      try {
        const v: unknown = JSON.parse(json || '{}');
        if (v && typeof v === 'object' && !Array.isArray(v)) all = v as Record<string, unknown>;
      } catch {
        /* sin personalizadas */
      }
      return JSON.stringify(Object.fromEntries(cardCustomDefs.filter((d) => d.name in all).map((d) => [d.name, all[d.name]])));
    };
    const columns: BoardColumn[] = board.map((s) => ({
      id: s.id,
      name: s.name,
      kind: s.kind,
      count: s.count,
      leads: s.leads.map((l) => ({
        id: l.id,
        name: l.name,
        // El nombre del lead suele ser el del contacto: no se repite en la card.
        contact: l.contact_private
          ? t('common.privateRecord')
          : (l.contact_name ?? l.contact_email ?? '') === l.name ? '' : (l.contact_name ?? l.contact_email ?? ''),
        company: l.company_private ? t('common.privateRecord') : l.company_name ?? '',
        owner: ownerName.get(l.owner_id ?? user.id) ?? '',
        source: l.source,
        created_at: l.created_at,
        last_activity_at: l.last_activity_at,
        custom: cardCustom(l.custom),
        converted: !!l.deal_id || !!l.deal_private,
      })),
    }));
    previewIds = columns.flatMap((c) => c.leads.map((l) => l.id));
    const empty = board.every((s) => s.count === 0);
    body = empty && !hasFilters ? (
      <EmptyState title={t('leads.emptyTitle')} body={t('leads.emptyBody')} action={create('empty')} />
    ) : (
      <LeadsBoard columns={columns} cardKeys={cardLayout.properties} cardCustomDefs={cardCustomDefs} locale={locale} timeZone={await getUserTimeZone()} />
    );
  } else {
    const { rows, total } = await listLeads(user.id, {
      q: q || undefined,
      stageId: stageId || undefined,
      owner: owner || undefined,
      status,
      listId: listId || undefined,
      ownerScope: scope,
      sort,
      page,
      pageSize: PAGE_SIZE,
    });
    const pages = Math.max(Math.ceil(total / PAGE_SIZE), 1);
    previewIds = rows.map((l) => l.id);
    body =
      rows.length === 0 ? (
        hasFilters ? (
          <EmptyState title={t('leads.noMatchTitle')} body={t('leads.noMatchBody')} action={{ label: t('leads.clearFilters'), href: '/app/crm/leads' }} />
        ) : (
          <EmptyState title={t('leads.emptyTitle')} body={t('leads.emptyBody')} action={create('empty')} />
        )
      ) : (
        <>
          <CrmLiveList list="leads" ids={rows.map((l) => l.id)} />
          <RecordSelectionProvider entity="leads" rowIds={rows.map((l) => l.id)} lists={staticLists.map((l) => ({ id: l.id, name: l.name }))}>
          <div className="table-wrap table-stack">
            <table className="table crm-table" data-testid="leads-table">
              <caption className="sr-only">{t('leads.title')}</caption>
              <thead>
                <tr>
                  <SelectAllHead />
                  <th scope="col">{t('leads.columns.name')}</th>
                  <th scope="col">{t('leads.columns.stage')}</th>
                  <th scope="col" className="hide-sm">
                    {t('leads.columns.contact')}
                  </th>
                  <th scope="col" className="hide-sm">
                    {t('leads.columns.company')}
                  </th>
                  <th scope="col" className="hide-sm">
                    {t('leads.columns.owner')}
                  </th>
                  <th scope="col" className="num cell-date hide-sm">
                    {t('leads.columns.lastActivity')}
                  </th>
                  <th scope="col" className="num cell-date">
                    {t('leads.columns.created')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((l) => (
                  <SelectableRow key={l.id} id={l.id} label={l.name} testId="lead-row">
                    <td>
                      <LeadNameLink id={l.id} name={l.name} />
                      {l.deal_name && <span className="muted cell-sub">{t('leads.columns.deal')}: {l.deal_name}</span>}
                      {l.deal_private && (
                        <span className="muted cell-sub">
                          {t('leads.columns.deal')}: <PrivateRecord label={t('common.privateRecord')} />
                        </span>
                      )}
                    </td>
                    <td data-label={t('leads.columns.stage')}>
                      <span className={`badge lead-kind-${l.stage_kind ?? 'open'}`} data-testid="lead-stage-badge">{l.stage_name ?? '—'}</span>
                    </td>
                    <td className="muted hide-sm" data-label={t('leads.columns.contact')}>
                      {l.contact_id ? (
                        <Link href={`/app/crm/contacts/${l.contact_id}`} className="lead-ref">{l.contact_name ?? l.contact_email}</Link>
                      ) : l.contact_private ? (
                        <PrivateRecord label={t('common.privateRecord')} />
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="muted hide-sm" data-label={t('leads.columns.company')}>
                      {l.company_id ? (
                        <Link href={`/app/crm/companies/${l.company_id}`} className="lead-ref">{l.company_name}</Link>
                      ) : l.company_private ? (
                        <PrivateRecord label={t('common.privateRecord')} />
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="muted hide-sm" data-label={t('leads.columns.owner')}>{ownerName.get(l.owner_id ?? user.id) ?? l.owner_name ?? '—'}</td>
                    <td className="num muted cell-date hide-sm" data-label={t('leads.columns.lastActivity')}>{l.last_activity_at ? <LocalDate value={l.last_activity_at} locale={locale} kind="date" /> : '—'}</td>
                    <td className="num muted cell-date" data-label={t('leads.columns.created')}><LocalDate value={l.created_at} locale={locale} kind="date" /></td>
                  </SelectableRow>
                ))}
              </tbody>
            </table>
          </div>
          </RecordSelectionProvider>
          <CrmPager pathname="/app/crm/leads" query={query} page={Math.min(page, pages)} pages={pages} total={total} locale={locale} />
        </>
      );
  }

  return (
    <div className="app-page ui-page crm-leads-page">
      <PageHeader title={t('leads.title')} description={t('leads.subtitle')} actions={create('primary')} />
      <div className="leads-bar">
        <nav className="btn-group" aria-label={t('leads.viewLabel')}>
          <Link href={viewHref('table')} className="btn btn-secondary btn-sm" aria-current={view === 'table' ? 'page' : undefined}>
            {t('leads.viewTable')}
          </Link>
          <Link href={viewHref('board')} className="btn btn-secondary btn-sm" aria-current={view === 'board' ? 'page' : undefined}>
            {t('leads.viewBoard')}
          </Link>
        </nav>
        <ListToolbar
          searchLabel={t('leads.search')}
          q={q}
          query={query}
          selects={[
            ...(view === 'table'
              ? [
                  {
                    param: 'status',
                    label: t('leads.status.all'),
                    value: status ?? '',
                    options: [
                      { value: '', label: t('leads.status.all') },
                      ...STATUSES.map((s) => ({ value: s, label: t(`leads.status.${s}`) })),
                    ],
                  },
                  {
                    param: 'stage',
                    label: t('leads.columns.stage'),
                    value: stageId,
                    options: [{ value: '', label: t('leads.allStages') }, ...stages.map((s) => ({ value: s.id, label: s.name }))],
                  },
                ]
              : []),
            {
              param: 'owner',
              label: t('leads.columns.owner'),
              value: owner,
              options: [{ value: '', label: t('leads.allOwners') }, ...owners],
            },
            ...(staticLists.length
              ? [
                  {
                    param: 'list',
                    testId: 'leads-filter-list',
                    label: t('leads.memberOfList'),
                    value: listId,
                    options: [{ value: '', label: t('leads.allLists') }, ...staticLists.map((l) => ({ value: l.id, label: l.name }))],
                  },
                ]
              : []),
          ]}
        />
        {canExportCrm(user) && <ExportViewButton entity="leads" />}
      </div>
      <LeadsPreviewProvider owners={owners} locale={locale} ids={previewIds}>
        {body}
      </LeadsPreviewProvider>
    </div>
  );
}
