import type { ReactNode } from 'react';
import { recordWriteAccess, sessionViewer } from '@/lib/crm-record-access';
import { lockFields } from '@/lib/crm-record-access-shared';
import { getTranslations } from 'next-intl/server';
import { getUserTimeZone } from '@/lib/user-tz';
import { notFound } from 'next/navigation';
import { Link } from '@/i18n/navigation';
import { isWorkspaceAdmin, realUserId, requireUser } from '@/lib/session';
import { allowedLeadTargets, createStageIdsFor, editRuleOf, pipelineRulesOf, stageLockedFor } from '@/lib/crm-pipeline-rules';
import { canSeeOwner, scopeAnd, sessionScope } from '@/lib/crm-visibility';
import { sessionChatReader } from '@/lib/crm-chat-privacy';
import { getDb } from '@/lib/db';
import { ensureLeadStages, getLead } from '@/lib/crm-leads';
import { listPipelinesWithStages, listTimeline, parseCustom } from '@/lib/crm';
import { getCrmSettings } from '@/lib/crm-currency';
import { optionHelpersFor } from '@/lib/crm-property-options';
import { fieldAccessFor, redactCustomJson, sessionFieldViewer } from '@/lib/crm-field-perms';
import { ownerOptions } from '@/lib/crm-owners';
import { withActivityFiles } from '@/lib/crm-files';
import { withRecordAppEvents } from '@/lib/crm-app-events';
import RelatedObjectRecords from '@/components/crm/RelatedObjectRecords';
import RecordWorkflows from '@/components/crm/RecordWorkflows';
import { listRecordEnrollments } from '@/lib/crm-workflows';
import LocalDate from '@/components/ui/LocalDate';
import { DATE_SLOT, TextAroundDate } from '@/components/ui/TextAroundDate';
import RecordMoreMenu from '@/components/crm/RecordMoreMenu';
import RecordFollowButton from '@/components/crm/RecordFollowButton';
import { isFollowing } from '@/lib/crm-follows';
import RecordTitle from '@/components/crm/RecordTitle';
import DangerDelete from '@/components/crm/DangerDelete';
import Timeline from '@/components/crm/Timeline';
import NextTaskBanner from '@/components/crm/NextTaskBanner';
import PropertiesPanel, { type PropField, type PropSection } from '@/components/crm/PropertiesPanel';
import AssociationPanel from '@/components/crm/AssociationPanel';
import LeadActions, { LeadStagePath } from '@/components/crm/LeadActions';
import { editorTeams, getObjectRules } from '@/lib/crm-object-rules';
import { customFieldSections, customPropFields } from '@/components/crm/customPropFields';
import {
  addLeadCompanyAction,
  addLeadContactAction,
  primaryLeadCompanyAction,
  primaryLeadContactAction,
  removeLeadCompanyAction,
  removeLeadContactAction,
} from '@/components/crm/leadServerActions';
import { LEAD_ASSOC_MAX, listLeadAssoc } from '@/lib/crm-lead-assoc';
import { assocRoomLeft } from '@/lib/crm-assoc-limits';
import PrivateRecord from '@/components/crm/PrivateRecord';
import RecordColumns, { RecordIdentity, RecordRecentCommunications } from '@/components/crm/RecordColumns';
import RecordCard from '@/components/crm/RecordCard';
import PropertySearch from '@/components/crm/PropertySearch';
import { COMPOSE_TYPES, layoutTabHref, parseLayoutTab, recentCommunications, type ComposeType } from '@/components/crm/recordLayout';
import { resolveRecordLayout } from '@/lib/crm-record-layout';
import { recordPropertySections, sectionCard } from '@/lib/crm-record-layout-shared';
import { customCardNodes, customTabPanels, placeRecordCards, type RecordCardNodes } from '@/components/crm/recordCardPlacement';

export const dynamic = 'force-dynamic';

/** Un lead no manda emails desde su timeline: las acciones rápidas son las demás. */
const LEAD_QUICK: readonly ComposeType[] = COMPOSE_TYPES.filter((x) => x !== 'email');

