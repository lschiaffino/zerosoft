import type { ReactNode } from 'react';
import { recordWriteAccess, sessionViewer } from '@/lib/crm-record-access';
import { lockFields } from '@/lib/crm-record-access-shared';
import RelatedObjectRecords from '@/components/crm/RelatedObjectRecords';
import RelatedTickets from '@/components/crm/RelatedTickets';
import { getUserTimeZone } from '@/lib/user-tz';
import { fieldAccessFor, redactCustomJson, sessionFieldViewer } from '@/lib/crm-field-perms';
import ActivityDateFacts from '@/components/crm/ActivityDateFacts';
import { pickActivityDates } from '@/lib/crm-activity-dates';
import { notFound } from 'next/navigation';
import { Link } from '@/i18n/navigation';
import { isWorkspaceAdmin, realUserId, requireUser } from '@/lib/session';
import { userCanUseApp, workspaceTeamId } from '@/lib/workspace';
import { listApprovals } from '@/lib/crm-approvals';
import { getSplits } from '@/lib/crm-splits';
import ApprovalBanner, { type ApprovalBannerItem } from '@/components/crm/ApprovalBanner';
import DealSplitsPanel from '@/components/crm/DealSplitsPanel';
import { canSeeActivity, scopeDealDetail, sessionScope, scopeAnd, canSeeDeal } from '@/lib/crm-visibility';
import { sessionChatReader } from '@/lib/crm-chat-privacy';
import { getDb, type CrmStageRow } from '@/lib/db';
import { getDeal, nextTaskFor, parseCustom, SOURCES } from '@/lib/crm';
import { listOptionSets, optionHelpersWith } from '@/lib/crm-property-options';
import DangerDelete from '@/components/crm/DangerDelete';
import CloneDeal from '@/components/crm/CloneDeal';
import MergeDeal from '@/components/crm/MergeDeal';
import { buildDealCloneBody } from '@/lib/crm-deal-clone';
import AssociationPanel from '@/components/crm/AssociationPanel';
import {
  associateCompanyToDeal,
  removeCompanyFromDealByDeal,
  setDealCompanyPrimary,
  associateContactToDeal,
  removeContactFromDeal,
  setDealContactLabel,
  setDealCompanyLabel,
} from '@/components/crm/associationActions';
import { assocLabelOptions, assocLabelSide, assocLabelsOf, listAssociationLabels } from '@/lib/crm-assoc-labels';
import DealStagePanel from '@/components/crm/DealStagePanel';
import { editRuleForViewer, editRuleOf, pipelineRulesOf } from '@/lib/crm-pipeline-rules';
import { editorTeams } from '@/lib/crm-object-rules';
import LineItemsPanel from '@/components/crm/LineItemsPanel';
import DealQuotesPanel from '@/components/crm/DealQuotesPanel';
import { listLineItems, listProducts, listQuotes, productPriceIn } from '@/lib/crm-products';
import { listProductFolders } from '@/lib/crm-product-folders';
import BookMeetingMenu from '@/components/crm/BookMeetingMenu';
import PlaybookLauncher from '@/components/crm/PlaybookLauncher';
import { listEventTypes } from '@/lib/calendar';
import { customFieldSections, customPropFields, sectionsWithVisibleFields } from '@/components/crm/customPropFields';
import { conditionsForViewer } from '@/lib/crm-property-conditions';
import PropertiesPanel, { type PropField, type PropSection } from '@/components/crm/PropertiesPanel';
import Timeline from '@/components/crm/Timeline';
import FilesPanel from '@/components/crm/FilesPanel';
import { listRecordFiles, toView } from '@/lib/crm-files';
import AiSummaryCard from '@/components/crm/AiSummaryCard';
import { crmAiAvailable, getRecordSummary, getDealScore } from '@/lib/crm-ai';
import DealInsightCard from '@/components/crm/DealInsightCard';
import { getEmailSettings, listEmailTemplates } from '@/lib/crm-email';
import { buildRecordTimeline } from '@/lib/crm-timeline';
import { aiEnabled } from '@/lib/ai';
import NextTaskBanner from '@/components/crm/NextTaskBanner';
import HistoryPanel from '@/components/crm/HistoryPanel';
import { listMembers } from '@/lib/teams';
import { getCurrencyContext } from '@/lib/crm-currency';
import { convertAmount, formatMoney } from '@/lib/crm-money';
import { listTags, tagsForRecords } from '@/lib/crm-tags';
import RecordTags from '@/components/crm/RecordTags';
import RecordMoreMenu from '@/components/crm/RecordMoreMenu';
import RecordFollowButton from '@/components/crm/RecordFollowButton';
import { isFollowing } from '@/lib/crm-follows';
import RecordColumns, { RecordAssociationSummary, RecordIdentity, RecordRecentCommunications } from '@/components/crm/RecordColumns';
import RecordCard from '@/components/crm/RecordCard';
import { resolveRecordLayout } from '@/lib/crm-record-layout';
import { placedCustomCards, recordPropertySections, sectionCard } from '@/lib/crm-record-layout-shared';
import { customCardNodes, customTabPanels, placeRecordCards, type RecordCardNodes } from '@/components/crm/recordCardPlacement';
import { recordReportCards } from '@/lib/crm-record-report-cards';
import RecordWorkflows from '@/components/crm/RecordWorkflows';
import { listRecordEnrollments } from '@/lib/crm-workflows';
import { COMPOSE_TYPES, layoutTabHref, parseCompose, parseLayoutTab, recentCommunications } from '@/components/crm/recordLayout';
import { parseDbUtc } from '@/lib/utils';
import { maskDetailRefs } from '@/lib/crm-record-scope';
import { crmTranslations } from '@/lib/crm-property-labels';

