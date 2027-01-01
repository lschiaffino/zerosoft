import type { CrmCustomFieldRow } from '@/lib/schema/types';
import { LEAD_STATUSES, LIFECYCLE_STAGES, SOURCES } from '@/lib/crm-constants';
import type { OptionHelpers } from '@/lib/crm-property-options-shared';
import type { FilterBuilderField } from './FilterBuilder';
import { customBuilderFields } from './customFieldViews';

export interface RuleField extends FilterBuilderField {
  group: 'props' | 'custom' | 'activity';
}

interface Option {
  value: string;
  label: string;
}

/**
 * Campos que puede usar el filtro de una lista dinámica: propiedades del
 * contacto, sus campos propios y su actividad (deals abiertos, emails, días
 * desde el último contacto, formularios, listas estáticas). Las claves son las
 * de CONTACT_ADV_FIELDS / CONTACT_ACTIVITY_FIELDS en lib/crm.ts.
 */
export function listRuleFields(opts: {
  t: (key: string) => string;
  owners: Option[];
  tags: Option[];
  staticLists: Option[];
  customDefs: CrmCustomFieldRow[];
  /** Opciones de Lifecycle y Lead status del workspace (sin esto, las de fábrica). */
  options?: OptionHelpers;
}): RuleField[] {
  const { t } = opts;
  const yesNo = [
    { value: '1', label: t('common.yes') },
    { value: '0', label: t('common.no') },
  ];
  const props: RuleField[] = [
    { group: 'props', key: 'name', label: t('filters.field.name'), type: 'text' },
    { group: 'props', key: 'email', label: t('contacts.form.email'), type: 'text' },
    {
      group: 'props',
      key: 'lifecycle',
      label: t('contacts.form.lifecycle'),
      type: 'select',
      options: opts.options?.all('lifecycle') ?? LIFECYCLE_STAGES.map((v) => ({ value: v, label: t(`enums.lifecycle.${v}`) })),
    },
    {
      group: 'props',
      key: 'leadStatus',
      label: t('contacts.form.leadStatus'),
      type: 'select',
      options: opts.options?.all('leadStatus') ?? LEAD_STATUSES.map((v) => ({ value: v, label: t(`enums.leadStatus.${v}`) })),
    },
    {
      group: 'props',
      key: 'source',
      label: t('contacts.form.source'),
      type: 'select',
      options: opts.options?.all('source') ?? SOURCES.map((v) => ({ value: v as string, label: t(`enums.source.${v}`) })),
    },
    { group: 'props', key: 'owner', label: t('contacts.form.owner'), type: 'select', options: opts.owners },
    { group: 'props', key: 'score', label: t('scoring.column'), type: 'number' },
    { group: 'props', key: 'created', label: t('listFilters.fields.createdDate'), type: 'date' },
    { group: 'props', key: 'tag', label: t('listFilters.fields.tag'), type: 'select', options: opts.tags },
  ];
  const custom: RuleField[] = customBuilderFields(opts.customDefs, { yes: t('common.yes'), no: t('common.no') }, opts.owners).map(
    (f) => ({ ...f, group: 'custom' as const }),
  );
  const activity: RuleField[] = [
    { group: 'activity', key: 'lastContacted', label: t('activityDates.lastContacted'), type: 'date' },
    { group: 'activity', key: 'lastActivity', label: t('activityDates.lastActivity'), type: 'date' },
    { group: 'activity', key: 'nextActivity', label: t('activityDates.nextActivity'), type: 'date' },
    { group: 'activity', key: 'daysSinceContacted', label: t('listFilters.fields.daysSinceContacted'), type: 'number' },
    { group: 'activity', key: 'daysSinceActivity', label: t('listFilters.fields.daysSinceActivity'), type: 'number' },
    { group: 'activity', key: 'hasOpenDeal', label: t('listFilters.fields.hasOpenDeal'), type: 'select', options: yesNo },
    { group: 'activity', key: 'dealCount', label: t('listFilters.fields.dealCount'), type: 'number' },
    { group: 'activity', key: 'emailsOpened', label: t('listFilters.fields.emailsOpened'), type: 'number' },
    { group: 'activity', key: 'emailsReplied', label: t('listFilters.fields.emailsReplied'), type: 'number' },
    { group: 'activity', key: 'formSubmissions', label: t('listFilters.fields.formSubmissions'), type: 'number' },
    ...(opts.staticLists.length
      ? [{ group: 'activity' as const, key: 'list', label: t('listFilters.fields.list'), type: 'select' as const, options: opts.staticLists }]
      : []),
  ];
  return [...props, ...custom, ...activity];
}

