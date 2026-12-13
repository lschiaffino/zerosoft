import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { realUserId, requireUser } from '@/lib/session';
import { scopeAnd, sessionScope } from '@/lib/crm-visibility';
import { getDb } from '@/lib/db';
import { CRM_TICKET_PRIORITIES, ensureTicketStages, listTickets, listTicketsForBoard, TICKET_STAGE_KINDS, type TicketListRow } from '@/lib/crm-tickets';
import { ownerOptions } from '@/lib/crm-owners';
import LocalDate from '@/components/ui/LocalDate';
import PageHeader from '@/components/ui/PageHeader';
import PrivateRecord from '@/components/crm/PrivateRecord';
import EmptyState from '@/components/ui/EmptyState';
import CrmPager from '@/components/crm/CrmPager';
import ListToolbar from '@/components/crm/ListToolbar';
import TicketCreate from '@/components/crm/TicketCreate';
import TicketsBoard, { type TicketBoardColumn } from '@/components/crm/TicketsBoard';
import { TicketNameLink, TicketsPreviewProvider } from '@/components/crm/TicketsPreview';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 25;
const SORTS = ['newest', 'oldest', 'name', 'last_activity', 'priority'] as const;

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

function pick<T extends string>(list: readonly T[], v: string | undefined): T | undefined {
  return (list as readonly string[]).includes(v ?? '') ? (v as T) : undefined;
}

