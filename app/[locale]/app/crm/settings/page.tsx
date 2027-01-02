import { getTranslations } from 'next-intl/server';
import { isWorkspaceAdmin, realUserId, requireUser } from '@/lib/session';
import { canExportCrm } from '@/lib/crm-export-access';
import { workspaceTeamId } from '@/lib/workspace';
import { getEmailSettings } from '@/lib/crm-email';
import { getMailboxSync } from '@/lib/crm-email-sync';
import { scopeAllowsSend } from '@/lib/gmail';
import { listPipelinesWithStages } from '@/lib/crm';
import { getIntegration, gmailRedirectUri } from '@/lib/integrations';
import { microsoftConfigured, OUTLOOK_PROVIDER, outlookRedirectUri } from '@/lib/microsoft';
import { getOutlookSync } from '@/lib/crm-outlook-sync';
import { defaultConsentText, getVoiceSettings, VOICE_LANGUAGES } from '@/lib/crm-voice';
import { appBase, missingVoiceEnv } from '@/lib/twilio-voice';
import { listMembers } from '@/lib/teams';
import { redirect } from 'next/navigation';
import { Link } from '@/i18n/navigation';
import { listTags } from '@/lib/crm-tags';
import { getCrmSettings, listExchangeRates, missingRates } from '@/lib/crm-currency';
import { listSalesTeams, sessionScope } from '@/lib/crm-visibility';
import { getMemberAccess } from '@/lib/crm-record-access';
import { listMemberAccessOverrides } from '@/lib/crm-member-access';
import { getAssignmentRule, listAssignmentHistory, unavailablePeople } from '@/lib/crm-assignment';
import { listScoreRules, listScores, scoreRulesForViewer } from '@/lib/crm-scoring';
import { quotaProgress } from '@/lib/crm-quotas';
import { CRM_SETTINGS_TABS, crmSettingsTab } from '@/lib/crm-settings-tabs';
import PageHeader from '@/components/ui/PageHeader';
import PlatformSettingsLink from '@/components/app/PlatformSettingsLink';
import SettingsTabs from '@/components/ui/SettingsTabs';
import FormSection from '@/components/ui/FormSection';
import PipelinesEditor from '@/components/crm/PipelinesEditor';
import PipelineRulesPanel from '@/components/crm/PipelineRulesPanel';
import { redactStagesFor } from '@/lib/crm-stage-move';
import CallOutcomesSettings from '@/components/crm/CallOutcomesSettings';
import CustomFieldsPanel from '@/components/crm/CustomFieldsPanel';
import PropertyGroupsPanel from '@/components/crm/PropertyGroupsPanel';
import { listAllPropertyGroups, PROPERTY_GROUP_ENTITIES } from '@/lib/crm-property-groups';
import CalcPropertiesPanel from '@/components/crm/CalcPropertiesPanel';
import { CALC_ENTITIES } from '@/lib/crm-calc-shared';
import ImportPanel from '@/components/crm/ImportPanel';
import ImportHistory from '@/components/crm/ImportHistory';
import CrmMigrationPanel from '@/components/crm/CrmMigrationPanel';
import ExportPanel from '@/components/crm/ExportPanel';
import GmailPanel from '@/components/crm/GmailPanel';
import OutlookPanel from '@/components/crm/OutlookPanel';
import VoicePanel from '@/components/crm/VoicePanel';
import EmailTrackingSetting from '@/components/crm/EmailTrackingSetting';
import NeverLogSetting from '@/components/crm/NeverLogSetting';
import EmailSignatureSetting from '@/components/crm/EmailSignatureSetting';
import { getEmailSignatureParts } from '@/lib/crm-email-signature';
import { getNeverLog, getPersonalNeverLog } from '@/lib/crm-email-never-log';
import BccAddressSetting from '@/components/crm/BccAddressSetting';
import { getBccDeal, getBccUnknown, getCrmBccAddress } from '@/lib/crm-bcc';
import ExtensionPanel from '@/components/crm/ExtensionPanel';
import TagsManager from '@/components/crm/TagsManager';
import CurrencySettings from '@/components/crm/CurrencySettings';
import QuoteSettings from '@/components/crm/QuoteSettings';
import AccessPanel from '@/components/crm/AccessPanel';
import AssignmentPanel from '@/components/crm/AssignmentPanel';
import ScoringRulesPanel from '@/components/crm/ScoringRulesPanel';
import NotifyPrefsPanel from '@/components/crm/NotifyPrefsPanel';
import { getCrmNotifyPrefs } from '@/lib/crm-notify-prefs';
import QuotasPanel from '@/components/crm/QuotasPanel';
import ApprovalRulesPanel from '@/components/crm/ApprovalRulesPanel';
import { listApprovalRules } from '@/lib/crm-approvals';
import LegacySettingsAnchor from '@/components/crm/LegacySettingsAnchor';
import LeadStagesEditor from '@/components/crm/LeadStagesEditor';
import { customFieldUsage, listArchivedProperties } from '@/lib/crm-property-archive';
import TicketPipelinesEditor from '@/components/crm/TicketPipelinesEditor';
import TicketSlaEditor from '@/components/crm/TicketSlaEditor';
import { getTicketSlaPolicy } from '@/lib/crm-ticket-sla';
import FieldPermissionsPanel from '@/components/crm/FieldPermissionsPanel';
import PropertyConditionsPanel from '@/components/crm/PropertyConditionsPanel';
import { listConditions } from '@/lib/crm-property-conditions';
import { CONDITION_ENTITIES } from '@/lib/crm-property-conditions-shared';
import { fieldOptions } from '@/lib/crm-custom-fields';
import { ensureLeadStages } from '@/lib/crm-leads';
import { DEFAULT_TICKET_STAGES, ensureTicketPipelines } from '@/lib/crm-tickets';
import { listObjects, objectEntity } from '@/lib/crm-objects';
import { fieldAccessFor, listFieldPermissions, sessionFieldViewer, visibleFieldDefinitions } from '@/lib/crm-field-perms';
import AppsPanel from '@/components/crm/AppsPanel';
import AssociationLabelsPanel from '@/components/crm/AssociationLabelsPanel';
import { midSentence } from '@/lib/crm-object-text';
import { LifecycleAutoSetting, PropertyOptionsPanel } from '@/components/crm/PropertyOptionsPanel';
import { PropertyLabelsPanel } from '@/components/crm/PropertyLabelsPanel';
import { LABEL_ENTITIES, LABEL_PROPERTIES, listPropertyLabels, type LabelEntity } from '@/lib/crm-property-labels';
import { listOptionSets, optionHelpersFor, optionUsage } from '@/lib/crm-property-options';
import { getObjectRules } from '@/lib/crm-object-rules';
import CreateFormPanel from '@/components/crm/CreateFormPanel';
import AutoCreateCompanySetting from '@/components/crm/AutoCreateCompanySetting';
import { resolveCreateForm } from '@/lib/crm-create-form';
import { listAssociationLabels } from '@/lib/crm-assoc-labels';
import { listAssocLimits } from '@/lib/crm-assoc-limits';
import AssociationLimitsPanel from '@/components/crm/AssociationLimitsPanel';
import HubspotSyncPanel from '@/components/crm/HubspotSyncPanel';
import CrmDataSettingsLive from '@/components/crm/CrmDataSettingsLive';
import { listApps } from '@/lib/crm-apps';
import { parseDbUtc } from '@/lib/utils';
import { CardLayoutPanel, PreviewLayoutPanel } from '@/components/crm/LayoutSettings';
import RecordLayoutPanel from '@/components/crm/RecordLayoutSettings';
import { recordLayoutConfigFor } from '@/lib/crm-record-layout';
import { listCustomReports } from '@/lib/crm-custom-reports';
import { RECORD_LAYOUT_ENTITIES, isRecordLayoutEntity } from '@/lib/crm-record-layout-shared';
import { previewLayoutFor, resolveLeadCardLayout, resolveCardLayout } from '@/lib/crm-layouts';
import { isLayoutEntity, LAYOUT_ENTITIES } from '@/lib/crm-layouts-shared';