/** Lo que piden los campos de las listas de empresas y de deals. */
interface ObjectRuleOpts {
  t: (key: string) => string;
  owners: Option[];
  tags: Option[];
  /** Otras listas estáticas del mismo objeto ("Miembro de la lista"). */
  staticLists: Option[];
  customDefs: CrmCustomFieldRow[];
}

function activityDateRules(t: (key: string) => string): RuleField[] {
  return [
    { group: 'activity', key: 'lastActivity', label: t('activityDates.lastActivity'), type: 'date' },
    { group: 'activity', key: 'lastContacted', label: t('activityDates.lastContacted'), type: 'date' },
    { group: 'activity', key: 'nextActivity', label: t('activityDates.nextActivity'), type: 'date' },
  ];
}

/** Campos propios, fechas de actividad y "Miembro de la lista" (empresas y deals). */
function sharedTail(opts: ObjectRuleOpts): RuleField[] {
  const { t } = opts;
  return [
    ...customBuilderFields(opts.customDefs, { yes: t('common.yes'), no: t('common.no') }, opts.owners).map((f) => ({ ...f, group: 'custom' as const })),
    ...activityDateRules(t),
    ...(opts.staticLists.length
      ? [{ group: 'activity' as const, key: 'list', label: t('listFilters.fields.list'), type: 'select' as const, options: opts.staticLists }]
      : []),
  ];
}

function tagRule(t: (key: string) => string, tags: Option[]): RuleField[] {
  return tags.length ? [{ group: 'props', key: 'tag', label: t('listFilters.fields.tag'), type: 'select', options: tags }] : [];
}

/**
 * Campos del filtro de una lista dinámica de empresas. Las claves son las de
 * COMPANY_ADV_FIELDS en lib/crm.ts (las mismas del filtro avanzado del índice).
 */
export function companyRuleFields(opts: ObjectRuleOpts & { industries: Option[]; lifecycles: Option[] }): RuleField[] {
  const { t } = opts;
  return [
    { group: 'props', key: 'name', label: t('companies.form.name'), type: 'text' },
    { group: 'props', key: 'domain', label: t('companies.form.domain'), type: 'text' },
    { group: 'props', key: 'industry', label: t('companies.form.industry'), type: 'select', options: opts.industries },
    { group: 'props', key: 'lifecycle', label: t('companies.form.lifecycle'), type: 'select', options: opts.lifecycles },
    { group: 'props', key: 'owner', label: t('companies.form.owner'), type: 'select', options: opts.owners },
    { group: 'props', key: 'city', label: t('companies.form.city'), type: 'text' },
    { group: 'props', key: 'country', label: t('companies.form.country'), type: 'text' },
    { group: 'props', key: 'employees', label: t('companies.form.employees'), type: 'number' },
    { group: 'props', key: 'annualRevenue', label: t('companies.form.annualRevenue'), type: 'number' },
    { group: 'props', key: 'contactCount', label: t('filters.field.contactCount'), type: 'number' },
    { group: 'props', key: 'created', label: t('listFilters.fields.createdDate'), type: 'date' },
    ...tagRule(t, opts.tags),
    ...sharedTail(opts),
  ];
}

/**
 * Campos del filtro de una lista dinámica de deals (de todos los pipelines que
 * la persona ve). Las claves son las de DEAL_ADV_FIELDS en lib/crm.ts.
 */
export function dealRuleFields(opts: ObjectRuleOpts & { pipelines: Option[]; stages: Option[]; priorities: Option[] }): RuleField[] {
  const { t } = opts;
  return [
    { group: 'props', key: 'name', label: t('deals.form.name'), type: 'text' },
    { group: 'props', key: 'amount', label: t('deals.form.amount'), type: 'number' },
    { group: 'props', key: 'pipeline', label: t('lists.pipeline'), type: 'select', options: opts.pipelines },
    { group: 'props', key: 'stage', label: t('deals.form.stage'), type: 'select', options: opts.stages },
    {
      group: 'props',
      key: 'status',
      label: t('filters.field.dealStatus'),
      type: 'select',
      options: (['open', 'won', 'lost'] as const).map((v) => ({ value: v, label: t(`filters.dealStatus.${v}`) })),
    },
    { group: 'props', key: 'owner', label: t('deals.form.owner'), type: 'select', options: opts.owners },
    { group: 'props', key: 'closeDate', label: t('deals.form.closeDate'), type: 'date' },
    { group: 'props', key: 'priority', label: t('deals.form.priority'), type: 'select', options: opts.priorities },
    { group: 'props', key: 'companyName', label: t('filters.field.companyName'), type: 'text' },
    { group: 'props', key: 'created', label: t('listFilters.fields.createdDate'), type: 'date' },
    ...tagRule(t, opts.tags),
    ...sharedTail(opts),
  ];
}