/** Tickets: tabla o tablero por etapa, con búsqueda, estado, etapa, prioridad y owner (como HubSpot). */
export default async function TicketsPage(props: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ locale }, sp] = await Promise.all([props.params, props.searchParams]);
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'crm' });
  const scope = await sessionScope(user);
  // La primera vez se siembran las etapas de HubSpot en el idioma de quien entra.
  const stages = await ensureTicketStages(user.id, {
    new: t('tickets.defaultStages.new'),
    waiting_contact: t('tickets.defaultStages.waiting_contact'),
    waiting_us: t('tickets.defaultStages.waiting_us'),
    closed: t('tickets.defaultStages.closed'),
  });

  const view = one(sp.view) === 'board' ? 'board' : 'table';
  const q = one(sp.q) ?? '';
  const stageId = stages.some((s) => s.id === one(sp.stage)) ? (one(sp.stage) as string) : '';
  const owner = one(sp.owner) ?? '';
  const status = pick(TICKET_STAGE_KINDS, one(sp.status));
  const priority = pick(CRM_TICKET_PRIORITIES, one(sp.priority));
  const sort = pick(SORTS, one(sp.sort)) ?? 'newest';
  const page = Number(one(sp.page) ?? '1') || 1;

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
    Object.entries({
      view: view === 'board' ? 'board' : '',
      q,
      stage: stageId,
      owner,
      status: status ?? '',
      priority: priority ?? '',
      sort: sort === 'newest' ? '' : sort,
    }).filter(([, v]) => v),
  );
  const hasFilters = !!(q || stageId || owner || status || priority);
  const contactName = (c: { first_name: string; last_name: string; email: string }) =>
    [c.first_name, c.last_name].filter(Boolean).join(' ') || c.email;
  const priorityLabel = (p: string) => (p ? t(`tickets.priority.${p}` as 'tickets.priority.low') : '');
  /** El contacto o la empresa del ticket para la tarjeta del tablero (o "Registro privado"). */
  const who = (r: TicketListRow) =>
    r.contact_name ?? r.contact_email ?? r.company_name ?? (r.contact_private || r.company_private ? t('common.privateRecord') : '');

  const create = (variant: 'primary' | 'empty') => (
    <TicketCreate
      variant={variant}
      contacts={contactRows.map((c) => ({ value: c.id, label: contactName(c) }))}
      companies={companyRows.map((c) => ({ value: c.id, label: c.name }))}
      owners={owners}
      stages={stages.map((s) => ({ value: s.id, label: s.name }))}
      defaultOwner={realUserId(user)}
    />
  );

  const viewHref = (v: 'table' | 'board') => {
    const params = new URLSearchParams({ ...query, view: v === 'board' ? 'board' : '' });
    if (v === 'table') params.delete('view');
    for (const [k, val] of [...params.entries()]) if (!val) params.delete(k);
    const qs = params.toString();
    return qs ? `/app/crm/tickets?${qs}` : '/app/crm/tickets';
  };

  let body: React.ReactNode;
  // Tickets en pantalla, en orden: la vista previa los recorre con ‹ › y j / k.
  let previewIds: string[] = [];
  if (view === 'board') {
    const board = await listTicketsForBoard(user.id, { q: q || undefined, owner: owner || undefined, priority, ownerScope: scope });
    const columns: TicketBoardColumn[] = board.map((s) => ({
      id: s.id,
      name: s.name,
      kind: s.kind,
      count: s.count,
      tickets: s.tickets.map((r) => ({
        id: r.id,
        name: r.name,
        priority: r.priority,
        who: who(r),
        owner: ownerName.get(r.owner_id ?? user.id) ?? '',
      })),
    }));
    previewIds = columns.flatMap((c) => c.tickets.map((x) => x.id));
    const empty = board.every((s) => s.count === 0);
    body = empty && !hasFilters ? <EmptyState title={t('tickets.emptyTitle')} body={t('tickets.emptyBody')} action={create('empty')} /> : <TicketsBoard columns={columns} />;
  } else {
    const { rows, total } = await listTickets(user.id, {
      q: q || undefined,
      stageId: stageId || undefined,
      owner: owner || undefined,
      status,
      priority,
      ownerScope: scope,
      sort,
      page,
      pageSize: PAGE_SIZE,
    });
    const pages = Math.max(Math.ceil(total / PAGE_SIZE), 1);
    previewIds = rows.map((r) => r.id);
    body =
      rows.length === 0 ? (
        hasFilters ? (
          <EmptyState title={t('tickets.noMatchTitle')} body={t('tickets.noMatchBody')} action={{ label: t('tickets.clearFilters'), href: '/app/crm/tickets' }} />
        ) : (
          <EmptyState title={t('tickets.emptyTitle')} body={t('tickets.emptyBody')} action={create('empty')} />
        )
      ) : (
        <>
          <div className="table-wrap table-stack">
            <table className="table crm-table" data-testid="tickets-table">
              <caption className="sr-only">{t('tickets.title')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('tickets.columns.name')}</th>
                  <th scope="col">{t('tickets.columns.stage')}</th>
                  <th scope="col">{t('tickets.columns.priority')}</th>
                  <th scope="col" className="hide-sm">
                    {t('tickets.columns.contact')}
                  </th>
                  <th scope="col" className="hide-sm">
                    {t('tickets.columns.owner')}
                  </th>
                  <th scope="col" className="num cell-date hide-sm">
                    {t('tickets.columns.lastActivity')}
                  </th>
                  <th scope="col" className="num cell-date">
                    {t('tickets.columns.created')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} data-testid="ticket-row">
                    <td>
                      <TicketNameLink id={r.id} name={r.name} />
                      {r.company_name && r.contact_id && <span className="muted cell-sub">{r.company_name}</span>}
                    </td>
                    <td data-label={t('tickets.columns.stage')}>
                      <span className={`badge ticket-kind-${r.stage_kind ?? 'open'}`} data-testid="ticket-stage-badge">
                        {r.stage_name ?? '—'}
                      </span>
                    </td>
                    <td data-label={t('tickets.columns.priority')}>
                      {r.priority ? (
                        <span className={`ticket-priority priority-${r.priority}`} data-testid="ticket-priority">
                          {priorityLabel(r.priority)}
                        </span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td className="muted hide-sm" data-label={t('tickets.columns.contact')}>
                      {r.contact_id ? (
                        <Link href={`/app/crm/contacts/${r.contact_id}`} className="lead-ref">
                          {r.contact_name ?? r.contact_email}
                        </Link>
                      ) : r.company_id ? (
                        <Link href={`/app/crm/companies/${r.company_id}`} className="lead-ref">
                          {r.company_name}
                        </Link>
                      ) : r.contact_private || r.company_private ? (
                        <PrivateRecord label={t('common.privateRecord')} />
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="muted hide-sm" data-label={t('tickets.columns.owner')}>
                      {ownerName.get(r.owner_id ?? user.id) ?? r.owner_name ?? '—'}
                    </td>
                    <td className="num muted cell-date hide-sm" data-label={t('tickets.columns.lastActivity')}>
                      {r.last_activity_at ? <LocalDate value={r.last_activity_at} locale={locale} kind="date" /> : '—'}
                    </td>
                    <td className="num muted cell-date" data-label={t('tickets.columns.created')}>
                      <LocalDate value={r.created_at} locale={locale} kind="date" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <CrmPager pathname="/app/crm/tickets" query={query} page={Math.min(page, pages)} pages={pages} total={total} locale={locale} />
        </>
      );
  }

  return (
    <div className="app-page ui-page crm-leads-page crm-tickets-page">
      <PageHeader title={t('tickets.title')} description={t('tickets.subtitle')} actions={create('primary')} />
      <div className="leads-bar">
        <nav className="btn-group" aria-label={t('tickets.viewLabel')}>
          <Link href={viewHref('table')} className="btn btn-secondary btn-sm" aria-current={view === 'table' ? 'page' : undefined} data-testid="tickets-view-table">
            {t('leads.viewTable')}
          </Link>
          <Link href={viewHref('board')} className="btn btn-secondary btn-sm" aria-current={view === 'board' ? 'page' : undefined} data-testid="tickets-view-board">
            {t('leads.viewBoard')}
          </Link>
        </nav>
        <ListToolbar
          searchLabel={t('tickets.search')}
          q={q}
          query={query}
          selects={[
            ...(view === 'table'
              ? [
                  {
                    param: 'status',
                    label: t('tickets.status.all'),
                    value: status ?? '',
                    options: [{ value: '', label: t('tickets.status.all') }, ...TICKET_STAGE_KINDS.map((s) => ({ value: s, label: t(`tickets.status.${s}`) }))],
                  },
                  {
                    param: 'stage',
                    label: t('tickets.columns.stage'),
                    value: stageId,
                    options: [{ value: '', label: t('tickets.allStages') }, ...stages.map((s) => ({ value: s.id, label: s.name }))],
                  },
                ]
              : []),
            {
              param: 'priority',
              label: t('tickets.columns.priority'),
              value: priority ?? '',
              options: [{ value: '', label: t('tickets.allPriorities') }, ...CRM_TICKET_PRIORITIES.map((p) => ({ value: p, label: priorityLabel(p) }))],
            },
            {
              param: 'owner',
              label: t('tickets.columns.owner'),
              value: owner,
              options: [{ value: '', label: t('tickets.allOwners') }, ...owners],
            },
          ]}
        />
      </div>
      <TicketsPreviewProvider owners={owners} locale={locale} ids={previewIds}>
        {body}
      </TicketsPreviewProvider>
    </div>
  );
}