export const dynamic = 'force-dynamic';

interface DealDetailPageProps {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function DealDetailPage(props: DealDetailPageProps) {
  const [{ locale, id }, searchParams] = await Promise.all([props.params, props.searchParams]);
  const compose = parseCompose(searchParams.compose);

  const user = await requireUser(locale);
  // Deal type: las opciones del workspace (Ajustes › Datos); se piden junto con lo demás.
  const optionSetsP = listOptionSets(user.id);
  optionSetsP.catch(() => {});
  const scope = await sessionScope(user);
  // Con los nombres propios de las propiedades de fábrica del workspace (Ajustes › Datos).
  const t = await crmTranslations(locale, user.id);
  // Una archivada que el deal ya tiene se conserva en su selector.
  const crmOpts = optionHelpersWith(await optionSetsP, t);

  const rawDetail = await getDeal(user.id, id);
  if (!rawDetail || !canSeeDeal(scope, rawDetail.deal, user.id)) notFound();
  // Lo ve; editar y borrar dependen de CRM › Ajustes › Acceso (sin permiso: propiedades de solo lectura y sin "Borrar").
  const writeAccess = await recordWriteAccess(sessionViewer(user), 'deal', id);
  const detail = await maskDetailRefs(user.id, 'deal', scopeDealDetail(rawDetail, scope), scope);
  const { deal, pipeline, contacts, company, companies: dealCompanies } = detail;
  const base = `/app/crm/deals/${deal.id}`;
  const [currencyCtx, allTags, recordTags, teamMembers, eventTypes, stages, approvals, splits, assocLabels] = await Promise.all([
    getCurrencyContext(user.id),
    listTags(user.id),
    tagsForRecords(user.id, 'deal', [id]),
    workspaceTeamId(user)
      ? listMembers(workspaceTeamId(user)!)
      : Promise.resolve([{ user_id: user.id, email: user.email, name: user.name ?? null, role: 'owner', created_at: '' }]),
    listEventTypes(user.id, { activeOnly: true }),
    getDb()
      .prepare('SELECT * FROM crm_stages WHERE pipeline_id = ? ORDER BY position ASC')
      .all(deal.pipeline_id) as Promise<CrmStageRow[]>,
    listApprovals(user.id, { dealId: id, limit: 5 }),
    getSplits(user.id, id),
    // Los de deal ↔ contacto y deal ↔ empresa (assocLabelOptions filtra por par).
    listAssociationLabels(user.id),
  ]);
  const contactLabelOptions = assocLabelOptions('deal_contact', assocLabels, (k) => k, assocLabelSide('deal_contact', 'contact'));
  const companyLabelOptions = assocLabelOptions('deal_company', assocLabels, (k) => k, assocLabelSide('deal_company', 'company'));
  // Monto en la moneda base del workspace (solo si es otra moneda y hay tipo de cambio).
  const baseAmount =
    deal.currency.toUpperCase() !== currencyCtx.base
      ? convertAmount(deal.amount, deal.currency, currencyCtx.base, currencyCtx)
      : null;

  const ownerOptions = teamMembers.map((m) => ({ value: m.user_id, label: m.name ?? m.email }));
  const personName = (pid: string | null) => (pid ? ownerOptions.find((o) => o.value === pid)?.label ?? '' : '');
  // Aprobación a mostrar: la pendiente, o la última resuelta si sigue vigente
  // (aprobada sin usar o rechazada hace menos de 14 días).
  const recentCut = new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 19).replace('T', ' ');
  const shownApproval = approvals.find(
    (a) =>
      a.status === 'pending' ||
      (a.status === 'approved' && !a.consumed_at) ||
      (a.status === 'rejected' && (a.decided_at ?? '') >= recentCut),
  );
  const fmtWhen = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(parseDbUtc(iso));
  const approvalItem: ApprovalBannerItem | null = shownApproval
    ? {
        id: shownApproval.id,
        status: shownApproval.status,
        stageName: shownApproval.stage_name,
        requestedBy: shownApproval.requested_by,
        requestedByName: personName(shownApproval.requested_by),
        approverIds: shownApproval.approvers,
        approverNames: shownApproval.approvers.map(personName).filter(Boolean).join(', '),
        note: shownApproval.note,
        decidedByName: personName(shownApproval.decided_by),
        decisionNote: shownApproval.decision_note,
        when: fmtWhen(shownApproval.status === 'pending' ? shownApproval.created_at : (shownApproval.decided_at ?? shownApproval.updated_at)),
        consumed: !!shownApproval.consumed_at,
      }
    : null;
  const ownerLabel = ownerOptions.find((o) => o.value === (deal.owner_id ?? user.id))?.label ?? '—';