export const dynamic = 'force-dynamic';

type SessionUser = Awaited<ReturnType<typeof requireUser>>;

/** Personas del workspace activo (owner + miembros): equipos, round-robin y cuotas. */
async function workspacePeople(user: SessionUser) {
  const members = workspaceTeamId(user)
    ? await listMembers(workspaceTeamId(user)!)
    : [{ user_id: user.id, email: user.email, name: user.name ?? null, role: 'owner' }];
  return members.map((m) => ({ id: m.user_id, label: m.name || m.email, role: m.role }));
}

/**
 * Ajustes del CRM en siete pestañas (?tab=): Ventas, Datos, Acceso,
 * Automatización, Avisos, Integraciones e Importar y exportar. Cada pestaña carga
 * solo lo suyo; cada bloque se guarda solo.
 */
export default async function CrmSettingsPage(props: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ tab?: string; gmail?: string; outlook?: string; from?: string; object?: string; pipeline?: string }>;
}) {
  const sp = await props.searchParams;
  const { locale } = await props.params;
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'crm' });
  const admin = isWorkspaceAdmin(user);
  // El callback de Gmail vuelve con ?gmail=…: abre Integraciones.
  // Miembros e invitaciones viven en Ajustes › Miembros (un solo lugar para todas las apps).
  if (sp.tab === 'team') redirect(`/${locale}/app/settings/members`);
  const tab = crmSettingsTab(sp.tab, sp.gmail ?? sp.outlook);

  let body: React.ReactNode = null;

  if (tab === 'access') {
    const [people, memberAccess, salesTeams, overrides] = await Promise.all([
      workspacePeople(user),
      getMemberAccess(user.id),
      listSalesTeams(user.id),
      admin ? listMemberAccessOverrides(user.id) : Promise.resolve([]),
    ]);
    body = (
      <FormSection setting="crm-access"
        title={t('access.title')}
        description={t('access.desc')}
        footer={
          <p className="ui-section-note">
            {t.rich('access.platformNote', {
              members: (chunks) => <Link href="/app/settings/members">{chunks}</Link>,
              teams: (chunks) => <Link href="/app/settings/teams">{chunks}</Link>,
            })}
            {/* Registro de auditoría del CRM (exports, imports, borrados masivos, ajustes): solo admins. */}
            {admin && (
              <span className="crm-audit-link-line">
                <Link href="/app/crm/audit" data-testid="crm-audit-link">
                  {t('access.auditLink')}
                </Link>
              </span>
            )}
          </p>
        }
      >
        <AccessPanel
          visibility={memberAccess.visibility}
          editLevel={memberAccess.edit}
          deleteLevel={memberAccess.delete}
          objectLevels={memberAccess.objects}
          teams={salesTeams.map((x) => ({ id: x.id, name: x.name, members: x.members, parentId: x.parentId, primaryMembers: x.primaryMembers }))}
          people={people.map(({ id, label }) => ({ id, label }))}
          members={people.filter((p) => p.role === 'member').map(({ id, label }) => ({ id, label }))}
          overrides={overrides}
          canEdit={admin}
        />
      </FormSection>
    );
  } else if (tab === 'sales') {
    const people = await workspacePeople(user);
    const scope = await sessionScope(user);
    const [pipelines, crmSettings, rates, missing, quotas, dealAccess, leadStages, approvalRules, leadFields, leadCardLayout, salesTeams, ticketPipelines, ticketSlas] = await Promise.all([
      // Quien no es admin no ve los pipelines limitados a otras personas o equipos (ni acá).
      listPipelinesWithStages(user.id, scope),
      getCrmSettings(user.id),
      listExchangeRates(user.id),
      missingRates(user.id),
      quotaProgress(user.id, { ownerIds: scope, people: people.map((p) => ({ id: p.id, name: p.label })) }),
      fieldAccessFor(sessionFieldViewer(user), 'deals'),
      ensureLeadStages(user.id, {
        new: t('leads.defaultStages.new'),
        attempting: t('leads.defaultStages.attempting'),
        connected: t('leads.defaultStages.connected'),
        qualified: t('leads.defaultStages.qualified'),
        disqualified: t('leads.defaultStages.disqualified'),
      }),
      listApprovalRules(user.id),
      fieldAccessFor(sessionFieldViewer(user), 'leads').then((a) => a.visible),
      resolveLeadCardLayout(sessionFieldViewer(user)),
      admin ? listSalesTeams(user.id) : Promise.resolve([]),
      ensureTicketPipelines(user.id, {
        pipeline: t('tickets.pipelines.defaultName'),
        new: t('tickets.defaultStages.new'),
        waiting_contact: t('tickets.defaultStages.waiting_contact'),
        waiting_us: t('tickets.defaultStages.waiting_us'),
        closed: t('tickets.defaultStages.closed'),
      }),
      getTicketSlaPolicy(user.id),
    ]);
    const dealFields = dealAccess.visible;
    // Las mismas reglas para el pipeline de leads y el lifecycle (lib/crm-object-rules.ts).
    const [leadRules, lifecycleRules, crmOpts] = await Promise.all([
      getObjectRules(user.id, 'lead'),
      getObjectRules(user.id, 'lifecycle'),
      optionHelpersFor(user.id, t),
    ]);
    const ruleObjects = [
      {
        id: 'object:lead',
        object: 'lead' as const,
        name: t('pipelineRules.lead.name'),
        ...leadRules,
        stages: leadStages.map((s) => ({ id: s.id, name: s.name, is_won: s.kind === 'qualified' ? 1 : 0, is_lost: s.kind === 'disqualified' ? 1 : 0 })),
      },
      {
        id: 'object:lifecycle',
        object: 'lifecycle' as const,
        name: t('pipelineRules.lifecycle.name'),
        ...lifecycleRules,
        stages: crmOpts.choices('lifecycle').map((o) => ({ id: o.value, name: o.label, is_won: 0, is_lost: 0 })),
      },
    ];
    // Tarjetas del board por pipeline (sin las personalizadas ocultas para quien mira).
    const cardLayouts = Object.fromEntries(
      await Promise.all(pipelines.map(async (p) => [p.id, await resolveCardLayout(sessionFieldViewer(user), p.id)] as const)),
    );
    body = (
      <>
        <FormSection setting="crm-lead-stages" title={t('leads.stagesTitle')} description={t('leads.stagesDesc')}>
          <LeadStagesEditor
            initial={leadStages.map((s) => ({ id: s.id, name: s.name, kind: s.kind, position: s.position }))}
            canEdit={admin}
          />
        </FormSection>
        <FormSection setting="crm-pipelines" title={t('settings.pipelines')} description={t('settings.pipelinesDesc')}>
          <PipelinesEditor
            initialPipelines={pipelines.map((p) => ({ ...p, stages: redactStagesFor(p.stages, dealAccess.hidden) }))}
            customFields={dealFields.map((f) => ({ name: f.name, label: f.label }))}
            canEdit={admin}
          />
        </FormSection>
        <FormSection setting="crm-ticket-stages" title={t('tickets.stagesTitle')} description={t('tickets.stagesDesc')}>
          <TicketPipelinesEditor
            initial={ticketPipelines.map((p) => ({
              id: p.id,
              name: p.name,
              stages: p.stages.map((s) => ({ id: s.id, name: s.name, kind: s.kind, position: s.position })),
            }))}
            canEdit={admin}
            defaultStageNames={DEFAULT_TICKET_STAGES.map((s) => ({ name: t(`tickets.defaultStages.${s.key}` as 'tickets.defaultStages.new'), kind: s.kind }))}
          />
        </FormSection>
        <FormSection id="ticket-slas" setting="crm-ticket-slas" title={t('ticketSla.title')} description={t('ticketSla.desc')}>
          <TicketSlaEditor initial={ticketSlas} canEdit={admin} />
        </FormSection>
        <FormSection id="pipeline-rules" setting="crm-pipeline-rules" title={t('pipelineRules.title')} description={t('pipelineRules.desc')}>
          <PipelineRulesPanel
            pipelines={pipelines.map((p) => ({
              id: p.id,
              name: p.name,
              skip_rule: p.skip_rule ?? '',
              back_rule: p.back_rule ?? '',
              create_rule: p.create_rule ?? '',
              edit_rule: p.edit_rule ?? '',
              access_rule: p.access_rule ?? '',
              close_date_auto: (p as { close_date_auto?: number | null }).close_date_auto ?? 1,
              close_date_clear_on_reopen: (p as { close_date_clear_on_reopen?: number | null }).close_date_clear_on_reopen ?? 0,
              stages: p.stages.map((s) => ({ id: s.id, name: s.name, is_won: s.is_won, is_lost: s.is_lost })),
            }))}
            objects={ruleObjects}
            people={people}
            teams={salesTeams.map((x) => ({ id: x.id, name: x.name }))}
            canEdit={admin}
          />
        </FormSection>
        <FormSection id="board-cards" setting="crm-board-cards" title={t('layouts.cardSettingsTitle')} description={t('layouts.cardSettingsDesc')}>
          <CardLayoutPanel
            pipelines={pipelines.map((p) => ({ id: p.id, name: p.name }))}
            initial={cardLayouts}
            customFields={dealFields.map((f) => ({ name: f.name, label: f.label, type: f.type, options: f.options }))}
            leadLayout={leadCardLayout}
            leadCustomFields={leadFields.map((f) => ({ name: f.name, label: f.label, type: f.type, options: f.options }))}
            canEdit={admin}
            initialPipelineId={sp.pipeline}
            baseCurrency={crmSettings.baseCurrency}
            locale={locale}
            me={{ id: realUserId(user), name: people.find((p) => p.id === realUserId(user))?.label ?? user.name ?? user.email }}
          />
        </FormSection>
        <FormSection setting="crm-approvals" title={t('approvals.rules.title')} description={t('approvals.rules.desc')}>
          <ApprovalRulesPanel
            rules={approvalRules}
            pipelines={pipelines.map((p) => ({ id: p.id, name: p.name, stages: p.stages.map((s) => ({ id: s.id, name: s.name })) }))}
            people={people}
            baseCurrency={crmSettings.baseCurrency}
            locale={locale}
            canEdit={admin}
          />
        </FormSection>
        <FormSection setting="crm-quotas" title={t('quotas.title')} description={t('quotas.desc')}>
          <QuotasPanel progress={quotas} people={people} baseCurrency={crmSettings.baseCurrency} locale={locale} canEdit={admin} />
        </FormSection>
        <FormSection setting="crm-currency" title={t('settings.currency')} description={t('settings.currencyDesc')}>
          <CurrencySettings
            baseCurrency={crmSettings.baseCurrency}
            rates={rates.map((r) => ({ currency: r.currency, rate: r.rate, updated_at: r.updated_at }))}
            missing={missing}
            canEdit={admin}
            locale={locale}
          />
        </FormSection>
        <QuoteSettings quoteAcceptMovesDeal={crmSettings.quoteAcceptMovesDeal} canEdit={admin} />
        <FormSection setting="crm-call-outcomes" title={t('calls.settingsTitle')} description={t('calls.settingsDesc')}>
          <CallOutcomesSettings kind="call" outcomes={crmSettings.callOutcomes} custom={crmSettings.callOutcomesCustom} canEdit={admin} />
          <CallOutcomesSettings
            kind="whatsapp"
            outcomes={crmSettings.whatsappOutcomes}
            custom={crmSettings.whatsappOutcomesCustom}
            canEdit={admin}
          />
        </FormSection>
      </>
    );
  } else if (tab === 'data') {
    const viewer = sessionFieldViewer(user);
    const [optionSets, lifecycleUsage, leadStatusUsage, dealTypeUsage, priorityUsage, sourceUsage, crmSettingsData, propertyLabels] = await Promise.all([
      listOptionSets(user.id),
      // Cuántos registros tiene cada opción cuenta todo el workspace: solo para quien lo ve todo (admins).
      admin ? optionUsage(user.id, 'lifecycle') : Promise.resolve({}),
      admin ? optionUsage(user.id, 'leadStatus') : Promise.resolve({}),
      admin ? optionUsage(user.id, 'dealType') : Promise.resolve({}),
      admin ? optionUsage(user.id, 'priority') : Promise.resolve({}),
      admin ? optionUsage(user.id, 'source') : Promise.resolve({}),
      getCrmSettings(user.id),
      listPropertyLabels(user.id),
    ]);
    const optionUsageMap = { lifecycle: lifecycleUsage, leadStatus: leadStatusUsage, dealType: dealTypeUsage, priority: priorityUsage, source: sourceUsage };
    const [customFields, tags, objects, permissions, salesTeams, assocLabels, contactForm, companyForm, dealForm, assocLimits] = await Promise.all([
      visibleFieldDefinitions(viewer),
      listTags(user.id, undefined, await sessionScope(user)),
      listObjects(user.id),
      admin ? listFieldPermissions(user.id) : Promise.resolve([]),
      listSalesTeams(user.id),
      listAssociationLabels(user.id),
      resolveCreateForm(viewer, 'contacts'),
      resolveCreateForm(viewer, 'companies'),
      resolveCreateForm(viewer, 'deals'),
      listAssocLimits(user.id),
    ]);
    // Uso de cada propiedad y propiedades archivadas: cuentan todo el workspace, solo para owners y admins.
    const listedFields = customFields.filter((f) => !f.entity.startsWith('obj:') && !f.calc);
    const [fieldUsage, archivedFields] = await Promise.all([
      admin ? customFieldUsage(user.id, listedFields) : Promise.resolve(undefined),
      admin ? listArchivedProperties(user.id).then((rows) => rows.filter((r) => !r.entity.startsWith('obj:'))) : Promise.resolve([]),
    ]);
    const [contactPreview, companyPreview, dealPreview, leadPreview] = await Promise.all(
      // La vista previa por defecto (las de equipo las pide el panel al elegirlas).
      LAYOUT_ENTITIES.map((e) => previewLayoutFor(viewer, e).then((r) => r.layout)),
    );
    const [contactRecord, companyRecord, dealRecord, leadRecord] = await Promise.all(RECORD_LAYOUT_ENTITIES.map((e) => recordLayoutConfigFor(viewer, e)));
    // Cada objeto propio tiene su ficha configurable (entity `obj:<id>`, como sus propiedades).
    const objectRecordConfigs = Object.fromEntries(
      await Promise.all(objects.map(async (o) => [objectEntity(o.id), await recordLayoutConfigFor(viewer, objectEntity(o.id) as `obj:${string}`)] as const)),
    );
    // Y su vista previa por defecto (las de sus vistas de equipo las pide el panel al elegirlas).
    const objectPreviews = Object.fromEntries(
      await Promise.all(objects.map(async (o) => [objectEntity(o.id), (await previewLayoutFor(viewer, objectEntity(o.id) as `obj:${string}`)).layout] as const)),
    );
    // Lógica condicional: quien no es admin ve solo las reglas de propiedades que puede ver.
    const conditionFields = customFields.filter((f) => (CONDITION_ENTITIES as readonly string[]).includes(f.entity));
    const seesField = (entity: string, name: string) => conditionFields.some((f) => f.entity === entity && f.name === name);
    const conditions = (await listConditions(user.id)).filter((r) => admin || (seesField(r.entity, r.controller) && seesField(r.entity, r.dependent)));
    const plain = (fields: Array<{ key: string; required: boolean }>) => fields.map(({ key, required }) => ({ key, required }));
    const entityLabel = (entity: string): string => {
      const obj = objects.find((o) => objectEntity(o.id) === entity);
      if (obj) return obj.plural;
      return t.has(`settings.entities.${entity}`) ? t(`settings.entities.${entity}`) : entity;
    };
    body = (
      <>
        <CrmDataSettingsLive />
        {/* Calidad de datos (formato, duplicados, propiedades sin uso, imports): solo admins. */}
        {admin && (
          <FormSection setting="crm-data-quality" title={t('dataQuality.title')} description={t('dataQuality.description')}>
            <Link href="/app/crm/data-quality" className="btn btn-secondary btn-sm" data-testid="crm-dq-settings-link">
              {t('dataQuality.settingsLink')}
            </Link>
          </FormSection>
        )}
        <FormSection setting="crm-custom-fields" title={t('settings.customFields')} description={t('settings.customFieldsDesc')}>
          <CustomFieldsPanel initialFields={listedFields} canEditUnique={admin} canArchive={admin} usage={fieldUsage} archived={archivedFields} />
        </FormSection>
        {/* Grupos de propiedades en un solo lugar: renombrar, ordenar y borrar (solo admins). */}
        {admin && (
          <FormSection setting="crm-property-groups" title={t('propertyGroups.title')} description={t('propertyGroups.desc')}>
            <PropertyGroupsPanel
              initialGroups={await listAllPropertyGroups(user.id)}
              entities={PROPERTY_GROUP_ENTITIES.map((value) => ({ value, label: t(`settings.entities.${value}`) }))}
            />
          </FormSection>
        )}
        <FormSection setting="crm-calc-properties" title={t('calcProps.title')} description={t('calcProps.desc')}>
          <CalcPropertiesPanel
            fields={customFields.filter((f) => (CALC_ENTITIES as readonly string[]).includes(f.entity))}
            entities={CALC_ENTITIES.map((value) => ({ value, label: t(`settings.entities.${value}`) }))}
            canEdit={admin}
            baseCurrency={crmSettingsData.baseCurrency}
          />
        </FormSection>
        <FormSection setting="crm-property-conditions" title={t('propConditions.title')} description={t('propConditions.desc')}>
          <PropertyConditionsPanel
            fields={conditionFields.map((f) => ({ entity: f.entity, name: f.name, label: f.label, type: f.type, options: fieldOptions(f) }))}
            initial={conditions}
            entities={CONDITION_ENTITIES.map((value) => ({ value, label: t(`settings.entities.${value}`) }))}
            canEdit={admin}
          />
        </FormSection>
        <FormSection setting="crm-property-options" title={t('propertyOptions.title')} description={t('propertyOptions.desc')}>
          <PropertyOptionsPanel initial={optionSets} usage={optionUsageMap} canEdit={admin} />
        </FormSection>
        <LifecycleAutoSetting initial={crmSettingsData.lifecycleAuto} canEdit={admin} />
        <AutoCreateCompanySetting initial={crmSettingsData.autoCreateCompany} canEdit={admin} />
        <FormSection setting="crm-property-labels" title={t('propertyLabels.title')} description={t('propertyLabels.desc')}>
          <PropertyLabelsPanel
            initial={propertyLabels}
            // El nombre de siempre de cada propiedad (este `t` no tiene los nombres propios).
            defaults={Object.fromEntries(
              LABEL_ENTITIES.map((e) => [e, Object.fromEntries(Object.entries(LABEL_PROPERTIES[e]).map(([prop, keys]) => [prop, t(keys[0])]))]),
            ) as Record<LabelEntity, Record<string, string>>}
            canEdit={admin}
          />
        </FormSection>
        <FormSection setting="crm-create-form" title={t('createForm.title')} description={t('createForm.desc')}>
          <CreateFormPanel
            initial={{ contacts: plain(contactForm), companies: plain(companyForm), deals: plain(dealForm) }}
            customFields={customFields
              .filter((f) => f.entity === 'contacts' || f.entity === 'companies' || f.entity === 'deals')
              .map((f) => ({ entity: f.entity, name: f.name, label: f.label, type: f.type }))}
            canEdit={admin}
          />
        </FormSection>
        <FormSection id="preview-layout" setting="crm-preview-layout" title={t('layouts.previewSettingsTitle')} description={t('layouts.previewSettingsDesc')}>
          <PreviewLayoutPanel
            initial={{ contacts: contactPreview, companies: companyPreview, deals: dealPreview, leads: leadPreview, ...objectPreviews }}
            objects={objects.map((o) => ({ entity: objectEntity(o.id) as `obj:${string}`, name: o.plural, primaryLabel: o.primary_label }))}
            // Las vistas de equipo de la ficha de registro: cada una puede tener su vista previa.
            teamViews={{
              contacts: contactRecord.views.map((v) => ({ id: v.id, name: v.name })),
              companies: companyRecord.views.map((v) => ({ id: v.id, name: v.name })),
              deals: dealRecord.views.map((v) => ({ id: v.id, name: v.name })),
              leads: leadRecord.views.map((v) => ({ id: v.id, name: v.name })),
              ...Object.fromEntries(Object.entries(objectRecordConfigs).map(([e, c]) => [e, c.views.map((v) => ({ id: v.id, name: v.name }))])),
            }}
            customFields={customFields
              .filter((f) => isLayoutEntity(f.entity))
              .map((f) => ({ entity: f.entity, name: f.name, label: f.label, type: f.type }))}
            canEdit={admin}
            initialEntity={isLayoutEntity(sp.object) ? sp.object : undefined}
          />
        </FormSection>
        <FormSection id="record-layout" setting="crm-record-layout" title={t('recordLayout.title')} description={t('recordLayout.desc')}>
          <RecordLayoutPanel
            initial={{ contacts: contactRecord, companies: companyRecord, deals: dealRecord, leads: leadRecord, ...objectRecordConfigs }}
            objects={objects.map((o) => ({ entity: objectEntity(o.id), name: o.plural, primaryLabel: o.primary_label }))}
            teams={salesTeams.map((x) => ({ id: x.id, name: x.name }))}
            // Reportes propios para las tarjetas de reporte (todo el workspace los ve, como en Reportes).
            reports={(await listCustomReports(user.id)).map((r) => ({ id: r.id, name: r.name }))}
            customFields={customFields
              .filter((f) => isRecordLayoutEntity(f.entity))
              .map((f) => ({ entity: f.entity, name: f.name, label: f.label, type: f.type }))}
            canEdit={admin}
          />
        </FormSection>
        <FormSection setting="crm-field-permissions" title={t('fieldPerms.title')} description={t('fieldPerms.desc')}>
          <FieldPermissionsPanel
            fields={customFields.map((f) => ({ id: f.id, name: f.name, label: f.label, entityLabel: entityLabel(f.entity) }))}
            teams={salesTeams.map((x) => ({ id: x.id, name: x.name }))}
            initialRules={permissions.map((r) => ({ field_id: r.field_id, subject: r.subject, access: r.access }))}
            canEdit={admin}
          />
        </FormSection>
        <FormSection title={t('assocLabels.title')} description={t('assocLabels.desc')}>
          <AssociationLabelsPanel
            initial={assocLabels.map((l) => ({ id: l.id, pair: l.pair, name: l.name, inverse_name: l.inverse_name ?? '' }))}
            canEdit={admin}
            objects={objects.map((o) => ({ id: o.id, slug: o.slug, plural: o.plural, singular: midSentence(o.singular, locale) }))}
          />
        </FormSection>
        <FormSection setting="crm-assoc-limits" title={t('assocLimits.title')} description={t('assocLimits.desc')}>
          <AssociationLimitsPanel
            initial={assocLimits}
            canEdit={admin}
            objects={objects.map((o) => ({ id: o.id, plural: o.plural, singular: midSentence(o.singular, locale) }))}
          />
        </FormSection>
        <FormSection setting="crm-tags" title={t('settings.tags')} description={t('settings.tagsDesc')}>
          <TagsManager
            canEdit={admin}
            initialTags={tags.map((x) => ({
              id: x.id,
              name: x.name,
              color: x.color,
              contacts: x.contacts,
              companies: x.companies,
              deals: x.deals,
            }))}
          />
        </FormSection>
      </>
    );
  } else if (tab === 'automation') {
    const [people, assignmentRule, away, assignmentHistory, scoreRules, customFields, scores] = await Promise.all([
      workspacePeople(user),
      getAssignmentRule(user.id),
      unavailablePeople(user.id),
      sessionScope(user).then((scope) => listAssignmentHistory(user.id, 15, scope)),
      listScoreRules(user.id).then((rules) => scoreRulesForViewer(sessionFieldViewer(user), rules)),
      fieldAccessFor(sessionFieldViewer(user), 'contacts').then((a) => a.visible),
      listScores(user.id),
    ]);
    body = (
      <>
        <FormSection setting="crm-assignment" title={t('assignment.title')} description={t('assignment.desc')}>
          <AssignmentPanel
            rule={{ enabled: assignmentRule.enabled, sources: assignmentRule.sources, pool: assignmentRule.pool }}
            unavailable={[...away]}
            history={assignmentHistory.map((h) => ({
              id: h.id,
              contact_id: h.contact_id,
              contact_name: h.contact_name,
              person_id: h.person_id,
              source: h.source,
              created_at: h.created_at,
            }))}
            people={people}
            selfId={realUserId(user)}
            canEdit={admin}
          />
        </FormSection>
        <FormSection setting="crm-scoring" title={t('scoring.title')} description={t('scoring.desc')}>
          <ScoringRulesPanel
            initialRules={scoreRules}
            initialScores={scores}
            customFields={customFields.map((cf) => ({ name: cf.name, label: cf.label }))}
            canEdit={admin}
          />
        </FormSection>
      </>
    );
  } else if (tab === 'notifications') {
    // Los avisos son de cada persona (no del workspace): los de quien está logueado.
    body = <NotifyPrefsPanel initial={await getCrmNotifyPrefs(realUserId(user))} admin={admin} />;
  } else if (tab === 'integrations') {
    // Gmail es personal: el de la persona logueada (no el del dueño del workspace).
    const gmail = await getIntegration(realUserId(user), 'gmail');
    const outlook = await getIntegration(realUserId(user), OUTLOOK_PROVIDER);
    const [mailbox, emailSettings, apps, outlookSync, voiceSettings, neverLog, myNeverLog, bcc, bccUnknown, bccDeal, mySignature] = await Promise.all([
      gmail ? getMailboxSync(user.id, realUserId(user)) : Promise.resolve(null),
      getEmailSettings(user.id),
      listApps(user.id),
      outlook ? getOutlookSync(user.id, realUserId(user)) : Promise.resolve(null),
      getVoiceSettings(user.id),
      getNeverLog(user.id),
      // La lista personal es de quien está logueado, como su Gmail.
      getPersonalNeverLog(user.id, realUserId(user)),
      // La dirección BCC es personal, como Gmail: la de la persona logueada.
      getCrmBccAddress(user.id, realUserId(user)),
      getBccUnknown(user.id),
      getBccDeal(user.id),
      // La firma también es de quien está logueado.
      getEmailSignatureParts(user.id, realUserId(user)),
    ]);
    const voiceMissing = missingVoiceEnv();
    const formatSync = (raw: string | null | undefined) =>
      raw
        ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
            parseDbUtc(raw),
          )
        : null;
    const lastSyncRaw = mailbox?.last_sync_at ?? gmail?.last_sync_at ?? null;
    const gmailLastSync = lastSyncRaw
      ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
          parseDbUtc(lastSyncRaw),
        )
      : null;
    body = (
      <>
        <FormSection setting="crm-apps" title={t('apps.title')} description={t('apps.desc')}>
          <AppsPanel initial={apps} canEdit={admin} />
        </FormSection>
        <FormSection id="hubspot-sync" title={t('hubspotSync.title')} description={t('hubspotSync.desc')}>
          <HubspotSyncPanel canAdmin={admin} locale={locale} />
        </FormSection>
        <FormSection setting="crm-gmail" title={t('settings.gmailTitle')} description={t('settings.gmailDesc')}>
          <GmailPanel
            connected={gmail !== null}
            email={gmail?.email ?? ''}
            lastSync={gmailLastSync}
            notice={sp.gmail ?? null}
            redirectUri={gmailRedirectUri()}
            canSend={gmail ? scopeAllowsSend(gmail.scope) : false}
          />
        </FormSection>
        <FormSection setting="crm-outlook" title={t('outlook.title')} description={t('outlook.desc')}>
          <OutlookPanel
            configured={microsoftConfigured()}
            connected={outlook !== null}
            email={outlook?.email ?? ''}
            lastSync={formatSync(outlookSync?.last_sync_at ?? outlook?.last_sync_at)}
            syncError={outlookSync?.status === 'error' ? (outlookSync.error ?? 'sync_failed') : null}
            notice={sp.outlook ?? null}
            redirectUri={outlookRedirectUri()}
          />
        </FormSection>
        <FormSection setting="crm-email-signature" title={t('settings.signatureTitle')} description={t('settings.signatureDesc')}>
          <EmailSignatureSetting initial={mySignature.body} initialFormat={mySignature.format} />
        </FormSection>
        <FormSection setting="crm-email-tracking" title={t('settings.trackingTitle')} description={t('settings.trackingDesc')}>
          <EmailTrackingSetting enabled={emailSettings.trackingEnabled} canEdit={admin} />
        </FormSection>
        <FormSection setting="crm-never-log" title={t('settings.neverLogTitle')} description={t('settings.neverLogDesc')}>
          <NeverLogSetting initial={neverLog} canEdit={admin} />
        </FormSection>
        <FormSection setting="crm-never-log-personal" title={t('settings.neverLogPersonalTitle')} description={t('settings.neverLogPersonalDesc')}>
          <NeverLogSetting initial={myNeverLog} canEdit scope="personal" />
        </FormSection>
        <FormSection setting="crm-bcc" title={t('settings.bccTitle')} description={t('settings.bccDesc')}>
          <BccAddressSetting address={bcc.address} unknown={bccUnknown} deal={bccDeal} canEdit={admin} />
        </FormSection>
        <FormSection setting="crm-voice" title={t('voice.settings.title')} description={t('voice.settings.desc')}>
          <VoicePanel
            configured={voiceMissing.length === 0}
            missing={voiceMissing}
            settings={voiceSettings}
            twimlUrl={`${appBase()}/api/crm/voice/twiml`}
            inboundUrl={`${appBase()}/api/crm/voice/inbound`}
            canEdit={admin}
            languages={VOICE_LANGUAGES}
            defaultConsent={defaultConsentText(locale)}
          />
        </FormSection>
        <FormSection setting="crm-extension" title={t('extension.title')} description={t('extension.desc')}>
          <ExtensionPanel appUrl={(process.env.NEXTAUTH_URL ?? 'http://localhost:3000').replace(/\/$/, '')} />
        </FormSection>
      </>
    );
  } else {
    // ?from=hubspot|pipedrive (estados vacíos, Cmd+K) abre directo el paso del token.
    const from = sp.from === 'hubspot' || sp.from === 'pipedrive' ? sp.from : null;
    body = (
      <>
        <FormSection setting="crm-migrate" title={t('settings.migrateTitle')} description={t('settings.migrateDesc')}>
          <CrmMigrationPanel canAdmin={admin} initialProvider={from} locale={locale} />
        </FormSection>
        <FormSection setting="crm-import" title={t('settings.importCta')} description={t('settings.importDesc')}>
          <ImportPanel />
        </FormSection>
        <FormSection setting="crm-import-history" title={t('importHistory.title')} description={t('importHistory.desc')}>
          <ImportHistory />
        </FormSection>
        <FormSection setting="crm-export" title={t('settings.exportCta')} description={t('settings.exportTagline')}>
          {canExportCrm(user) ? <ExportPanel locale={locale} workspaceId={user.id} /> : <p className="ui-help">{t('settings.exportNoPermission')}</p>}
        </FormSection>
      </>
    );
  }

  return (
    <div className="app-page ui-page crm-settings-page">
      <LegacySettingsAnchor />
      <PageHeader title={t('settings.title')} description={t('settings.subtitle')} actions={<PlatformSettingsLink locale={locale} />} />
      <SettingsTabs
        mode="query"
        param="tab"
        label={t('settings.title')}
        items={CRM_SETTINGS_TABS.map((key) => ({ key, label: t(`settings.tabs.${key}`) }))}
        className="crm-settings"
      >
        {body}
      </SettingsTabs>
    </div>
  );
}
