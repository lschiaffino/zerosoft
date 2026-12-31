import type { ReactNode } from 'react';
import { recordWriteAccess, sessionViewer } from '@/lib/crm-record-access';
import { lockFields } from '@/lib/crm-record-access-shared';
import { notFound } from 'next/navigation';
import { getUserTimeZone } from '@/lib/user-tz';
import CrmTrackRequests from '@/components/track/triage/CrmTrackRequests';
import RelatedObjectRecords from '@/components/crm/RelatedObjectRecords';
import RelatedLeads from '@/components/crm/RelatedLeads';
import RelatedTickets from '@/components/crm/RelatedTickets';
import { fieldAccessFor, hiddenFieldsFor, redactCustomJson, sessionFieldViewer } from '@/lib/crm-field-perms';
import ActivityDateFacts from '@/components/crm/ActivityDateFacts';
import { pickActivityDates } from '@/lib/crm-activity-dates';
import { Link } from '@/i18n/navigation';
import { isWorkspaceAdmin, realUserId, requireUser } from '@/lib/session';
import { userCanUseApp, workspaceTeamId } from '@/lib/workspace';
import { canSeeActivity, canSeeOwner, ownerScopeSql, scopeContactDetail, sessionScope } from '@/lib/crm-visibility';
import { sessionChatReader } from '@/lib/crm-chat-privacy';
import { scoreTier } from '@/lib/crm-scoring-schema';
import { contactScores, listScores } from '@/lib/crm-scoring';
import { getDb } from '@/lib/db';
import { optionHelpersFor } from '@/lib/crm-property-options';
import {
  getContact,
  listCompanies,
  listPipelinesWithStages,
  nextTaskFor,
  parseCustom,
} from '@/lib/crm';
import { customFieldSections, customPropFields, sectionsWithVisibleFields } from '@/components/crm/customPropFields';
import { conditionsForViewer } from '@/lib/crm-property-conditions';
import PropertiesPanel, { type PropField, type PropSection } from '@/components/crm/PropertiesPanel';
import ContactEmailsControl from '@/components/crm/ContactEmailsControl';
import Timeline from '@/components/crm/Timeline';
import { pickAutoAssociations } from '@/components/crm/timelineModel';
import FilesPanel from '@/components/crm/FilesPanel';
import { listRecordFiles, toView } from '@/lib/crm-files';
import AiSummaryCard from '@/components/crm/AiSummaryCard';
import { crmAiAvailable, getRecordSummary } from '@/lib/crm-ai';
import NextTaskBanner from '@/components/crm/NextTaskBanner';
import ContactAddDeal from '@/components/crm/ContactAddDeal';
import AssociationPanel from '@/components/crm/AssociationPanel';
import CompanyQuickCreate from '@/components/crm/CompanyQuickCreate';
import DuplicatesPanel from '@/components/crm/DuplicatesPanel';
import PhoneTouch from '@/components/crm/PhoneTouch';
import PlaybookLauncher from '@/components/crm/PlaybookLauncher';
import {
  associateCompanyToContact,
  removeCompanyFromContact,
  setContactCompanyLabel,
  setContactDealLabel,
  setContactCompanyPrimary,
  associateDealToContact,
  removeDealFromContact,
} from '@/components/crm/associationActions';
import DangerDelete from '@/components/crm/DangerDelete';
import BookMeetingMenu from '@/components/crm/BookMeetingMenu';
import { listEventTypes } from '@/lib/calendar';
import { listMembers } from '@/lib/teams';
import HistoryPanel from '@/components/crm/HistoryPanel';
import SequencePanel from '@/components/crm/SequencePanel';
import { getEmailSettings, listEmailTemplates } from '@/lib/crm-email';
import { buildRecordTimeline } from '@/lib/crm-timeline';
import { listEnrollments, listSequences } from '@/lib/crm-sequences';
import { aiEnabled } from '@/lib/ai';
import { assocLabelOptions, assocLabelSide, assocLabelsOf, listAssociationLabels } from '@/lib/crm-assoc-labels';
import { listTags, tagsForRecords } from '@/lib/crm-tags';
import RecordTags from '@/components/crm/RecordTags';
import CrmGroupsBlock from '@/components/groups/CrmGroupsBlock';
import RecordMoreMenu from '@/components/crm/RecordMoreMenu';
import RecordFollowButton from '@/components/crm/RecordFollowButton';
import { isFollowing } from '@/lib/crm-follows';
import RecordColumns, { RecordAssociationSummary, RecordIdentity, RecordRecentCommunications } from '@/components/crm/RecordColumns';
import PropertySearch from '@/components/crm/PropertySearch';
import RecordCard from '@/components/crm/RecordCard';
import RecordWorkflows from '@/components/crm/RecordWorkflows';
import { listRecordEnrollments } from '@/lib/crm-workflows';
import { COMPOSE_TYPES, layoutTabHref, parseCompose, parseLayoutTab, recentCommunications } from '@/components/crm/recordLayout';
import { formatPhoneDisplay } from '@/lib/crm-calls';
import { maskDetailRefs } from '@/lib/crm-record-scope';
import { crmTranslations } from '@/lib/crm-property-labels';
import { timeZoneOptions } from '@/lib/crm-contact-props';
import { resolveRecordLayout } from '@/lib/crm-record-layout';
import { placedCustomCards, recordPropertySections, sectionCard } from '@/lib/crm-record-layout-shared';
import { customCardNodes, customTabPanels, placeRecordCards, type RecordCardNodes } from '@/components/crm/recordCardPlacement';
import { recordReportCards } from '@/lib/crm-record-report-cards';
import { getCrmSettings } from '@/lib/crm-currency';