/**
 * Ficha de un lead en tres columnas, como contactos, empresas y deals:
 * propiedades a la izquierda, Resumen / Actividad en el medio (con la etapa
 * arriba) y contacto, empresa y deal a la derecha. El orden, las tarjetas
 * ocultas y las propiedades de "Acerca de" salen de la vista del admin
 * (Ajustes › Datos › Ficha de registro), la de su equipo o la de por defecto.
 */
export default async function LeadPage(props: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ locale, id }, sp] = await Promise.all([props.params, props.searchParams]);
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'crm' });
  // Origen: el nombre y las opciones del workspace (una archivada que el lead ya tiene se conserva).
  const crmOpts = await optionHelpersFor(user.id, t);
  const scope = await sessionScope(user);
  const lead = await getLead(user.id, id, scope);
  if (!lead || !canSeeOwner(scope, lead.owner_id, user.id)) notFound();
  // Lo ve; editar y borrar dependen de CRM › Ajustes › Acceso (sin permiso: propiedades de solo lectura y sin "Borrar").
  const writeAccess = await recordWriteAccess(sessionViewer(user), 'lead', id);

  const base = `/app/crm/leads/${lead.id}`;
  const viewer = sessionFieldViewer(user);
  const db = getDb();
  // La ficha carga todo de una vez: las tres columnas están a la vista juntas.
  const chatReader = await sessionChatReader(user, locale);
  const [stages, owners, pipelines, settings, followed, access, recordLayout, rawTimeline, contacts, companies, leadContacts, leadCompanies] = await Promise.all([
    ensureLeadStages(user.id),
    ownerOptions(user),
    listPipelinesWithStages(user.id, scope),
    getCrmSettings(user.id),
    isFollowing(user.id, realUserId(user), { entity: 'lead', id: lead.id }),
    fieldAccessFor(viewer, 'leads'),
    // La ficha que arma el admin: la de su equipo o la de por defecto, sin sus propiedades ocultas.
    resolveRecordLayout(viewer, 'leads'),
    listTimeline(user.id, { leadId: lead.id, limit: 100, chatReader, ownerScope: scope }),
    db
      .prepare(`SELECT id, first_name, last_name, email FROM crm_contacts WHERE user_id = ?${scopeAnd('crm_contacts', scope).sql} ORDER BY created_at DESC LIMIT 200`)
      .all(user.id, ...scopeAnd('crm_contacts', scope).args) as Promise<Array<{ id: string; first_name: string; last_name: string; email: string }>>,
    db
      .prepare(`SELECT id, name FROM crm_companies WHERE user_id = ?${scopeAnd('crm_companies', scope).sql} ORDER BY name COLLATE NOCASE LIMIT 300`)
      .all(user.id, ...scopeAnd('crm_companies', scope).args) as Promise<Array<{ id: string; name: string }>>,
    // Todos los contactos y empresas del lead (el principal y los demás), solo los que la persona ve.
    listLeadAssoc(user.id, lead.id, 'contact', scope ?? undefined),
    listLeadAssoc(user.id, lead.id, 'company', scope ?? undefined),
  ]);
  const tab = parseLayoutTab(sp.tab, recordLayout.tabs[0], recordLayout.customTabs.map((x) => x.id));
  const ownerLabel = owners.find((o) => o.value === (lead.owner_id ?? user.id))?.label ?? '—';
  const stage = stages.find((s) => s.id === lead.stage_id);
  const kind = stage?.kind ?? 'open';
  // Reglas del pipeline de leads (lib/crm-object-rules.ts): las cumplen las personas sin rol de admin.
  let pathAllowed: string[] | null = null;
  let pathLocked = false;
  if (!isWorkspaceAdmin(user)) {
    const leadRules = await getObjectRules(user.id, 'lead');
    const edit = editRuleOf(leadRules);
    const me = realUserId(user);
    const myTeams = await editorTeams(user.id, edit, me);
    pathLocked = stageLockedFor(edit, lead.stage_id, me, myTeams);
    const targets = allowedLeadTargets(stages, lead.stage_id, pipelineRulesOf(leadRules));
    pathAllowed = stages.filter((s) => targets.has(s.id) && !stageLockedFor(edit, s.id, me, myTeams)).map((s) => s.id);
  }

  const actions = (
    <>
      <RecordFollowButton entity="lead" id={lead.id} initial={followed} />
      <LeadActions
        leadId={lead.id}
        leadName={lead.name}
        dealId={lead.deal_id}
        dealPrivate={!!lead.deal_private}
        stageKind={kind}
        disqualifiedStageId={stages.find((s) => s.kind === 'disqualified')?.id ?? null}
        firstOpenStageId={stages.find((s) => s.kind === 'open')?.id ?? null}
        pipelines={pipelines.map((p) => ({
          id: p.id,
          name: p.name,
          stages: p.stages.map((s) => ({ id: s.id, name: s.name, is_won: s.is_won, is_lost: s.is_lost })),
          createStageIds: createStageIdsFor(p, isWorkspaceAdmin(user)),
        }))}
        currency={settings.baseCurrency}
      />
      <RecordMoreMenu
        items={[
          ...(writeAccess.delete
            ? [
              {
                key: 'delete',
                label: t('leads.deleteButton'),
                title: t('leads.deleteTitle'),
                tone: 'danger' as const,
                content: (
                  <DangerDelete
                    bare
                    endpoint={`/api/crm/leads/${lead.id}`}
                    confirmToken={lead.name}
                    redirectTo="/app/crm/leads"
                    title={t('leads.deleteTitle')}
                    desc={t('leads.deleteDesc')}
                    buttonLabel={t('trash.moveButton')}
                    confirmLabel={t('record.confirmType', { token: lead.name })}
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

  // El principal y, si tiene más, cuántos (los que la persona no ve también cuentan).
  const more = (list: { records: unknown[]; hidden: number }, testId: string) => {
    const n = list.records.length + list.hidden - 1;
    return n > 0 ? (
      <span className="muted lead-ref-more" data-testid={testId}>
        {t('leads.andMore', { count: n })}
      </span>
    ) : null;
  };
  const contactLink = lead.contact_id ? (
    <span className="lead-ref-main">
      <Link href={`/app/crm/contacts/${lead.contact_id}`}>{lead.contact_name ?? lead.contact_email}</Link>
      {more(leadContacts, 'lead-contacts-more')}
    </span>
  ) : lead.contact_private ? (
    <PrivateRecord label={t('common.privateRecord')} />
  ) : null;
  const companyLink = lead.company_id ? (
    <span className="lead-ref-main">
      <Link href={`/app/crm/companies/${lead.company_id}`}>{lead.company_name}</Link>
      {more(leadCompanies, 'lead-companies-more')}
    </span>
  ) : lead.company_private ? (
    <PrivateRecord label={t('common.privateRecord')} />
  ) : null;
  const dealLink = lead.deal_id ? (
    <Link href={`/app/crm/deals/${lead.deal_id}`}>{lead.deal_name}</Link>
  ) : lead.deal_private ? (
    <PrivateRecord label={t('common.privateRecord')} />
  ) : null;

  // ---------- Izquierda: propiedades, editables en línea ----------
  const custom = parseCustom(redactCustomJson(lead.custom, access.hidden));
  const customFields = customPropFields(access.visible, custom, { yes: t('common.yes'), no: t('common.no'), locale, owners, timeZone: await getUserTimeZone() });
  const fields: PropField[] = lockFields(writeAccess.edit, t('recordAccess.readOnlyNote'), [
    { key: 'name', label: t('leads.form.name'), type: 'text', value: lead.name },
    {
      key: 'stageId',
      label: t('leads.form.stage'),
      type: 'select',
      value: lead.stage_id,
      options: stages.map((s) => ({ value: s.id, label: s.name })),
    },
    {
      key: 'source',
      label: t('leads.form.source'),
      type: 'select',
      value: lead.source,
      options: [{ value: '', label: '—' }, ...crmOpts.choices('source', lead.source || null)],
    },
    { key: 'disqualifyReason', label: t('leads.disqualify.reason'), type: 'text', value: lead.disqualify_reason },
    { key: 'ownerId', label: t('leads.form.owner'), type: 'select', value: lead.owner_id ?? user.id, options: owners },
    // Record ID (como HubSpot): solo lectura.
    { key: 'recordId', label: t('recordId.label'), type: 'text', value: lead.id, readOnly: true },
    ...customFields,
  ]);
  const restSections: Array<PropSection & { id: string }> = [
    { id: 'ownership', title: t('leads.ownershipSection'), keys: ['ownerId', 'recordId'] },
    // Una tarjeta por grupo de propiedades (Ajustes › Datos); las sin grupo, en la de siempre.
    ...customFieldSections(access.visible, customFields, t('leads.customSection')),
  ];
  const sections = recordPropertySections('leads', recordLayout.about, restSections, {
    about: t('leads.aboutSection'),
    more: t('recordLayout.moreSection'),
  });
  const fieldByKey = new Map(fields.map((f) => [f.key, f]));
  const cards: Record<string, ReactNode[]> = {};
  const put = (card: string, node: ReactNode) => (cards[card] ??= []).push(node);
  for (const s of sections) {
    const sectionFields = s.id === 'about' ? s.keys.map((k) => fieldByKey.get(k)).filter((f): f is PropField => !!f) : fields.filter((f) => s.keys.includes(f.key));
    if (!sectionFields.length) continue;
    put(
      sectionCard(s.id),
      <RecordCard key={s.id} id={`lead.${s.id}`} label={s.title}>
        <PropertiesPanel endpoint={`/api/crm/leads/${lead.id}`} fields={sectionFields} custom={custom} />
      </RecordCard>,
    );
  }

  // ---------- Medio: Resumen y Actividad ----------
  // Sin la cola ni el recordatorio de las tareas (la cola puede ser privada de otra persona).
  const timeline = rawTimeline.map((a) => ({ ...a, queue_id: null, reminder_at: null, reminder_sent_at: null }));
  // Con los eventos que las apps escribieron en el lead por la API (lib/crm-app-events.ts).
  const items = await withRecordAppEvents(user.id, 'lead', lead.id, await withActivityFiles(timeline));
  const open = timeline
    .filter((a) => a.type === 'task' && !a.done)
    .sort((a, b) => (a.due_at ?? '9999').localeCompare(b.due_at ?? '9999'))[0];
  const nextTaskBanner = <NextTaskBanner task={open ? { id: open.id, subject: open.subject, due_at: open.due_at } : null} locale={locale} />;
  const activityTypeLabels = Object.fromEntries(COMPOSE_TYPES.map((v) => [v, t(`enums.activityType.${v}`)]));
  const overviewCards: RecordCardNodes = {
    highlights: (
      <section className="rec-overview-block" data-testid="record-highlights">
        <h2 className="rec-overview-title">{t('record.highlights')}</h2>
        <dl className="record-facts">
          <div>
            <dt>{t('leads.form.stage')}</dt>
            <dd>{stage?.name ?? '—'}</dd>
          </div>
          <div>
            <dt>{t('leads.columns.owner')}</dt>
            <dd>{ownerLabel}</dd>
          </div>
          <div>
            <dt>{t('leads.summaryContact')}</dt>
            <dd>{contactLink ?? t('leads.none')}</dd>
          </div>
          <div>
            <dt>{t('leads.summaryCompany')}</dt>
            <dd>{companyLink ?? t('leads.none')}</dd>
          </div>
          <div>
            <dt>{t('leads.summaryDeal')}</dt>
            <dd>{dealLink ?? t('leads.none')}</dd>
          </div>
          <div>
            <dt>{t('leads.form.source')}</dt>
            <dd>{crmOpts.label('source', lead.source) || '—'}</dd>
          </div>
          <div>
            <dt>{t('leads.columns.lastActivity')}</dt>
            <dd>{lead.last_activity_at ? <LocalDate value={lead.last_activity_at} locale={locale} kind="date" /> : '—'}</dd>
          </div>
          <div>
            <dt>{t('leads.columns.created')}</dt>
            <dd>
              <LocalDate value={lead.created_at} locale={locale} kind="date" />
            </dd>
          </div>
        </dl>
      </section>
    ),
    communications: (
      <RecordRecentCommunications
        items={recentCommunications(items)}
        locale={locale}
        title={t('record.recentCommunications')}
        emptyLabel={t('record.noCommunications')}
        moreLabel={t('record.seeAllActivity')}
        moreHref={layoutTabHref(base, 'activity')}
        typeLabels={activityTypeLabels}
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
        recordType="lead"
        recordId={lead.id}
        items={items}
        emptyLabel={t('leads.emptyTimeline')}
        mentionables={owners.map((o) => ({ id: o.value, name: o.label, email: o.email }))}
        locale={locale}
        currentPersonId={user.actingUser?.id ?? user.id}
      />
    </>
  );

  // ---------- Derecha: contacto, empresa, deal y registros de objetos propios del lead ----------
  const contactName = (c: { first_name: string; last_name: string; email: string }) => [c.first_name, c.last_name].filter(Boolean).join(' ') || c.email;
  // Un lead lleva varios contactos y empresas (como en HubSpot): se siguen agregando mientras haya permiso de edición.
  // También lleno si llegó al límite por par de Ajustes › Datos (lib/crm-assoc-limits.ts).
  const [contactRoom, companyRoom] = await Promise.all([assocRoomLeft(user.id, 'lead', lead.id, 'contact'), assocRoomLeft(user.id, 'lead', lead.id, 'company')]);
  const contactFull = !writeAccess.edit || leadContacts.records.length + leadContacts.hidden >= LEAD_ASSOC_MAX || contactRoom === 0;
  const companyFull = !writeAccess.edit || leadCompanies.records.length + leadCompanies.hidden >= LEAD_ASSOC_MAX || companyRoom === 0;
  // La persona ya ve el lead (notFound arriba si no): los workflows de leads en los que entró.
  const workflowEnrollments = await listRecordEnrollments(user.id, 'lead', lead.id, 20, viewer);
  const rightCards: RecordCardNodes = {
    contact: (
      <RecordCard id="lead.contact" label={t('leads.contactsCard')} count={leadContacts.records.length + leadContacts.hidden}>
        <AssociationPanel
          searchType={contactFull ? undefined : 'contact'}
          records={leadContacts.records.map((c) => ({
            id: c.id,
            name: c.name,
            href: `/app/crm/contacts/${c.id}`,
            meta: c.meta && c.meta !== c.name ? c.meta : undefined,
            // Con un solo contacto no hace falta decir cuál es el principal.
            ...(leadContacts.records.length > 1 ? { primary: c.primary } : {}),
          }))}
          options={contactFull ? [] : contacts.filter((c) => !leadContacts.records.some((x) => x.id === c.id)).map((c) => ({ id: c.id, value: contactName(c) }))}
          exclude={leadContacts.records.map((c) => c.id)}
          onAssociate={addLeadContactAction.bind(null, lead.id)}
          onRemove={removeLeadContactAction.bind(null, lead.id)}
          onSetPrimary={writeAccess.edit ? primaryLeadContactAction.bind(null, lead.id) : undefined}
          addLabel={t('assoc.pickContact')}
          emptyLabel={leadContacts.hidden ? t('common.privateRecord') : t('leads.none')}
          full={contactFull}
          testId="lead-assoc-contact"
        />
        {leadContacts.hidden > 0 && leadContacts.records.length > 0 && (
          <p className="muted assoc-hidden" data-testid="lead-contacts-hidden">
            {t('leads.hiddenContacts', { count: leadContacts.hidden })}
          </p>
        )}
      </RecordCard>
    ),
    company: (
      <RecordCard id="lead.company" label={t('leads.companiesCard')} count={leadCompanies.records.length + leadCompanies.hidden}>
        <AssociationPanel
          searchType={companyFull ? undefined : 'company'}
          records={leadCompanies.records.map((c) => ({
            id: c.id,
            name: c.name,
            href: `/app/crm/companies/${c.id}`,
            meta: c.meta && c.meta !== c.name ? c.meta : undefined,
            // Con una sola empresa no hace falta decir cuál es la principal.
            ...(leadCompanies.records.length > 1 ? { primary: c.primary } : {}),
          }))}
          options={companyFull ? [] : companies.filter((c) => !leadCompanies.records.some((x) => x.id === c.id)).map((c) => ({ id: c.id, value: c.name }))}
          exclude={leadCompanies.records.map((c) => c.id)}
          onAssociate={addLeadCompanyAction.bind(null, lead.id)}
          onRemove={removeLeadCompanyAction.bind(null, lead.id)}
          onSetPrimary={writeAccess.edit ? primaryLeadCompanyAction.bind(null, lead.id) : undefined}
          addLabel={t('objects.pickCompany')}
          emptyLabel={leadCompanies.hidden ? t('common.privateRecord') : t('leads.none')}
          full={companyFull}
          testId="lead-assoc-company"
        />
        {leadCompanies.hidden > 0 && leadCompanies.records.length > 0 && (
          <p className="muted assoc-hidden" data-testid="lead-companies-hidden">
            {t('leads.hiddenCompanies', { count: leadCompanies.hidden })}
          </p>
        )}
      </RecordCard>
    ),
    deal: (
      <RecordCard id="lead.deal" label={t('leads.summaryDeal')} count={lead.deal_id ? 1 : 0}>
        {dealLink ? (
          <ul className="assoc-list">
            <li className="assoc-row">
              <span className="assoc-main">{dealLink}</span>
            </li>
          </ul>
        ) : (
          <p className="assoc-empty">{t('leads.none')}</p>
        )}
      </RecordCard>
    ),
    // Registros de objetos propios asociados al lead: una tarjeta por objeto.
    objects: <RelatedObjectRecords workspaceId={user.id} entity="lead" entityId={lead.id} scope={scope} locale={locale} />,
    workflows: (
      <RecordCard id="lead.workflows" label={t('workflows.recordCard.title')} count={workflowEnrollments.length}>
        <RecordWorkflows enrollments={workflowEnrollments} canEdit={isWorkspaceAdmin(user)} />
      </RecordCard>
    ),
  };

  // Cada tarjeta en la columna y el orden de la vista; las ocultas no se dibujan.
  // Tarjetas armadas por el admin (de propiedades: los reportes propios no conocen los leads).
  Object.assign(
    rightCards,
    customCardNodes(recordLayout, {
      prefix: 'lead',
      endpoint: `/api/crm/leads/${lead.id}`,
      record: { entity: 'leads', id: lead.id },
      fieldByKey,
      custom,
      locale,
      baseCurrency: 'USD',
      emptyLabel: t('recordLayout.customCardEmpty'),
    }),
  );
  const allCards: RecordCardNodes = { ...cards, ...rightCards };

  return (
    <RecordColumns
      tab={tab}
      base={base}
      back={{ href: '/app/crm/leads', label: t('leads.back') }}
      actions={actions}
      identity={
        <RecordIdentity
          name={lead.name}
          title={<RecordTitle name={lead.name} endpoint={`/api/crm/leads/${lead.id}`} />}
          quick={LEAD_QUICK}
          keyLine={
            <>
              <span className={`badge lead-kind-${kind}`}>{stage?.name ?? '—'}</span>
              {contactLink}
              {companyLink}
              <span>{ownerLabel}</span>
              {lead.converted_at && (
                <span>
                  <TextAroundDate text={t('leads.converted', { date: DATE_SLOT })}>
                    <LocalDate value={lead.converted_at} locale={locale} kind="date" />
                  </TextAroundDate>
                </span>
              )}
              {kind === 'disqualified' && lead.disqualify_reason && <span>{t('leads.disqualify.reasonLabel', { reason: lead.disqualify_reason })}</span>}
            </>
          }
        />
      }
      lead={
        <LeadStagePath
          leadId={lead.id}
          stages={stages.map((s) => ({ id: s.id, name: s.name, kind: s.kind }))}
          current={lead.stage_id}
          allowed={pathAllowed}
          locked={pathLocked}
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