  const fmtAmount = (amount: number, currency: string): string =>
    new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: currency || 'USD',
      maximumFractionDigits: 0,
    }).format(amount);

  const fmtDate = (iso: string): string =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
      parseDbUtc(iso),
    );
  const closeDateLabel = deal.close_date
    ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
        new Date(`${deal.close_date.slice(0, 10)}T00:00:00Z`),
      )
    : '';

  // Prioridad: el nombre que le puso el workspace (una propia no tiene traducción).
  const priorityLabel = crmOpts.label('priority', deal.priority);

  const contactName = (c: { first_name: string; last_name: string; email: string }) =>
    [c.first_name, c.last_name].filter(Boolean).join(' ') || c.email;

  // Pre-fill del booking con el primer contacto asociado (si hay).
  const primaryContact = contacts[0];
  const meetingTypes = eventTypes.map((et) => ({
    slug: et.slug,
    title: et.title,
    durationMin: et.duration_min,
    path: `/book/${user.handle}/${et.slug}`,
  }));

  const historyFields: Record<string, string> = {
    name: t('deals.form.name'),
    amount: t('deals.form.amount'),
    currency: t('deals.form.currency'),
    close_date: t('deals.form.closeDate'),
    priority: t('deals.form.priority'),
    source: t('deals.form.source'),
    description: t('deals.form.description'),
    lost_reason: t('deals.detail.lostReason'),
    deal_type: t('deals.form.dealType'),
    next_step: t('deals.form.nextStep'),
    won_reason: t('deals.form.wonReason'),
    stage: t('deals.form.stage'),
    owner_id: t('deals.form.owner'),
    splits: t('splits.title'),
    forecast_category: t('reportBuilder.fields.deal.forecastCategory'),
  };
  const historyValues: Record<string, Record<string, string>> = {
    priority: crmOpts.labelMap('priority'),
    source: crmOpts.labelMap('source'),
    deal_type: crmOpts.labelMap('dealType'),
    forecast_category: Object.fromEntries(
      ['pipeline', 'best_case', 'commit', 'omit'].map((v) => [v, t(`forecast.category.${v}`)]).concat([['', t('forecast.category.auto', { category: t('forecast.byStage') })]]),
    ),
  };

  // La copia lleva solo las propiedades propias que la persona puede editar.
  const headerFieldAccess = await fieldAccessFor(sessionFieldViewer(user), 'deals');
  const cloneRestricted = headerFieldAccess.restricted;
  // Los valores para las condiciones del playbook llegan al cliente: sin los campos ocultos.
  const playbookCustom = parseCustom(redactCustomJson(deal.custom, headerFieldAccess.hidden));
  const cloneBody = buildDealCloneBody(
    { ...deal, custom: redactCustomJson(deal.custom, new Set(cloneRestricted.keys())) },
    stages,
    {
      contactIds: contacts.map((c) => c.id),
      companyId: company?.id ?? null,
      companyIds: dealCompanies.map((c) => c.id),
    },
    t('deals.detail.cloneSuffix'),
    // Un tipo archivado no viaja a la copia.
    crmOpts.choices('dealType').map((o) => o.value),
    crmOpts.choices('priority').map((o) => o.value),
    [...crmOpts.choices('source').map((o) => o.value), ...SOURCES],
  );

  const activityTypeLabels = Object.fromEntries(COMPOSE_TYPES.map((v) => [v, t(`enums.activityType.${v}`)]));

  // Seguir el registro (avisos de su actividad): el owner lo sigue por defecto.
  const followed = await isFollowing(user.id, realUserId(user), { entity: 'deal', id: deal.id });
  const actions = (
    <>
      <RecordFollowButton entity="deal" id={deal.id} initial={followed} />
      <PlaybookLauncher
        entity="deal"
        entityId={deal.id}
        values={{
          amount: String(deal.amount ?? ''),
          closeDate: deal.close_date ? deal.close_date.slice(0, 10) : '',
          priority: deal.priority,
          description: deal.description,
          ...Object.fromEntries(Object.entries(playbookCustom).map(([k, v]) => [`custom.${k}`, Array.isArray(v) ? v.join(', ') : String(v ?? '')])),
        }}
      />
      {userCanUseApp(user, 'sign') && user.role !== 'guest' && (
        <Link className="btn btn-outline btn-sm" href={`/app/sign/new?crm=deal:${deal.id}`}>
          {t('record.sendForSignature')}
        </Link>
      )}
      <BookMeetingMenu
        eventTypes={meetingTypes}
        name={primaryContact ? contactName(primaryContact) || undefined : undefined}
        email={primaryContact?.email || undefined}
        locale={locale}
      />
      <RecordMoreMenu
        items={[
          {
            key: 'history',
            label: t('record.more.history'),
            title: t('history.title'),
            content: (
              <HistoryPanel
                entity="deal"
                entityId={deal.id}
                locale={locale}
                labels={{
                  title: t('history.title'),
                  empty: t('history.empty'),
                  fields: historyFields,
                  values: historyValues,
                }}
              />
            ),
          },
          ...(cloneBody && user.role !== 'guest'
            ? [
                {
                  key: 'clone',
                  label: t('record.more.cloneDeal'),
                  title: t('deals.detail.cloneTitle'),
                  content: <CloneDeal body={cloneBody} name={deal.name} />,
                },
              ]
            : []),
          ...(user.role !== 'guest'
            ? [
                {
                  key: 'merge',
                  label: t('record.more.mergeDeal'),
                  title: t('deals.detail.mergeTitle'),
                  content: <MergeDeal dealId={deal.id} name={deal.name} />,
                },
              ]
            : []),
          ...(writeAccess.delete
            ? [
              {
                key: 'delete',
                label: t('record.more.deleteDeal'),
                title: t('deals.detail.deleteTitle'),
                tone: 'danger' as const,
                content: (
                  <DangerDelete
                    bare
                    endpoint={`/api/crm/deals/${deal.id}`}
                    confirmToken={deal.name}
                    redirectTo="/app/crm/deals"
                    title={t('deals.detail.deleteTitle')}
                    desc={t('deals.detail.deleteDesc')}
                    buttonLabel={t('deals.detail.deleteButton')}
                    confirmLabel={t('record.confirmType', { token: deal.name })}
                    errorLabel={t('errors.generic')}
                  />
                ),
              },
              ]
            : []),
        ]}
      />
    </>
  );

  // "Quién edita en estas etapas", resuelta para quien mira (sus equipos de venta incluidos).
  const rawEditRule = isWorkspaceAdmin(user) ? null : editRuleOf(pipeline);
  const viewerEditRule = editRuleForViewer(
    rawEditRule,
    realUserId(user),
    rawEditRule ? await editorTeams(user.id, rawEditRule, realUserId(user)) : [],
  );

  // Etapa del deal: arriba de las pestañas, a la vista en todas.
  const stagePanel = (
    <section className="record-stage" aria-label={t('deals.form.stage')}>
      <DealStagePanel
        dealId={deal.id}
        stages={stages.map((s) => ({ id: s.id, name: s.name, is_won: s.is_won, is_lost: s.is_lost }))}
        currentStageId={deal.stage_id}
        rules={isWorkspaceAdmin(user) ? null : pipelineRulesOf(pipeline)}
        editRule={viewerEditRule}
        me={realUserId(user)}
        readOnly={!writeAccess.edit}
      />
      {approvalItem && <ApprovalBanner approval={approvalItem} me={realUserId(user)} />}
      {(deal.closed_at || deal.lost_reason) && (
        <p className="record-stage-note">
          {deal.closed_at && (
            <span>
              {t('deals.detail.closedAt')}: {fmtDate(deal.closed_at)}
            </span>
          )}
          {deal.lost_reason && (
            <span>
              {t('deals.detail.lostReason')}: {deal.lost_reason}
            </span>
          )}
        </p>
      )}
    </section>
  );

  // La ficha carga todo de una vez: las tres columnas están a la vista juntas.
  const contactScope = scopeAnd('crm_contacts', scope);
  const companyScope = scopeAnd('crm_companies', scope);
  // Tareas de chats de Lines que la persona no ve: sin su texto.
  const chatReader = await sessionChatReader(user, locale);
  const [
    timelinePage,
    emailTemplates,
    emailSettings,
    nextTaskRaw,
    aiAvailable,
    aiSummaryRaw,
    aiScoreRaw,
    recordFilesRaw,
    fieldAccess,
    lineSummary,
    activeProducts,
    dealQuotes,
    contactRows,
    allCompanies,
    recordLayout,
  ] = await Promise.all([
    buildRecordTimeline(user, { kind: 'deal', id }, { ownerScope: scope, chatReader }),
    listEmailTemplates(user.id),
    getEmailSettings(user.id),
    nextTaskFor(user.id, { dealId: id, chatReader }),
    crmAiAvailable(),
    getRecordSummary(user.id, 'deal', deal.id, scope),
    getDealScore(user.id, deal.id, scope),
    listRecordFiles(user.id, 'deal', deal.id),
    fieldAccessFor(sessionFieldViewer(user), 'deals'),
    listLineItems(user.id, id),
    // Con la carpeta de cada producto: el selector de line items los agrupa por carpeta.
    Promise.all([listProducts(user.id, { active: true, pageSize: 200 }), listProductFolders(user.id)]).then(([p, folders]) => {
      const names = new Map(folders.map((f) => [f.id, f.name]));
      return { ...p, rows: p.rows.map((r) => ({ ...r, folder_name: (r.folder_id && names.get(r.folder_id)) || null })) };
    }),
    listQuotes(user.id, { dealId: id, pageSize: 50 }),
    getDb()
      .prepare(
        `SELECT id, first_name, last_name, email FROM crm_contacts
         WHERE user_id = ?${contactScope.sql} ORDER BY created_at DESC LIMIT 200`,
      )
      .all(user.id, ...contactScope.args) as Promise<
      Array<{ id: string; first_name: string; last_name: string; email: string }>
    >,
    getDb()
      .prepare(
        `SELECT id, name, domain FROM crm_companies WHERE user_id = ?${companyScope.sql} ORDER BY name ASC LIMIT 200`,
      )
      .all(user.id, ...companyScope.args) as Promise<Array<{ id: string; name: string; domain: string }>>,
    // La ficha que arma el admin (Ajustes › Datos › Ficha de registro): la de su equipo o la de por defecto.
    resolveRecordLayout(sessionFieldViewer(user), 'deals'),
  ]);
  // Con alcance restringido (ver la ficha de contacto): próxima tarea, resumen y score de IA
  // solo si corresponden a lo que la persona ve. Los emails salen solo de los contactos del deal que
  // la persona ve (lib/crm-timeline.ts visibleEmailContacts).
  const nextTask = nextTaskRaw && (!scope || (await canSeeActivity(user.id, nextTaskRaw.id, scope))) ? nextTaskRaw : null;
  const aiSummary = scope && aiSummaryRaw?.stale ? null : aiSummaryRaw;
  const aiScore = scope && aiScoreRaw?.stale ? null : aiScoreRaw;
  const timeline = timelinePage.items;
  const recordFiles = recordFilesRaw.map(toView);
  const realPerson = user.actingUser ?? user;
  const associatedContactIds = new Set(contacts.map((c) => c.id));

  // Sin `?tab=` abre la primera pestaña del medio de la vista.
  const tab = parseLayoutTab(searchParams.tab, recordLayout.tabs[0], recordLayout.customTabs.map((x) => x.id));

  // ---------- Izquierda: propiedades, editables en línea ----------
  const customFieldDefs = fieldAccess.visible;
  const custom = parseCustom(redactCustomJson(deal.custom, fieldAccess.hidden));
  // Lógica condicional: reglas de propiedades que la persona ve (lib/crm-property-conditions.ts).
  const conditions = await conditionsForViewer(sessionFieldViewer(user), 'deals', { visibleNames: new Set(customFieldDefs.map((d) => d.name)) });
  const customFields = customPropFields(customFieldDefs, custom, {
    yes: t('common.yes'),
    no: t('common.no'),
    locale,
    owners: ownerOptions,
    timeZone: await getUserTimeZone(),
    calculated: t('calcProps.readOnlyNote'),
  });
  const fields: PropField[] = lockFields(writeAccess.edit, t('recordAccess.readOnlyNote'), [
    { key: 'name', label: t('deals.form.name'), type: 'text', value: deal.name },
    {
      key: 'amount',
      label: t('deals.form.amount'),
      type: 'number',
      value: String(deal.amount),
      display: fmtAmount(deal.amount, deal.currency),
    },
    { key: 'currency', label: t('deals.form.currency'), type: 'text', value: deal.currency },
    {
      key: 'closeDate',
      label: t('deals.form.closeDate'),
      type: 'date',
      value: deal.close_date ?? '',
      display: closeDateLabel || undefined,
      nullOption: true,
    },
    {
      key: 'priority',
      label: t('deals.form.priority'),
      type: 'select',
      value: deal.priority,
      options: crmOpts.choices('priority', deal.priority || null),
    },
    {
      key: 'source',
      label: t('deals.form.source'),
      type: 'select',
      value: deal.source,
      // La API no acepta source vacío: solo se muestra '—' si ya está vacío (no-op).
      options: [
        ...(deal.source === '' ? [{ value: '', label: '—' }] : []),
        ...crmOpts.choices('source', deal.source || null),
      ],
    },
    { key: 'description', label: t('deals.form.description'), type: 'text', value: deal.description },
    {
      key: 'dealType',
      label: t('deals.form.dealType'),
      type: 'select',
      value: deal.deal_type ?? '',
      // '' lo deja sin elegir (la API lo acepta).
      options: [{ value: '', label: '—' }, ...crmOpts.choices('dealType', deal.deal_type || null)],
    },
    { key: 'nextStep', label: t('deals.form.nextStep'), type: 'text', value: deal.next_step ?? '' },
    { key: 'wonReason', label: t('deals.form.wonReason'), type: 'text', value: deal.won_reason ?? '' },
    {
      key: 'ownerId',
      label: t('deals.form.owner'),
      type: 'select',
      value: deal.owner_id ?? user.id,
      options: ownerOptions,
    },
    // Record ID (como HubSpot): solo lectura; sirve para actualizar el registro desde un CSV.
    { key: 'recordId', label: t('recordId.label'), type: 'text', value: deal.id, readOnly: true },
    ...customFields,
  ]);
  // "Acerca de" muestra lo que eligió el admin, en su orden; lo de fábrica que sale de ahí queda en
  // "Otras propiedades" y cada sección pierde lo que ya está en "Acerca de".
  const restSections: Array<PropSection & { id: string }> = [
    { id: 'ownership', title: t('deals.detail.ownershipSection'), keys: ['ownerId', 'recordId'] },
    // Una tarjeta por grupo de propiedades (Ajustes › Datos); las sin grupo, en la de siempre.
    ...customFieldSections(customFieldDefs, customFields, t('deals.detail.customFieldsSection')),
  ];
  const sections = recordPropertySections('deals', recordLayout.about, restSections, {
    about: t('deals.detail.aboutSection'),
    more: t('recordLayout.moreSection'),
  });
  const fieldByKey = new Map(fields.map((f) => [f.key, f]));
  const cards: Record<string, ReactNode[]> = {};
  const put = (card: string, node: ReactNode) => (cards[card] ??= []).push(node);
  for (const s of sectionsWithVisibleFields(sections, conditions, custom)) {
    put(
      sectionCard(s.id),
      <RecordCard key={s.id} id={`deal.${s.id}`} label={s.title} tour={s.id === 'about' ? 'crm-record-about' : undefined}>
        <PropertiesPanel
          endpoint={`/api/crm/deals/${deal.id}`}
          fields={
            s.id === 'about'
              ? s.keys.map((k) => fieldByKey.get(k)).filter((f): f is PropField => !!f)
              : fields.filter((f) => s.keys.includes(f.key))
          }
          custom={custom}
          conditions={conditions}
        />
      </RecordCard>,
    );
  }

  // ---------- Medio: Resumen y Actividad ----------
  const nextTaskBanner = (
    <NextTaskBanner
      task={nextTask ? { id: nextTask.id, subject: nextTask.subject, due_at: nextTask.due_at } : null}
      locale={locale}
    />
  );
  // Productos y cotizaciones van en el medio: sus tablas no entran en una columna lateral.
  // Las tarjetas del Resumen, en el orden y con las ocultas de la vista del admin.
  const overviewCards: RecordCardNodes = {
    highlights: (
      <section className="rec-overview-block" data-testid="record-highlights">
        <h2 className="rec-overview-title">{t('record.highlights')}</h2>
        <dl className="record-facts">
          <div>
            <dt>{t('deals.form.amount')}</dt>
            <dd className="num">{fmtAmount(deal.amount, deal.currency)}</dd>
          </div>
          <div>
            <dt>{t('deals.form.closeDate')}</dt>
            <dd>{closeDateLabel || '—'}</dd>
          </div>
          <div>
            <dt>{t('deals.form.owner')}</dt>
            <dd>{ownerLabel}</dd>
          </div>
          <div>
            <dt>{t('deals.form.priority')}</dt>
            <dd>{priorityLabel}</dd>
          </div>
          <ActivityDateFacts record={pickActivityDates(deal)}locale={locale} />
        </dl>
      </section>
    ),
    lineItems: (
      <section className="rec-overview-block" id="line-items">
        <h2 className="rec-overview-title">
          {t('lineItems.title')}
          {lineSummary && lineSummary.items.length > 0 && (
            <span className="rec-card-count num">{lineSummary.items.length}</span>
          )}
        </h2>
        <LineItemsPanel
          dealId={deal.id}
          currency={deal.currency}
          locale={locale}
          items={(lineSummary?.items ?? []).map((i) => ({
            id: i.id,
            product_id: i.product_id,
            name: i.name,
            sku: i.sku,
            quantity: i.quantity,
            unit_price: i.unit_price,
            discount_pct: i.discount_pct,
            discount_amount: i.discount_amount ?? 0,
            term_months: i.term_months ?? null,
            tax_pct: i.tax_pct,
            unit_cost: i.unit_cost,
            recurring: i.recurring,
            net: i.net,
            total: i.total,
            updated_at: i.updated_at,
          }))}
          totals={lineSummary?.totals ?? { subtotal: 0, discount: 0, net: 0, tax: 0, total: 0 }}
          margin={lineSummary?.margin ?? null}
          amountOverride={!!deal.amount_override}
          dealAmount={deal.amount}
          products={activeProducts.rows.map((p) => ({
            id: p.id,
            name: p.name,
            // Con precio cargado en la moneda del deal, el selector muestra ese (el que va a usar la línea).
            price: productPriceIn(p, deal.currency) ?? p.price,
            currency: productPriceIn(p, deal.currency) === null ? p.currency : deal.currency,
            recurring: p.recurring,
            folder: p.folder_name,
          }))}
        />
      </section>
    ),
    quotes: (
      <section className="rec-overview-block" id="quotes">
        <h2 className="rec-overview-title">
          {t('quotes.title')}
          {dealQuotes.total > 0 && <span className="rec-card-count num">{dealQuotes.total}</span>}
        </h2>
        <DealQuotesPanel
          dealId={deal.id}
          dealName={deal.name}
          locale={locale}
          hasLineItems={(lineSummary?.items.length ?? 0) > 0}
          quotes={dealQuotes.rows.map((q) => ({
            id: q.id,
            number: q.number,
            status: q.status,
            total: q.total,
            currency: q.currency,
            title: q.title,
          }))}
          sender={{
            name: realPerson.name ?? '',
            email: realPerson.email,
            company: user.team?.name ?? '',
          }}
        />
      </section>
    ),
    communications: (
      <RecordRecentCommunications
        items={recentCommunications(timeline)}
        locale={locale}
        title={t('record.recentCommunications')}
        emptyLabel={t('record.noCommunications')}
        moreLabel={t('record.seeAllActivity')}
        moreHref={layoutTabHref(base, 'activity')}
        typeLabels={activityTypeLabels}
      />
    ),
    summaryContacts: (
      <RecordAssociationSummary
        testId="record-summary-contacts"
        title={t('deals.detail.contacts')}
        rows={contacts.map((c) => ({ id: c.id, name: contactName(c), href: `/app/crm/contacts/${c.id}`, meta: c.email || undefined }))}
        emptyLabel={t('deals.detail.noContacts')}
        moreLabel={t('record.moreCount', { count: Math.max(contacts.length - 5, 0) })}
      />
    ),
    summaryCompanies: (
      <RecordAssociationSummary
        testId="record-summary-companies"
        title={t('deals.detail.companies')}
        rows={dealCompanies.map((c) => ({ id: c.id, name: c.name, href: `/app/crm/companies/${c.id}`, meta: c.domain || undefined }))}
        emptyLabel={t('deals.detail.noCompany')}
        moreLabel={t('record.moreCount', { count: Math.max(dealCompanies.length - 5, 0) })}
      />
    ),
  };
  const overview = (
    <>
      {nextTaskBanner}
      {placeRecordCards(recordLayout.overview, overviewCards)}
    </>
  );

  const activity = (
    <>
      {nextTaskBanner}
      <Timeline
        recordType="deal"
        recordId={deal.id}
        items={timeline}
        hasMore={timelinePage.hasMore}
        paging={{ nextOffset: timelinePage.nextOffset, nextEmailOffset: timelinePage.nextEmailOffset, totals: timelinePage.totals }}
        currentPersonId={user.actingUser?.id ?? user.id}
        changeLabels={{ fields: historyFields, values: historyValues }}
        emptyLabel={t('deals.detail.emptyTimeline')}
        mentionables={teamMembers.map((m) => ({ id: m.user_id, name: m.name, email: m.email }))}
        locale={locale}
        defaultEmail={primaryContact?.email ?? ''}
        compose={compose}
        emailTools={{
          templates: emailTemplates.map((x) => ({
            id: x.id,
            kind: x.kind,
            name: x.name,
            subject: x.subject,
            body: x.body,
            bodyFormat: x.body_format === 'md' ? ('md' as const) : ('text' as const),
          })),
          aiEnabled: aiEnabled(),
          trackingDefault: emailSettings.trackingEnabled,
          contactId: primaryContact?.id,
          dealId: deal.id,
        }}
      />
    </>
  );

  // ---------- Derecha: asociaciones ----------
  // La persona ya ve el deal (notFound arriba si no): sus inscripciones en workflows.
  const workflowEnrollments = await listRecordEnrollments(user.id, 'deal', deal.id, 20, sessionFieldViewer(user));

  const rightCards: RecordCardNodes = {
    ai: (
      <RecordCard id="deal.ai" label={t('ai.summary.title')} bare>
        <AiSummaryCard entity="deal" id={deal.id} locale={locale} initial={aiSummary} available={aiAvailable} />
      </RecordCard>
    ),
    insight: (
      <RecordCard id="deal.insight" label={t('ai.score.title')} bare>
        <DealInsightCard dealId={deal.id} locale={locale} initial={aiScore} available={aiAvailable} closed={!!(detail.stage?.is_won || detail.stage?.is_lost)} />
      </RecordCard>
    ),
    contacts: (
      <RecordCard
        id="deal.contacts"
        label={t('deals.detail.contacts')}
        count={contacts.length}
        addLabel={t('record.cards.add')}
        addAlways
      >
        <AssociationPanel
          searchType="contact"
          records={contacts.map((c) => ({
            id: c.id,
            name: contactName(c),
            href: `/app/crm/contacts/${c.id}`,
            meta: c.email || undefined,
            labels: assocLabelsOf(c.assoc_label, c.assoc_labels),
          }))}
          onSetLabel={contactLabelOptions.length ? setDealContactLabel.bind(null, deal.id) : undefined}
          labelOptions={contactLabelOptions.length ? contactLabelOptions : undefined}
          options={contactRows
            .filter((c) => !associatedContactIds.has(c.id))
            .map((c) => ({ id: c.id, value: contactName(c) }))}
          onAssociate={associateContactToDeal.bind(null, deal.id)}
          onRemove={removeContactFromDeal.bind(null, deal.id)}
          addLabel={t('assoc.pickContact')}
          emptyLabel={t('deals.detail.noContacts')}
        />
      </RecordCard>
    ),
    companies: (
      <RecordCard
        id="deal.companies"
        label={t('deals.detail.companies')}
        count={dealCompanies.length}
        addLabel={t('record.cards.add')}
        addAlways
      >
        <AssociationPanel
          searchType="company"
          records={dealCompanies.map((c) => ({
            id: c.id,
            name: c.name,
            href: `/app/crm/companies/${c.id}`,
            meta: c.domain || undefined,
            primary: !!c.is_primary,
            labels: assocLabelsOf(c.assoc_label, c.assoc_labels),
          }))}
          onSetLabel={companyLabelOptions.length ? setDealCompanyLabel.bind(null, deal.id) : undefined}
          labelOptions={companyLabelOptions.length ? companyLabelOptions : undefined}
          options={allCompanies
            .filter((c) => !dealCompanies.some((dc) => dc.id === c.id))
            .map((c) => ({ id: c.id, value: c.name }))}
          onAssociate={associateCompanyToDeal.bind(null, deal.id)}
          onRemove={removeCompanyFromDealByDeal.bind(null, deal.id)}
          onSetPrimary={setDealCompanyPrimary.bind(null, deal.id)}
          addLabel={t('assoc.pickCompany')}
          emptyLabel={t('deals.detail.noCompany')}
        />
      </RecordCard>
    ),
    splits: (
      <RecordCard id="deal.splits" label={t('splits.title')} bare>
        <DealSplitsPanel
          key={splits.map((s) => `${s.ownerId}:${s.percent}`).join(',')}
          dealId={deal.id}
          ownerId={deal.owner_id ?? user.id}
          amount={deal.amount}
          currency={deal.currency}
          locale={locale}
          people={ownerOptions}
          splits={splits}
        />
      </RecordCard>
    ),
    files: (
      <RecordCard id="deal.files" label={t('files.title')} count={recordFiles.length}>
        <FilesPanel endpoint={`/api/crm/deals/${deal.id}/files`} files={recordFiles} />
      </RecordCard>
    ),
    tickets: (
      <RecordCard id="deal.tickets" label={t('tickets.title')} bare>
        <RelatedTickets
          workspaceId={user.id}
          dealId={deal.id}
          scope={scope}
          locale={locale}
          owners={ownerOptions}
          defaultOwner={realUserId(user)}
        />
      </RecordCard>
    ),
    objects: <RelatedObjectRecords workspaceId={user.id} entity="deal" entityId={deal.id} scope={scope} locale={locale} />,
    workflows: (
      <RecordCard id="deal.workflows" label={t('workflows.recordCard.title')} count={workflowEnrollments.length}>
        <RecordWorkflows enrollments={workflowEnrollments} canEdit={isWorkspaceAdmin(user)} />
      </RecordCard>
    ),
  };

  // Cada tarjeta en la columna y el orden de la vista; las ocultas no se dibujan.
  // Tarjetas armadas por el admin: de propiedades y de reportes propios filtrados a este negocio.
  const ownCards = customCardNodes(recordLayout, {
    prefix: 'deal',
    endpoint: `/api/crm/deals/${deal.id}`,
    record: { entity: 'deals', id: deal.id },
    fieldByKey,
    custom,
    conditions,
    reports: await recordReportCards(user, placedCustomCards(recordLayout), { object: 'deal', id: deal.id }, scope),
    locale,
    baseCurrency: currencyCtx.base,
    emptyLabel: t('recordLayout.customCardEmpty'),
  });
  Object.assign(rightCards, ownCards);

  const allCards: RecordCardNodes = { ...cards, ...rightCards };

  return (
    <RecordColumns
      tab={tab}
      base={base}
      back={{ href: '/app/crm/deals', label: t('record.back.deals') }}
      actions={actions}
      identity={
        <RecordIdentity
          name={deal.name}
          avatar={null}
          quick={COMPOSE_TYPES}
          keyLine={
            <>
              <span className="record-amount num">{fmtAmount(deal.amount, deal.currency)}</span>
              {baseAmount !== null && (
                <span className="num" title={t('currency.convertedHint', { base: currencyCtx.base })}>
                  ≈ {formatMoney(baseAmount, currencyCtx.base, locale)}
                </span>
              )}
              <span className={`dot-label prio-${deal.priority}`}>{priorityLabel}</span>
              {pipeline && <span>{pipeline.name}</span>}
              {company && (
                <Link href={`/app/crm/companies/${company.id}`} className="record-meta-link">
                  {company.name}
                </Link>
              )}
            </>
          }
          tags={
            <RecordTags
              entity="deal"
              recordId={deal.id}
              tags={recordTags.get(deal.id) ?? []}
              allTags={allTags.map((x) => ({ id: x.id, name: x.name, color: x.color }))}
            />
          }
        />
      }
      about={placeRecordCards(recordLayout.left, allCards)}
      aboutLabel={t('record.layoutTabs.properties')}
      lead={stagePanel}
      overview={overview}
      activity={activity}
      right={placeRecordCards(recordLayout.right, allCards)}
      rightLabel={t('record.layoutTabs.related')}
      middleTabs={recordLayout.tabs}
      // Pestañas propias de la vista: tarjetas del Resumen y de la columna derecha, en su orden.
      customTabs={customTabPanels(recordLayout.customTabs, { ...overviewCards, ...rightCards }, t('recordLayout.customTabEmpty'))}
    />
  );
}
