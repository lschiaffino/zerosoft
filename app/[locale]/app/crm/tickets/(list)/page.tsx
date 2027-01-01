import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { realUserId, requireUser } from '@/lib/session';
import { scopeAnd, sessionScope } from '@/lib/crm-visibility';
import { getDb } from '@/lib/db';
import { CRM_TICKET_PRIORITIES, TICKET_SORTS, ensureTicketPipelines, listTickets, listTicketsForBoard, TICKET_STAGE_KINDS, type TicketListRow } from '@/lib/crm-tickets';
import { ownerOptions } from '@/lib/crm-owners';
import { canExportCrm } from '@/lib/crm-export-access';
import { fieldAccessFor, redactCustomJson, sessionFieldViewer } from '@/lib/crm-field-perms';
import { parseCustom } from '@/lib/crm';
import { MODIFIED_PARAM, SAVED_VIEW_PARAM } from '@/lib/crm-views-shared';
import { getUserTimeZone } from '@/lib/user-tz';
import { listsForViewer } from '@/lib/crm-list-access';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import CrmPager from '@/components/crm/CrmPager';
import ListToolbar from '@/components/crm/ListToolbar';
import TicketCreate from '@/components/crm/TicketCreate';
import PipelineMenu from '@/components/crm/PipelineMenu';
import TicketsBoard, { type TicketBoardColumn } from '@/components/crm/TicketsBoard';
import CrmLiveList from '@/components/crm/CrmLiveList';
import { TicketsPreviewProvider } from '@/components/crm/TicketsPreview';
import TicketsTable, { type TicketRef, type TicketTableRow } from '@/components/crm/TicketsTable';
import ViewTabs from '@/components/crm/ViewTabs';
import { loadListViews } from '@/components/crm/viewTabsData';
import { customCells, customColumns, customFilterTypes } from '@/components/crm/customFieldViews';
import AdvancedFilters, { AdvancedFilterChips } from '@/components/crm/AdvancedFilters';
import { filterFieldShapes, ticketIndexFilterFields } from '@/components/crm/advancedFilterFields';
import { indexAssocFilters } from '@/components/crm/indexAssocFilters';
import { countFilterRules, serializeFilterModel } from '@/lib/crm-filter-model';
import { listFilterModel } from '@/lib/crm-filter-http';
import { optionHelpersFor } from '@/lib/crm-property-options';
import { firstResponses, getTicketSlaPolicy, hasSlaPolicy, SLA_FILTERS, SLA_GOALS, ticketSla, type SlaGoalState } from '@/lib/crm-ticket-sla';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 25;
const SORTS = TICKET_SORTS;

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

function pick<T extends string>(list: readonly T[], v: string | undefined): T | undefined {
  return (list as readonly string[]).includes(v ?? '') ? (v as T) : undefined;
}

/**
 * Tickets: tabla o tablero por etapa, con búsqueda, estado, etapa, prioridad y owner, y pestañas de vistas
 * guardadas (filtros, orden y columnas) como el índice de Tickets de HubSpot. La tabla o el tablero y la
 * página vienen de la URL; lo demás, de la vista activa (los params de la URL ganan).
 */