export const dynamic = 'force-dynamic';

function money(amount: number, currency: string, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
}

export default async function ContactDetailPage(props: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ locale, id }, searchParams] = await Promise.all([props.params, props.searchParams]);
  const compose = parseCompose(searchParams.compose);

  const user = await requireUser(locale);
  const scope = await sessionScope(user);
  // Con los nombres propios de las propiedades de fábrica del workspace (Ajustes › Datos).
  const t = await crmTranslations(locale, user.id);
  const crmOpts = await optionHelpersFor(user.id, t);
  const rawDetail = await getContact(user.id, id);
  if (!rawDetail || !canSeeOwner(scope, rawDetail.contact.owner_id, user.id)) notFound();
  // Lo ve; editar y borrar dependen de CRM › Ajustes › Acceso (sin permiso: propiedades de solo lectura y sin "Borrar").
  const writeAccess = await recordWriteAccess(sessionViewer(user), 'contact', id);
  const detail = await maskDetailRefs(user.id, 'contact', scopeContactDetail(rawDetail, scope), scope);

  const { contact, company, companies: contactCompanies, deals, lists } = detail;
  const base = `/app/crm/contacts/${contact.id}`;
  const [allTags, recordTags, teamMembers, eventTypes, assocLabels] = await Promise.all([
    listTags(user.id),
    tagsForRecords(user.id, 'contact', [id]),
    workspaceTeamId(user)
      ? listMembers(workspaceTeamId(user)!)
      : Promise.resolve([{ user_id: user.id, email: user.email, name: user.name ?? null, role: 'owner', created_at: '' }]),
    listEventTypes(user.id, { activeOnly: true }),
    listAssociationLabels(user.id),
  ]);
  const companyLabelOptions = assocLabelOptions('contact_company', assocLabels, (k) => t(`enums.contactCompanyLabel.${k}`), assocLabelSide('contact_company', 'company'));
  const dealLabelOptions = assocLabelOptions('deal_contact', assocLabels, (k) => k, assocLabelSide('deal_contact', 'deal'));
  const ownerOptions = teamMembers.map((m) => ({ value: m.user_id, label: m.name ?? m.email }));
  const ownerLabel = ownerOptions.find((o) => o.value === (contact.owner_id ?? user.id))?.label ?? '—';

  const name = `${contact.first_name} ${contact.last_name}`.trim() || contact.email || '—';
  const meetingTypes = eventTypes.map((et) => ({
    slug: et.slug,
    title: et.title,
    durationMin: et.duration_min,
    path: `/book/${user.handle}/${et.slug}`,
  }));

  const historyFields: Record<string, string> = {
    first_name: t('contacts.form.firstName'),
    last_name: t('contacts.form.lastName'),
    email: t('contacts.form.email'),
    additional_emails: t('contacts.form.additionalEmails'),
    phone: t('contacts.form.phone'),
    job_title: t('contacts.form.jobTitle'),
    website: t('contacts.form.website'),
    city: t('contacts.form.city'),
    country: t('contacts.form.country'),
    mobile_phone: t('contacts.form.mobilePhone'),
    street_address: t('contacts.form.streetAddress'),
    state: t('contacts.form.state'),
    postal_code: t('contacts.form.postalCode'),
    time_zone: t('contacts.form.timeZone'),
    linkedin_url: t('contacts.form.linkedinUrl'),
    lifecycle_stage: t('contacts.form.lifecycle'),
    lead_status: t('contacts.form.leadStatus'),
    source: t('contacts.form.source'),
    company_id: t('contacts.form.company'),
    owner_id: t('contacts.form.owner'),
  };
  const historyValues: Record<string, Record<string, string>> = {
    lifecycle_stage: crmOpts.labelMap('lifecycle'),
    lead_status: crmOpts.labelMap('leadStatus'),
    source: crmOpts.labelMap('source'),
  };

  const activityTypeLabels = Object.fromEntries(COMPOSE_TYPES.map((v) => [v, t(`enums.activityType.${v}`)]));

  // Los valores para las condiciones del playbook llegan al cliente: sin los campos ocultos.
  const playbookCustom = parseCustom(redactCustomJson(contact.custom, await hiddenFieldsFor(sessionFieldViewer(user), 'contacts')));

  // Seguir el registro (avisos de su actividad): el owner lo sigue por defecto.
  const followed = await isFollowing(user.id, realUserId(user), { entity: 'contact', id: contact.id });
  const actions = (
    <>
      <RecordFollowButton entity="contact" id={contact.id} initial={followed} />
      {contact.phone && <PhoneTouch phone={contact.phone} contactId={contact.id} name={name} />}
      <PlaybookLauncher
        entity="contact"
        entityId={contact.id}
        values={{
          jobTitle: contact.job_title,
          lifecycleStage: contact.lifecycle_stage,
          leadStatus: contact.lead_status,
          phone: contact.phone,
          city: contact.city,
          country: contact.country,
          website: contact.website,
          ...Object.fromEntries(Object.entries(playbookCustom).map(([k, v]) => [`custom.${k}`, Array.isArray(v) ? v.join(', ') : String(v ?? '')])),
        }}
      />
      {userCanUseApp(user, 'sign') && user.role !== 'guest' && (
        <Link className="btn btn-outline btn-sm" href={`/app/sign/new?crm=contact:${contact.id}`}>
          {t('record.sendForSignature')}
        </Link>
      )}
      <BookMeetingMenu
        eventTypes={meetingTypes}
        name={`${contact.first_name} ${contact.last_name}`.trim() || undefined}
        email={contact.email || undefined}
        locale={locale}
      />
      <RecordMoreMenu
        items={[
          {
            key: 'duplicates',
            label: t('record.more.duplicates'),
            title: t('contacts.detail.duplicates'),
            content: <DuplicatesPanel contactId={contact.id} />,
          },
          {
            key: 'history',
            label: t('record.more.history'),
            title: t('history.title'),
            content: (
              <HistoryPanel
                entity="contact"
                entityId={contact.id}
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
          ...(writeAccess.delete
            ? [
              {
                key: 'delete',
                label: t('record.more.deleteContact'),
                title: t('contacts.detail.deleteTitle'),
                tone: 'danger' as const,
                content: (
                  <DangerDelete
                    bare
                    endpoint={`/api/crm/contacts/${contact.id}`}
                    confirmToken={contact.email || name}
                    redirectTo="/app/crm/contacts"
                    title={t('contacts.detail.deleteTitle')}
                    desc={t('contacts.detail.deleteDesc')}
                    buttonLabel={t('contacts.detail.deleteButton')}
                    confirmLabel={t('record.confirmType', { token: contact.email || name })}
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

  // La ficha carga todo de una vez: las tres columnas están a la vista juntas.
  const dealScope = ownerScopeSql('d', scope);
  // Tareas de chats de Lines que la persona no ve: sin su texto.
  const chatReader = await sessionChatReader(user, locale);
  const [
    scores,
    timelinePage,
    emailTemplates,
    emailSettings,
    nextTaskRaw,
    companiesPage,
    fieldAccess,
    scoreViews,
    allDeals,
    enrollments,
    sequences,
    pipelines,
    aiAvailable,
    aiSummaryRaw,
    recordFilesRaw,
    recordLayout,
  ] = await Promise.all([
    listScores(user.id),
    buildRecordTimeline(user, { kind: 'contact', id }, { ownerScope: scope, chatReader }),
    listEmailTemplates(user.id),
    getEmailSettings(user.id),
    nextTaskFor(user.id, { contactId: id, chatReader }),
    listCompanies(user.id, { pageSize: 100, sort: 'name', ownerScope: scope }),
    fieldAccessFor(sessionFieldViewer(user), 'contacts'),
    contactScores(user.id, contact, undefined, sessionFieldViewer(user)),
    getDb()
      .prepare(
        `SELECT d.id, d.name FROM crm_deals d WHERE d.user_id = ?${dealScope.sql ? ` AND ${dealScope.sql}` : ''}
         ORDER BY d.created_at DESC LIMIT 200`,
      )
      .all(user.id, ...dealScope.args) as Promise<Array<{ id: string; name: string }>>,
    listEnrollments(user.id, { contactId: id, limit: 20 }),
    listSequences(user.id),
    listPipelinesWithStages(user.id, scope),
    crmAiAvailable(),
    getRecordSummary(user.id, 'contact', contact.id, scope),
    listRecordFiles(user.id, 'contact', contact.id),
    // La ficha que arma el admin (Ajustes › Datos › Ficha de registro): la de su equipo o la de por defecto.
    resolveRecordLayout(sessionFieldViewer(user), 'contacts'),
  ]);
  // Con alcance restringido: la próxima tarea solo si la persona puede ver esa actividad, y el
  // resumen de IA guardado solo si se generó con lo mismo que ella ve (mismo hash de contexto);
  // uno generado por alguien que ve más no se le muestra.
  const nextTask = nextTaskRaw && (!scope || (await canSeeActivity(user.id, nextTaskRaw.id, scope))) ? nextTaskRaw : null;
  const aiSummary = scope && aiSummaryRaw?.stale ? null : aiSummaryRaw;
  const primaryScore = scores.find((x) => x.isPrimary);
  // El total y el tramo que ve la persona: sin los puntos de reglas sobre sus campos ocultos (contactScores).
  const primaryView = scoreViews.find((x) => x.isPrimary);
  const primaryValue = primaryView?.score ?? contact.score ?? 0;
  const primaryTier = primaryScore ? scoreTier(primaryValue, primaryScore.thresholds) : null;
  const timelineItems = timelinePage.items;
  const recordFiles = recordFilesRaw.map(toView);
  const companies = companiesPage.rows;

  // Sin `?tab=` abre la primera pestaña del medio de la vista.
  const tab = parseLayoutTab(searchParams.tab, recordLayout.tabs[0], recordLayout.customTabs.map((x) => x.id));

  // ---------- Izquierda: propiedades, editables en línea ----------
  const customFieldDefs = fieldAccess.visible;
  const custom = parseCustom(redactCustomJson(contact.custom, fieldAccess.hidden));
  // Lógica condicional: reglas de propiedades que la persona ve (lib/crm-property-conditions.ts).
  const conditions = await conditionsForViewer(sessionFieldViewer(user), 'contacts', { visibleNames: new Set(customFieldDefs.map((d) => d.name)) });
  const customFields = customPropFields(customFieldDefs, custom, {
    yes: t('common.yes'),
    no: t('common.no'),
    locale,
    owners: ownerOptions,
    timeZone: await getUserTimeZone(),
    calculated: t('calcProps.readOnlyNote'),
  });
  const fields: PropField[] = lockFields(writeAccess.edit, t('recordAccess.readOnlyNote'), [
    { key: 'firstName', label: t('contacts.form.firstName'), type: 'text', value: contact.first_name },
    { key: 'lastName', label: t('contacts.form.lastName'), type: 'text', value: contact.last_name },
    {
      key: 'email',
      label: t('contacts.form.email'),
      type: 'text',
      value: contact.email,
      href: contact.email ? `mailto:${contact.email}` : undefined,
      // Como en HubSpot: el principal y "+N" con los adicionales (agregar, quitar, pasar a principal).
      extra: <ContactEmailsControl endpoint={`/api/crm/contacts/${contact.id}`} primary={contact.email} additional={detail.additionalEmails} />,
    },
    { key: 'phone', label: t('contacts.form.phone'), type: 'text', value: contact.phone, display: formatPhoneDisplay(contact.phone) },
    { key: 'jobTitle', label: t('contacts.form.jobTitle'), type: 'text', value: contact.job_title },
    { key: 'website', label: t('contacts.form.website'), type: 'text', value: contact.website },
    {
      key: 'mobilePhone',
      label: t('contacts.form.mobilePhone'),
      type: 'text',
      inputType: 'tel',
      value: contact.mobile_phone ?? '',
      display: formatPhoneDisplay(contact.mobile_phone ?? ''),
    },
    {
      key: 'linkedinUrl',
      label: t('contacts.form.linkedinUrl'),
      type: 'text',
      inputType: 'url',
      value: contact.linkedin_url ?? '',
      href: /^https?:\/\//i.test(contact.linkedin_url ?? '') ? contact.linkedin_url : undefined,
    },
    {
      key: 'timeZone',
      label: t('contacts.form.timeZone'),
      type: 'select',
      value: contact.time_zone ?? '',
      options: timeZoneOptions(contact.time_zone ?? ''),
    },
    { key: 'streetAddress', label: t('contacts.form.streetAddress'), type: 'text', value: contact.street_address ?? '' },
    { key: 'city', label: t('contacts.form.city'), type: 'text', value: contact.city },
    { key: 'state', label: t('contacts.form.state'), type: 'text', value: contact.state ?? '' },
    { key: 'postalCode', label: t('contacts.form.postalCode'), type: 'text', value: contact.postal_code ?? '' },
    { key: 'country', label: t('contacts.form.country'), type: 'text', value: contact.country },
    {
      key: 'lifecycleStage',
      label: t('contacts.form.lifecycle'),
      type: 'select',
      value: contact.lifecycle_stage,
      options: crmOpts.choices('lifecycle', contact.lifecycle_stage),
    },
    {
      key: 'leadStatus',
      label: t('contacts.form.leadStatus'),
      type: 'select',
      value: contact.lead_status,
      options: crmOpts.choices('leadStatus', contact.lead_status),
    },
    {
      key: 'source',
      label: t('contacts.form.source'),
      type: 'select',
      value: contact.source,
      // La API no acepta source vacío: solo se muestra '—' si ya está vacío (no-op).
      options: [
        ...(contact.source === '' ? [{ value: '', label: '—' }] : []),
        ...crmOpts.choices('source', contact.source || null),
      ],
    },
    // `company` ya pasó por el alcance de la persona. Si la empresa principal existe pero no se
    // le muestra, la propiedad dice "Registro privado" y no tiene selector: no ve cuál es ni puede pisarla.
    // Si es visible pero no entró en las 100 primeras del selector, se suma para leer su nombre.
    (contact.company_id || (contact as { company_private?: boolean }).company_private) && !company
      ? {
          key: 'companyId',
          label: t('contacts.form.company'),
          type: 'select',
          value: 'private',
          options: [{ value: 'private', label: t('common.privateRecord') }],
          readOnly: true,
        }
      : {
          key: 'companyId',
          label: t('contacts.form.company'),
          type: 'select',
          value: company ? company.id : '',
          options: [
            ...(company && !companies.some((c) => c.id === company.id) ? [{ value: company.id, label: company.name }] : []),
            ...companies.map((c) => ({ value: c.id, label: c.name })),
          ],
          nullOption: true,
        },
    {
      key: 'ownerId',
      label: t('contacts.form.owner'),
      type: 'select',
      value: contact.owner_id ?? user.id,
      options: ownerOptions,
    },
    // Record ID (como HubSpot): solo lectura; sirve para actualizar el registro desde un CSV.
    { key: 'recordId', label: t('recordId.label'), type: 'text', value: contact.id, readOnly: true },
    ...customFields,
  ]);
  // "Acerca de" muestra lo que eligió el admin, en su orden; lo de fábrica que sale de ahí queda en
  // "Otras propiedades" y cada sección pierde lo que ya está en "Acerca de".
  const restSections: Array<PropSection & { id: string }> = [
    { id: 'address', title: t('contacts.detail.addressSection'), keys: ['streetAddress', 'city', 'state', 'postalCode', 'country'] },
    { id: 'lifecycle', title: t('contacts.detail.lifecycleSection'), keys: ['lifecycleStage', 'leadStatus', 'source'] },
    { id: 'ownership', title: t('contacts.detail.ownershipSection'), keys: ['ownerId', 'companyId', 'recordId'] },
    // Una tarjeta por grupo de propiedades (Ajustes › Datos); las sin grupo, en la de siempre.
    ...customFieldSections(customFieldDefs, customFields, t('contacts.detail.customFieldsSection')),
  ];
  const sections = recordPropertySections('contacts', recordLayout.about, restSections, {
    about: t('contacts.detail.aboutSection'),
    more: t('recordLayout.moreSection'),
  });
  const fieldByKey = new Map(fields.map((f) => [f.key, f]));
  const cards: Record<string, ReactNode[]> = {};
  const put = (card: string, node: ReactNode) => (cards[card] ??= []).push(node);

  for (const s of sectionsWithVisibleFields(sections, conditions, custom)) {
    put(
      sectionCard(s.id),
      <RecordCard key={s.id} id={`contact.${s.id}`} label={s.title} tour={s.id === 'about' ? 'crm-record-about' : undefined}>
        <PropertiesPanel
          endpoint={`/api/crm/contacts/${contact.id}`}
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
  for (const sv of scoreViews) {
    put(
      'scores',
      <RecordCard
        key={sv.scoreId}
        id={sv.isPrimary ? 'contact.score' : `contact.score.${sv.scoreId}`}
        label={sv.name}
        className="score-card"
        anchor={sv.isPrimary ? 'score' : `score-${sv.scoreId}`}
        testId="contact-score-card"
        aside={
          <span className="rec-card-aside">
            <span className="num score-card-value">{sv.score}</span>
            {sv.tier && (
              <span className="score-tier" data-testid="score-card-tier">
                {sv.tier}
              </span>
            )}
          </span>
        }
      >
        {sv.breakdown.length === 0 ? (
          <p className="assoc-empty">{t('scoring.noBreakdown')}</p>
        ) : (
          <ul className="score-breakdown">
            {sv.breakdown.map((b) => (
              <li key={b.ruleId}>
                <span className={`num score-points ${b.points >= 0 ? 'pos' : 'neg'}`}>
                  {b.points > 0 ? `+${b.points}` : b.points}
                </span>
                <span className="score-why">{b.name || t('scoring.unnamedRule')}</span>
                {(b.detail || b.decayed) && (
                  <span className="muted score-detail">
                    {b.detail}
                    {b.decayed ? ` · ${t('scoring.decayedNote')}` : ''}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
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
  // Las tarjetas del Resumen, en el orden y con las ocultas de la vista del admin.
  const overviewCards: RecordCardNodes = {
    highlights: (
      <section className="rec-overview-block" data-testid="record-highlights">
        <h2 className="rec-overview-title">{t('record.highlights')}</h2>
        <dl className="record-facts">
          <div>
            <dt>{t('contacts.form.owner')}</dt>
            <dd>{ownerLabel}</dd>
          </div>
          <div>
            <dt>{primaryScore?.name ?? t('scoring.column')}</dt>
            <dd className="num">
              {primaryValue}
              {primaryTier && <span className="score-tier">{primaryTier}</span>}
            </dd>
          </div>
          <ActivityDateFacts record={pickActivityDates(contact)}locale={locale} />
        </dl>
      </section>
    ),
    communications: (
      <RecordRecentCommunications
        items={recentCommunications(timelineItems)}
        locale={locale}
        title={t('record.recentCommunications')}
        emptyLabel={t('record.noCommunications')}
        moreLabel={t('record.seeAllActivity')}
        moreHref={layoutTabHref(base, 'activity')}
        typeLabels={activityTypeLabels}
      />
    ),
    summaryCompanies: (
      <RecordAssociationSummary
        testId="record-summary-companies"
        title={t('contacts.detail.companies')}
        rows={contactCompanies.map((c) => ({ id: c.id, name: c.name, href: `/app/crm/companies/${c.id}`, meta: c.domain || undefined }))}
        emptyLabel={t('contacts.detail.noCompany')}
        moreLabel={t('record.moreCount', { count: Math.max(contactCompanies.length - 5, 0) })}
      />
    ),
    summaryDeals: (
      <RecordAssociationSummary
        testId="record-summary-deals"
        title={t('contacts.detail.deals')}
        rows={deals.map((d) => ({
          id: d.id,
          name: d.name,
          href: `/app/crm/deals/${d.id}`,
          meta: [d.stage_name, money(d.amount, d.currency, locale)].filter(Boolean).join(' · '),
        }))}
        emptyLabel={t('contacts.detail.noDeals')}
        moreLabel={t('record.moreCount', { count: Math.max(deals.length - 5, 0) })}
      />
    ),
  };
  const overview = (
    <>
      {nextTaskBanner}
      {placeRecordCards(recordLayout.overview, overviewCards)}
    </>
  );

  // Como HubSpot: lo que se registra acá también va a la empresa principal y a los cinco deals abiertos más recientes.
  const openStageIds = new Set(pipelines.flatMap((p) => p.stages.filter((st) => !st.is_won && !st.is_lost).map((st) => st.id)));
  const autoAssociations = pickAutoAssociations(company ? { id: company.id, name: company.name } : null, deals, openStageIds);

  const activity = (
    <>
      {nextTaskBanner}
      <Timeline
        recordType="contact"
        recordId={contact.id}
        items={timelineItems}
        hasMore={timelinePage.hasMore}
        paging={{ nextOffset: timelinePage.nextOffset, nextEmailOffset: timelinePage.nextEmailOffset, totals: timelinePage.totals }}
        autoAssociations={autoAssociations}
        currentPersonId={user.actingUser?.id ?? user.id}
        changeLabels={{ fields: historyFields, values: historyValues }}
        emptyLabel={t('contacts.detail.emptyTimeline')}
        mentionables={teamMembers.map((m) => ({ id: m.user_id, name: m.name, email: m.email }))}
        locale={locale}
        defaultEmail={contact.email}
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
          contactId: contact.id,
        }}
      />
    </>
  );

  // ---------- Derecha: asociaciones ----------
  // Pipeline default + primer stage abierto (para crear deals desde el detalle).
  const defaultPipeline = pipelines[0];
  const firstOpenStage =
    defaultPipeline?.stages.find((s) => !s.is_won && !s.is_lost) ?? defaultPipeline?.stages[0];

  // La persona ya ve el contacto (notFound arriba si no): sus inscripciones en workflows.
  const workflowEnrollments = await listRecordEnrollments(user.id, 'contact', contact.id, 20, sessionFieldViewer(user));

  const rightCards: RecordCardNodes = {
    ai: (
      <RecordCard id="contact.ai" label={t('ai.summary.title')} bare>
        <AiSummaryCard entity="contact" id={contact.id} locale={locale} initial={aiSummary} available={aiAvailable} />
      </RecordCard>
    ),
    companies: (
      <RecordCard
        id="contact.companies"
        label={t('contacts.detail.companies')}
        count={contactCompanies.length}
        addLabel={t('record.cards.add')}
        addAlways
      >
        <AssociationPanel
          searchType="company"
          records={contactCompanies.map((c) => ({
            id: c.id,
            name: c.name,
            href: `/app/crm/companies/${c.id}`,
            meta: c.domain || undefined,
            primary: !!c.is_primary,
            labels: assocLabelsOf(c.label, c.labels),
          }))}
          options={companies
            .filter((c) => !contactCompanies.some((cc) => cc.id === c.id))
            .map((c) => ({ id: c.id, value: c.name }))}
          onAssociate={associateCompanyToContact.bind(null, contact.id)}
          onRemove={removeCompanyFromContact.bind(null, contact.id)}
          onSetPrimary={setContactCompanyPrimary.bind(null, contact.id)}
          onSetLabel={setContactCompanyLabel.bind(null, contact.id)}
          labelOptions={companyLabelOptions}
          addLabel={t('contacts.detail.associateCompany')}
          emptyLabel={t('contacts.detail.noCompany')}
          action={<CompanyQuickCreate contactId={contact.id} />}
        />
      </RecordCard>
    ),
    deals: (
      <RecordCard
        id="contact.deals"
        label={t('contacts.detail.deals')}
        count={deals.length}
        addLabel={t('record.cards.add')}
        addAlways
      >
        <AssociationPanel
          searchType="deal"
          records={deals.map((d) => ({
            id: d.id,
            name: d.name,
            href: `/app/crm/deals/${d.id}`,
            meta: [d.stage_name, money(d.amount, d.currency, locale)].filter(Boolean).join(' · '),
            labels: assocLabelsOf(d.assoc_label, d.assoc_labels),
          }))}
          options={allDeals
            .filter((d) => !deals.some((dd) => dd.id === d.id))
            .map((d) => ({ id: d.id, value: d.name }))}
          onAssociate={associateDealToContact.bind(null, contact.id)}
          onRemove={removeDealFromContact.bind(null, contact.id)}
          onSetLabel={dealLabelOptions.length ? setContactDealLabel.bind(null, contact.id) : undefined}
          labelOptions={dealLabelOptions.length ? dealLabelOptions : undefined}
          addLabel={t('assoc.pickDeal')}
          emptyLabel={t('contacts.detail.noDeals')}
          action={
            defaultPipeline && firstOpenStage ? (
              <ContactAddDeal
                pipelineId={defaultPipeline.id}
                stageId={firstOpenStage.id}
                contactId={contact.id}
              />
            ) : undefined
          }
        />
      </RecordCard>
    ),
    files: (
      <RecordCard id="contact.files" label={t('files.title')} count={recordFiles.length}>
        <FilesPanel endpoint={`/api/crm/contacts/${contact.id}/files`} files={recordFiles} />
      </RecordCard>
    ),
    sequences: (
      <RecordCard id="contact.sequences" label={t('sequences.panelTitle')} bare>
        <SequencePanel
          contactId={contact.id}
          sequences={sequences.map((sq) => ({ id: sq.id, name: sq.name }))}
          enrollments={enrollments.map((e) => ({
            id: e.id,
            sequenceId: e.sequence_id,
            sequenceName: e.sequence_name,
            status: e.status,
            exitReason: e.exit_reason,
            step: Math.min(e.current_step + 1, e.step_count),
            stepCount: e.step_count,
          }))}
        />
      </RecordCard>
    ),
    lists: (
      <RecordCard id="contact.lists" label={t('contacts.detail.lists')} count={lists.length}>
        {lists.length === 0 ? (
          <p className="assoc-empty">{t('contacts.detail.noLists')}</p>
        ) : (
          <ul className="assoc-list">
            {lists.map((l) => (
              <li key={l.id} className="assoc-row">
                <span className="assoc-main">
                  <Link href={`/app/crm/lists/${l.id}`} className="assoc-name">
                    {l.name}
                  </Link>
                </span>
              </li>
            ))}
          </ul>
        )}
      </RecordCard>
    ),
    leads: (
      <RecordCard id="contact.leads" label={t('leads.contactLeads')} bare>
        <RelatedLeads
          workspaceId={user.id}
          contactId={contact.id}
          contactName={[contact.first_name, contact.last_name].filter(Boolean).join(' ') || contact.email}
          scope={scope}
          locale={locale}
          owners={ownerOptions}
          defaultOwner={realUserId(user)}
        />
      </RecordCard>
    ),
    tickets: (
      <RecordCard id="contact.tickets" label={t('tickets.title')} bare>
        <RelatedTickets
          workspaceId={user.id}
          contactId={contact.id}
          contactName={[contact.first_name, contact.last_name].filter(Boolean).join(' ') || contact.email}
          scope={scope}
          locale={locale}
          owners={ownerOptions}
          defaultOwner={realUserId(user)}
        />
      </RecordCard>
    ),
    objects: <RelatedObjectRecords workspaceId={user.id} entity="contact" entityId={contact.id} scope={scope} locale={locale} />,
    groups: (
      <RecordCard id="contact.groups" label={t('record.cards.groups')} bare>
        <CrmGroupsBlock ws={user.id} kind="contact" recordId={contact.id} locale={locale} me={user.actingUser?.id ?? user.id} role={user.role} />
      </RecordCard>
    ),
    track: (
      <RecordCard id="contact.track" label={t('record.cards.track')} bare>
        <CrmTrackRequests contactId={contact.id} locale={locale} />
      </RecordCard>
    ),
    workflows: (
      <RecordCard id="contact.workflows" label={t('workflows.recordCard.title')} count={workflowEnrollments.length}>
        <RecordWorkflows enrollments={workflowEnrollments} canEdit={isWorkspaceAdmin(user)} />
      </RecordCard>
    ),
  };

  // Tarjetas armadas por el admin: de propiedades y de reportes propios filtrados a este contacto.
  const ownPlaced = placedCustomCards(recordLayout);
  const ownCards = customCardNodes(recordLayout, {
    prefix: 'contact',
    endpoint: `/api/crm/contacts/${contact.id}`,
    record: { entity: 'contacts', id: contact.id },
    fieldByKey,
    custom,
    conditions,
    reports: await recordReportCards(user, ownPlaced, { object: 'contact', id: contact.id }, scope),
    locale,
    baseCurrency: ownPlaced.some((c) => c.type === 'report') ? (await getCrmSettings(user.id)).baseCurrency : 'USD',
    emptyLabel: t('recordLayout.customCardEmpty'),
  });
  Object.assign(rightCards, ownCards);

  // Cada tarjeta en la columna y el orden de la vista; las ocultas no se dibujan.
  const allCards: RecordCardNodes = { ...cards, ...rightCards };

  return (
    <RecordColumns
      tab={tab}
      base={base}
      back={{ href: '/app/crm/contacts', label: t('record.back.contacts') }}
      actions={actions}
      identity={
        <RecordIdentity
          name={name}
          quick={COMPOSE_TYPES}
          keyLine={
            <>
              {contact.lifecycle_stage && (
                <span className={`dot-label stage-${contact.lifecycle_stage}`}>
                  {crmOpts.label('lifecycle', contact.lifecycle_stage)}
                </span>
              )}
              {contact.lead_status && (
                <span className="dot-label">{crmOpts.label('leadStatus', contact.lead_status)}</span>
              )}
              {contact.job_title && <span>{contact.job_title}</span>}
              {company && (
                <Link href={`/app/crm/companies/${company.id}`} className="record-meta-link">
                  {company.name}
                </Link>
              )}
              {/* Como en HubSpot: el email a mano debajo del nombre. */}
              {contact.email && (
                <a href={`mailto:${contact.email}`} className="record-meta-link" data-testid="record-email" title={contact.email}>
                  {contact.email}
                </a>
              )}
            </>
          }
          tags={
            <RecordTags
              entity="contact"
              recordId={contact.id}
              tags={recordTags.get(contact.id) ?? []}
              allTags={allTags.map((x) => ({ id: x.id, name: x.name, color: x.color }))}
            />
          }
        />
      }
      about={<PropertySearch>{placeRecordCards(recordLayout.left, allCards)}</PropertySearch>}
      aboutLabel={t('record.layoutTabs.properties')}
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