/** Lo que piden los campos de las listas de tickets y de leads (no tienen tags ni fechas de actividad). */
type OwnedRuleOpts = Omit<ObjectRuleOpts, 'tags'>;

/** Campos propios y "Miembro de la lista" (tickets y leads). */
function ownedTail(opts: OwnedRuleOpts): RuleField[] {
  const { t } = opts;
  return [
    ...customBuilderFields(opts.customDefs, { yes: t('common.yes'), no: t('common.no') }, opts.owners).map((f) => ({ ...f, group: 'custom' as const })),
    ...(opts.staticLists.length
      ? [{ group: 'activity' as const, key: 'list', label: t('listFilters.fields.list'), type: 'select' as const, options: opts.staticLists }]
      : []),
  ];
}

/**
 * Campos del filtro de una lista dinámica de tickets (de todos sus pipelines).
 * Las claves son las de TICKET_LIST_FIELDS en lib/crm.ts.
 */
export function ticketRuleFields(opts: OwnedRuleOpts & { pipelines: Option[]; stages: Option[]; priorities: Option[] }): RuleField[] {
  const { t } = opts;
  const pipeline: RuleField[] =
    opts.pipelines.length > 1 ? [{ group: 'props', key: 'pipeline', label: t('tickets.form.pipeline'), type: 'select', options: opts.pipelines }] : [];
  return [
    { group: 'props', key: 'name', label: t('tickets.form.name'), type: 'text' },
    { group: 'props', key: 'description', label: t('tickets.form.description'), type: 'text' },
    ...pipeline,
    { group: 'props', key: 'stage', label: t('tickets.form.stage'), type: 'select', options: opts.stages },
    {
      group: 'props',
      key: 'status',
      label: t('listFilters.fields.status'),
      type: 'select',
      options: (['open', 'closed'] as const).map((v) => ({ value: v, label: t(`tickets.stageKinds.${v}`) })),
    },
    { group: 'props', key: 'priority', label: t('tickets.form.priority'), type: 'select', options: opts.priorities },
    { group: 'props', key: 'owner', label: t('tickets.form.owner'), type: 'select', options: opts.owners },
    { group: 'props', key: 'created', label: t('listFilters.fields.createdDate'), type: 'date' },
    { group: 'props', key: 'closedAt', label: t('tickets.columns.closed'), type: 'date' },
    ...ownedTail(opts),
  ];
}

/**
 * Campos del filtro de una lista dinámica de leads. Las claves son las de
 * LEAD_LIST_FIELDS en lib/crm.ts.
 */
export function leadRuleFields(opts: OwnedRuleOpts & { stages: Option[] }): RuleField[] {
  const { t } = opts;
  return [
    { group: 'props', key: 'name', label: t('leads.form.name'), type: 'text' },
    { group: 'props', key: 'stage', label: t('leads.form.stage'), type: 'select', options: opts.stages },
    {
      group: 'props',
      key: 'status',
      label: t('listFilters.fields.status'),
      type: 'select',
      options: (['open', 'qualified', 'disqualified'] as const).map((v) => ({ value: v, label: t(`leads.stageKinds.${v}`) })),
    },
    { group: 'props', key: 'owner', label: t('leads.form.owner'), type: 'select', options: opts.owners },
    { group: 'props', key: 'created', label: t('listFilters.fields.createdDate'), type: 'date' },
    ...ownedTail(opts),
  ];
}

/**
 * Campos del filtro de una lista dinámica de un objeto propio: su propiedad
 * primaria (con el nombre que le puso el admin), owner, fechas, sus
 * propiedades y "Miembro de la lista". Las claves son las de
 * OBJECT_RECORD_LIST_FIELDS en lib/crm.ts.
 */
export function recordRuleFields(opts: OwnedRuleOpts & { primaryLabel: string }): RuleField[] {
  const { t } = opts;
  return [
    { group: 'props', key: 'name', label: opts.primaryLabel || t('filters.field.name'), type: 'text' },
    { group: 'props', key: 'owner', label: t('objects.owner'), type: 'select', options: opts.owners },
    { group: 'props', key: 'created', label: t('listFilters.fields.createdDate'), type: 'date' },
    { group: 'props', key: 'updated', label: t('listFilters.fields.updatedDate'), type: 'date' },
    ...ownedTail(opts),
  ];
}