export default async function TicketsPage(props: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ locale }, sp] = await Promise.all([props.params, props.searchParams]);
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'crm' });
  const scope = await sessionScope(user);
  // La primera vez se siembran el pipeline y las etapas de HubSpot en el idioma de quien entra.
  const pipelines = await ensureTicketPipelines(user.id, {
    pipeline: t('tickets.pipelines.defaultName'),
    new: t('tickets.defaultStages.new'),
    waiting_contact: t('tickets.defaultStages.waiting_contact'),
    waiting_us: t('tickets.defaultStages.waiting_us'),
    closed: t('tickets.defaultStages.closed'),
  });

  const viewer = sessionFieldViewer(user);
  const access = await fieldAccessFor(viewer, 'tickets');
  const views = await loadListViews(user, 'tickets', sp, access.hidden, (k) => t(k as 'tickets.title'));
  const state = views.state;
  const view = one(sp.view) === 'board' ? 'board' : 'table';
  const q = state.q ?? '';
  // Pipeline (como en HubSpot): la tabla puede mostrar todos; el tablero, uno (si no se eligió, el primero).
  const chosenPipeline = pipelines.find((p) => p.id === state.pipeline);
  const pipeline = chosenPipeline ?? (view === 'board' ? pipelines[0] : undefined);
  const multi = pipelines.length > 1;
  // Etapas del filtro: las del pipeline elegido, o todas (con su pipeline si hay más de uno).
  const stageOptions = (pipeline ? [pipeline] : pipelines).flatMap((p) =>
    p.stages.map((s) => ({ value: s.id, label: multi && !pipeline ? `${p.name} · ${s.name}` : s.name })),
  );
  const stageId = stageOptions.some((s) => s.value === state.stage) ? (state.stage as string) : '';
  // `me` (la vista "Mis tickets abiertos" o una guardada así): quien mira, sea quien sea.
  const ownerParam = state.owner ?? '';
  const owner = ownerParam === 'me' ? realUserId(user) : ownerParam;
  const status = pick(TICKET_STAGE_KINDS, state.status);
  const priority = pick(CRM_TICKET_PRIORITIES, state.priority);
  // SLAs (Ajustes › Ventas): el filtro "SLA" y la columna aparecen cuando el workspace tiene alguno.
  const slaPolicy = await getTicketSlaPolicy(user.id);
  const slaOn = hasSlaPolicy(slaPolicy);
  const slaFilter = slaOn ? pick(SLA_FILTERS, state.sla) : undefined;
  const sort = pick(SORTS, state.sort) ?? 'newest';
  // "Miembro de la lista": las listas estáticas de tickets que la persona ve (otra id no filtra).
  const staticLists = (await listsForViewer(viewer, scope, 'tickets')).filter((l) => l.kind === 'static');
  const listId = staticLists.some((l) => l.id === state.list) ? (state.list as string) : '';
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
  const timeZone = await getUserTimeZone();

  // Filtros avanzados (como contactos, empresas y deals): propiedades del ticket, las propias, las de su
  // contacto, empresa y deal asociados y los registros de objetos propios. El filtro de la URL o de la vista
  // se valida contra lo que el panel ofrece: lo demás ni se aplica ni aparece como chip.
  const assoc = await indexAssocFilters({ user, entity: 'tickets', t: (k, v) => t(k as 'tickets.title', v), owners, options: await optionHelpersFor(user.id, t), scope });
  const filterFields = [
    ...ticketIndexFilterFields({
      t: (k) => t(k as 'tickets.title'),
      owners,
      customDefs: access.visible,
      pipelines: pipelines.map((p) => ({ id: p.id, name: p.name, stages: p.stages.map((x) => ({ id: x.id, name: x.name })) })),
      staticLists: staticLists.map((l) => ({ value: l.id, label: l.name })),
    }),
    ...assoc.fields,
  ];
  const customTypes = customFilterTypes(access.visible);
  const filterEnv = { viewerId: realUserId(user), timeZone, strictCustom: true as const, assocCustomTypes: assoc.assocCustomTypes };
  const filterModel = listFilterModel(state.filters, 'tickets', { customTypes, env: filterEnv, shapes: filterFieldShapes(filterFields) });
  const advancedCount = countFilterRules(filterModel);
  const filtersParam = serializeFilterModel(filterModel);
  const advanced = { filters: advancedCount ? filterModel : undefined, filterEnv, customTypes };
  // Los links llevan la vista activa y "la URL manda" (así un filtro de la vista se puede quitar), y las columnas.
  const keep: Record<string, string> = { ...views.keep, [SAVED_VIEW_PARAM]: views.activeKey, [MODIFIED_PARAM]: '1' };
  const query: Record<string, string> = Object.fromEntries(
    Object.entries({
      ...keep,
      view: view === 'board' ? 'board' : '',
      q,
      pipeline: chosenPipeline?.id ?? '',
      stage: stageId,
      owner: ownerParam,
      list: listId,
      status: status ?? '',
      priority: priority ?? '',
      sla: slaFilter ?? '',
      filters: filtersParam,
      sort: sort === 'newest' ? '' : sort,
    }).filter(([, v]) => v),
  );
  const hasFilters = !!(q || chosenPipeline || stageId || owner || status || priority || slaFilter || listId || advancedCount) || views.activeKey !== views.defaultKey;
  // Lo que guarda la vista: su estado con el filtro avanzado tal como se aplica.
  const viewState: Record<string, string> = { ...state };
  if (filtersParam) viewState.filters = filtersParam;
  else delete viewState.filters;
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
      pipelines={pipelines.map((p) => ({ value: p.id, label: p.name, stages: p.stages.map((s) => ({ value: s.id, label: s.name })) }))}
      defaultPipelineId={pipeline?.id}
      key={pipeline?.id ?? 'all'}
      defaultOwner={realUserId(user)}
    />
  );

  /** Otro pipeline: sin la etapa (es de otro pipeline) ni la página. */
  const pipelineQuery = (id: string): Record<string, string> => {
    const next: Record<string, string> = { ...query, pipeline: id };
    delete next.stage;
    delete next.page;
    if (!id) delete next.pipeline;
    return next;
  };

  const viewHref = (v: 'table' | 'board') => {
    const params = new URLSearchParams({ ...query, view: v === 'board' ? 'board' : '', page: '' });
    if (v === 'table') params.delete('view');
    for (const [k, val] of [...params.entries()]) if (!val) params.delete(k);
    const qs = params.toString();
    return qs ? `/app/crm/tickets?${qs}` : '/app/crm/tickets';
  };

  const cellCtx = { locale, yes: t('common.yes'), no: t('common.no'), users: ownerName, timeZone };
  const refOf = (id: string | null, label: string | null | undefined, isPrivate: unknown, path: string): TicketRef =>
    id && label ? { href: `/app/crm/${path}/${id}`, label } : isPrivate ? { private: true } : null;
  /** La meta que más urge: una vencida, si no la que vence antes entre las abiertas, si no la de cierre. */
  const now = Date.now();
  const slaOf = (r: TicketListRow, responses: Map<string, string>): TicketTableRow['sla'] => {
    const sla = ticketSla({ ...r, first_response_at: responses.get(r.id) ?? null }, slaPolicy, now);
    const goals = SLA_GOALS.map((g) => sla[g]).filter((x): x is SlaGoalState => !!x);
    const open = goals.filter((x) => x.status === 'overdue' || x.status === 'due_soon' || x.status === 'on_track');
    const rank = { overdue: 0, due_soon: 1, on_track: 2, missed: 3, met: 4 } as const;
    const best = [...(open.length ? open : goals)].sort((a, b) => rank[a.status] - rank[b.status] || a.dueAt.localeCompare(b.dueAt))[0];
    return best ? { state: best, label: t(`ticketSla.status.${best.status}`) } : null;
  };
  const tableRows = (rows: TicketListRow[], responses: Map<string, string> = new Map()): TicketTableRow[] =>
    rows.map((r) => ({
      id: r.id,
      name: r.name,
      sub: r.company_name && r.contact_id ? r.company_name : undefined,
      pipelineName: r.pipeline_name ?? '',
      stageName: r.stage_name ?? '',
      stageKind: r.stage_kind ?? 'open',
      priority: r.priority ?? '',
      priorityLabel: priorityLabel(r.priority ?? ''),
      who: r.contact_id
        ? refOf(r.contact_id, r.contact_name ?? r.contact_email, false, 'contacts')
        : r.company_id
          ? refOf(r.company_id, r.company_name, false, 'companies')
          : r.contact_private || r.company_private
            ? { private: true }
            : null,
      company: refOf(r.company_id, r.company_name, r.company_private, 'companies'),
      deal: refOf(r.deal_id, r.deal_name, r.deal_private, 'deals'),
      source: r.source ? t(`tickets.source.${r.source}` as 'tickets.source.email') : '',
      owner: ownerName.get(r.owner_id ?? user.id) ?? r.owner_name ?? '',
      lastActivity: r.last_activity_at,
      created: r.created_at,
      closed: r.closed_at,
      sla: slaOn ? slaOf(r, responses) : null,
      custom: customCells(access.visible, parseCustom(redactCustomJson(r.custom, access.hidden)), cellCtx),
    }));

  let body: React.ReactNode;
  // Tickets en pantalla, en orden: la vista previa los recorre con ‹ › y j / k.
  let previewIds: string[] = [];
  if (view === 'board') {
    const board = await listTicketsForBoard(user.id, { pipelineId: pipeline?.id, q: q || undefined, owner: owner || undefined, priority, sla: slaFilter, slaPolicy, listId: listId || undefined, ownerScope: scope, ...advanced });
    const columns: TicketBoardColumn[] = board.map((s) => ({
      id: s.id,
      name: s.name,
      kind: s.kind,
      count: s.count,
      tickets: s.tickets.map((r) => ({
        id: r.id,
        name: r.name,
        position: Number(r.position ?? 0),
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
      pipelineId: pipeline?.id,
      stageId: stageId || undefined,
      owner: owner || undefined,
      status,
      priority,
      sla: slaFilter,
      slaPolicy,
      listId: listId || undefined,
      ownerScope: scope,
      ...advanced,
      sort,
      page,
      pageSize: PAGE_SIZE,
    });
    const pages = Math.max(Math.ceil(total / PAGE_SIZE), 1);
    previewIds = rows.map((r) => r.id);
    const responses = slaOn ? await firstResponses(user.id, previewIds) : new Map<string, string>();
    body =
      rows.length === 0 ? (
        hasFilters ? (
          <EmptyState title={t('tickets.noMatchTitle')} body={t('tickets.noMatchBody')} action={{ label: t('tickets.clearFilters'), href: `/app/crm/tickets?${SAVED_VIEW_PARAM}=all` }} />
        ) : (
          <EmptyState title={t('tickets.emptyTitle')} body={t('tickets.emptyBody')} action={create('empty')} />
        )
      ) : (
        <>
          <TicketsTable rows={tableRows(rows, responses)} locale={locale} customColumns={customColumns(access.visible)} viewCols={state.cols} viewFreeze={state.freeze === '1' ? true : undefined} canExport={canExportCrm(user)} lists={staticLists.map((l) => ({ id: l.id, name: l.name }))} total={total} />
          <CrmPager pathname="/app/crm/tickets" query={query} page={Math.min(page, pages)} pages={pages} total={total} locale={locale} />
        </>
      );
  }

  return (
    <div className="app-page ui-page crm-leads-page crm-tickets-page">
      <PageHeader title={t('tickets.title')} description={t('tickets.subtitle')} actions={create('primary')} />
      <ViewTabs
        entity="tickets"
        pathname="/app/crm/tickets"
        baseQuery={view === 'board' ? { view: 'board' } : {}}
        tabs={views.tabs}
        activeKey={views.activeKey}
        defaultKey={views.defaultKey}
        activeExtra={views.activeExtra}
        modified={views.modified}
        state={viewState}
        teams={views.teams}
      />
      <div className="leads-bar">
        <PipelineMenu
          current={pipeline?.name ?? t('tickets.pipelines.all')}
          currentId={pipeline?.id ?? ''}
          canAddPipeline={false}
          pipelines={[
            ...(view === 'table' ? [{ id: '', name: t('tickets.pipelines.all') }] : []),
            ...pipelines.map((p) => ({ id: p.id, name: p.name })),
          ].map((p) => ({ ...p, href: { pathname: '/app/crm/tickets', query: pipelineQuery(p.id) } }))}
        />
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
                    testId: 'tickets-filter-status',
                    label: t('tickets.status.all'),
                    value: status ?? '',
                    options: [{ value: '', label: t('tickets.status.all') }, ...TICKET_STAGE_KINDS.map((s) => ({ value: s, label: t(`tickets.status.${s}`) }))],
                  },
                  {
                    param: 'stage',
                    testId: 'tickets-filter-stage',
                    label: t('tickets.columns.stage'),
                    value: stageId,
                    options: [{ value: '', label: t('tickets.allStages') }, ...stageOptions],
                  },
                ]
              : []),
            {
              param: 'priority',
                    testId: 'tickets-filter-priority',
              label: t('tickets.columns.priority'),
              value: priority ?? '',
              options: [{ value: '', label: t('tickets.allPriorities') }, ...CRM_TICKET_PRIORITIES.map((p) => ({ value: p, label: priorityLabel(p) }))],
            },
            ...(slaOn
              ? [
                  {
                    param: 'sla',
                    testId: 'tickets-filter-sla',
                    label: t('ticketSla.column'),
                    value: slaFilter ?? '',
                    options: [{ value: '', label: t('ticketSla.filterAll') }, ...SLA_FILTERS.map((x) => ({ value: x, label: t(`ticketSla.filter.${x}`) }))],
                  },
                ]
              : []),
            {
              param: 'owner',
                    testId: 'tickets-filter-owner',
              label: t('tickets.columns.owner'),
              value: ownerParam,
              options: [{ value: '', label: t('tickets.allOwners') }, { value: 'me', label: t('tickets.ownerMe') }, ...owners],
            },
            ...(staticLists.length
              ? [
                  {
                    param: 'list',
                    testId: 'tickets-filter-list',
                    label: t('tickets.memberOfList'),
                    value: listId,
                    options: [{ value: '', label: t('tickets.allLists') }, ...staticLists.map((l) => ({ value: l.id, label: l.name }))],
                  },
                ]
              : []),
            ...(view === 'table'
              ? [
                  {
                    param: 'sort',
                    testId: 'tickets-filter-sort',
                    label: t('tickets.sortLabel'),
                    value: sort === 'newest' ? '' : sort,
                    options: SORTS.map((x) => ({ value: x === 'newest' ? '' : x, label: t(`tickets.sort.${x}`) })),
                  },
                ]
              : []),
          ]}
        />
        <AdvancedFilters fields={filterFields} model={filterModel} baseQuery={query} />
      </div>
      <AdvancedFilterChips fields={filterFields} model={filterModel} baseQuery={query} />
      {/* En vivo: el board sondea por su cuenta (espera mientras se arrastra); la tabla, acá, también vacía. */}
      {view !== 'board' && <CrmLiveList list="tickets" ids={previewIds} />}
      <TicketsPreviewProvider owners={owners} locale={locale} ids={previewIds}>
        {body}
      </TicketsPreviewProvider>
    </div>
  );
}
