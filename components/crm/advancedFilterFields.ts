import type { CrmCustomFieldRow } from '@/lib/schema/types';
import { fieldOptions, filterTypeFor } from '@/lib/crm-custom-fields';
import { DEAL_TYPES } from '@/lib/crm-constants';
import { COMPANY_TYPES } from '@/lib/crm-company-props';
import { CRM_TICKET_PRIORITIES, CRM_TICKET_SOURCES, TICKET_STAGE_KINDS } from '@/lib/crm-tickets-shared';
import { ASSOC_FILTER_KEYS, objectAssocKey, OWNER_ME, OWNER_UNASSIGNED, type AssocFilterKind, type FilterFieldShape, type FilterFieldType } from '@/lib/crm-filter-model';

/**
 * Propiedades que ofrece el panel de filtros avanzados de cada listado
 * (contactos, empresas, deals, tickets y leads). Las claves son las de los mapas de lib/crm.ts
 * (CRM_FILTER_FIELDS); las propias van como `custom:<name>`. Puro: lo arman
 * las páginas server y viaja al panel como props.
 */

export interface AdvFilterOption {
  value: string;
  label: string;
}

export interface AdvFilterField {
  key: string;
  label: string;
  type: FilterFieldType;
  /** Título del grupo bajo el que aparece en el buscador de propiedades. */
  group: string;
  options?: AdvFilterOption[];
  /** Operadores, si no son todos los de su tipo. */
  ops?: string[];
}

type T = (key: string) => string;

interface Common {
  t: T;
  owners: AdvFilterOption[];
  tags: AdvFilterOption[];
  customDefs: CrmCustomFieldRow[];
}

/** Owner con "Yo" y "Sin asignar" primero. */
function ownerOptions(t: T, owners: AdvFilterOption[]): AdvFilterOption[] {
  return [
    { value: OWNER_ME, label: t('filters.me') },
    { value: OWNER_UNASSIGNED, label: t('filters.unassigned') },
    ...owners,
  ];
}

function activityFields(t: T): AdvFilterField[] {
  const group = t('filters.groupActivity');
  return [
    { key: 'lastActivity', label: t('activityDates.lastActivity'), type: 'date', group },
    { key: 'lastContacted', label: t('activityDates.lastContacted'), type: 'date', group },
    { key: 'nextActivity', label: t('activityDates.nextActivity'), type: 'date', group },
  ];
}

/** "Registros que sigo" (lib/crm-follows.ts): sí o no, para quien mira. */
function followingField(t: T, group: string): AdvFilterField {
  return { key: 'following', label: t('follow.filterField'), type: 'boolean', group, ops: ['true', 'false'] };
}

function tagField(t: T, tags: AdvFilterOption[], group: string): AdvFilterField[] {
  return tags.length ? [{ key: 'tag', label: t('filters.field.tag'), type: 'select', group, options: tags }] : [];
}

/** Las propiedades propias del objeto (`custom:<name>`), con el tipo con que el server las compara. */
export function customFilterFields(defs: CrmCustomFieldRow[], owners: AdvFilterOption[], group: string): AdvFilterField[] {
  return defs.map((cf): AdvFilterField => {
    const key = `custom:${cf.name}`;
    const type = filterTypeFor(cf.type);
    if (cf.type === 'user') return { key, label: cf.label, type, group, options: owners };
    if (type === 'select' || type === 'multiselect') {
      return { key, label: cf.label, type, group, options: fieldOptions(cf).map((o) => ({ value: o, label: o })) };
    }
    return { key, label: cf.label, type, group };
  });
}

// Las propiedades de fábrica se nombran con la clave de su objeto (contacts.form.*, …): un nombre propio del
// workspace (Ajustes › Datos) se ve también en el panel de filtros.
export function contactFilterFields(
  opts: Common & {
    companies: AdvFilterOption[];
    lifecycles: AdvFilterOption[];
    leadStatuses: AdvFilterOption[];
    sources: AdvFilterOption[];
    /** Scores por puntos (`score` el principal, `score:<id>` los demás) y por tramo (`scoreTier:<id>`). */
    scores: Array<{ key: string; label: string; tiers?: AdvFilterOption[] }>;
    staticLists?: AdvFilterOption[];
  },
): AdvFilterField[] {
  const { t } = opts;
  const group = t('filters.groupContact');
  const activity = t('filters.groupActivity');
  return [
    { key: 'name', label: t('filters.field.name'), type: 'text', group },
    { key: 'firstName', label: t('contacts.form.firstName'), type: 'text', group },
    { key: 'lastName', label: t('contacts.form.lastName'), type: 'text', group },
    { key: 'email', label: t('contacts.form.email'), type: 'text', group },
    { key: 'phone', label: t('contacts.form.phone'), type: 'text', group },
    { key: 'jobTitle', label: t('contacts.form.jobTitle'), type: 'text', group },
    { key: 'company', label: t('contacts.form.company'), type: 'select', group, options: opts.companies },
    { key: 'companyName', label: t('filters.field.companyName'), type: 'text', group },
    { key: 'lifecycle', label: t('contacts.form.lifecycle'), type: 'select', group, options: opts.lifecycles },
    { key: 'leadStatus', label: t('contacts.form.leadStatus'), type: 'select', group, options: opts.leadStatuses },
    { key: 'owner', label: t('contacts.form.owner'), type: 'select', group, options: ownerOptions(t, opts.owners) },
    followingField(t, group),
    { key: 'source', label: t('contacts.form.source'), type: 'select', group, options: opts.sources },
    { key: 'website', label: t('contacts.form.website'), type: 'text', group },
    { key: 'city', label: t('contacts.form.city'), type: 'text', group },
    { key: 'country', label: t('contacts.form.country'), type: 'text', group },
    { key: 'mobilePhone', label: t('contacts.form.mobilePhone'), type: 'text', group },
    { key: 'streetAddress', label: t('contacts.form.streetAddress'), type: 'text', group },
    { key: 'state', label: t('contacts.form.state'), type: 'text', group },
    { key: 'postalCode', label: t('contacts.form.postalCode'), type: 'text', group },
    { key: 'timeZone', label: t('contacts.form.timeZone'), type: 'text', group },
    { key: 'linkedinUrl', label: t('contacts.form.linkedinUrl'), type: 'text', group },
    ...opts.scores.map(
      (s): AdvFilterField =>
        s.tiers ? { key: s.key, label: s.label, type: 'select', group, options: s.tiers, ops: ['is', 'isnot'] } : { key: s.key, label: s.label, type: 'number', group, ops: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between'] },
    ),
    ...tagField(t, opts.tags, group),
    { key: 'created', label: t('filters.field.created'), type: 'date', group },
    { key: 'updated', label: t('filters.field.updated'), type: 'date', group },
    ...customFilterFields(opts.customDefs, opts.owners, t('filters.groupCustom')),
    ...activityFields(t),
    { key: 'daysSinceContacted', label: t('listFilters.fields.daysSinceContacted'), type: 'number', group: activity },
    { key: 'daysSinceActivity', label: t('listFilters.fields.daysSinceActivity'), type: 'number', group: activity },
    { key: 'hasOpenDeal', label: t('listFilters.fields.hasOpenDeal'), type: 'boolean', group: activity, ops: ['true', 'false'] },
    { key: 'dealCount', label: t('listFilters.fields.dealCount'), type: 'number', group: activity },
    { key: 'emailsOpened', label: t('listFilters.fields.emailsOpened'), type: 'number', group: activity },
    { key: 'emailsReplied', label: t('listFilters.fields.emailsReplied'), type: 'number', group: activity },
    { key: 'formSubmissions', label: t('listFilters.fields.formSubmissions'), type: 'number', group: activity },
    ...(opts.staticLists?.length
      ? [{ key: 'list', label: t('listFilters.fields.list'), type: 'select' as const, group: activity, options: opts.staticLists, ops: ['is', 'isnot'] }]
      : []),
  ];
}

/** "Miembro de la lista" (listas estáticas del mismo objeto), si hay alguna. */
function listField(t: T, lists: AdvFilterOption[] | undefined): AdvFilterField[] {
  return lists?.length
    ? [{ key: 'list', label: t('listFilters.fields.list'), type: 'select', group: t('filters.groupActivity'), options: lists, ops: ['is', 'isnot'] }]
    : [];
}

export function companyFilterFields(
  opts: Common & { industries: AdvFilterOption[]; lifecycles: AdvFilterOption[]; staticLists?: AdvFilterOption[] },
): AdvFilterField[] {
  const { t } = opts;
  const group = t('filters.groupCompany');
  return [
    { key: 'name', label: t('companies.form.name'), type: 'text', group },
    { key: 'domain', label: t('companies.form.domain'), type: 'text', group },
    { key: 'industry', label: t('companies.form.industry'), type: 'select', group, options: opts.industries },
    { key: 'lifecycle', label: t('companies.form.lifecycle'), type: 'select', group, options: opts.lifecycles },
    { key: 'owner', label: t('companies.form.owner'), type: 'select', group, options: ownerOptions(t, opts.owners) },
    followingField(t, group),
    { key: 'phone', label: t('companies.form.phone'), type: 'text', group },
    { key: 'website', label: t('companies.form.website'), type: 'text', group },
    { key: 'city', label: t('companies.form.city'), type: 'text', group },
    { key: 'country', label: t('companies.form.country'), type: 'text', group },
    { key: 'employees', label: t('companies.form.employees'), type: 'number', group },
    {
      key: 'companyType',
      label: t('companies.form.companyType'),
      type: 'select',
      group,
      options: COMPANY_TYPES.map((v) => ({ value: v, label: t(`enums.companyType.${v}`) })),
    },
    { key: 'annualRevenue', label: t('companies.form.annualRevenue'), type: 'number', group },
    { key: 'streetAddress', label: t('companies.form.streetAddress'), type: 'text', group },
    { key: 'state', label: t('companies.form.state'), type: 'text', group },
    { key: 'postalCode', label: t('companies.form.postalCode'), type: 'text', group },
    { key: 'timeZone', label: t('companies.form.timeZone'), type: 'text', group },
    { key: 'foundedYear', label: t('companiesEnrich.foundedYear'), type: 'number', group },
    { key: 'description', label: t('companiesEnrich.description'), type: 'text', group },
    { key: 'contactCount', label: t('filters.field.contactCount'), type: 'number', group, ops: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between'] },
    ...tagField(t, opts.tags, group),
    { key: 'created', label: t('filters.field.created'), type: 'date', group },
    { key: 'updated', label: t('filters.field.updated'), type: 'date', group },
    ...customFilterFields(opts.customDefs, opts.owners, t('filters.groupCustom')),
    ...activityFields(t),
    ...listField(t, opts.staticLists),
  ];
}

export function dealFilterFields(
  opts: Common & {
    stages: AdvFilterOption[];
    priorities: AdvFilterOption[];
    sources: AdvFilterOption[];
    currencies: AdvFilterOption[];
    forecastCategories: AdvFilterOption[];
    /** Deal type: las opciones del workspace (archivadas incluidas, para filtrar); sin ellas, las de fábrica. */
    dealTypes?: AdvFilterOption[];
    /** Listas estáticas de deals ("Miembro de la lista"). */
    staticLists?: AdvFilterOption[];
    /** Pipelines (solo para los deals asociados: el listado de deals ya está dentro de uno). */
    pipelines?: AdvFilterOption[];
  },
): AdvFilterField[] {
  const { t } = opts;
  const group = t('filters.groupDeal');
  return [
    { key: 'name', label: t('deals.form.name'), type: 'text', group },
    { key: 'amount', label: t('deals.form.amount'), type: 'number', group },
    ...(opts.pipelines ? [{ key: 'pipeline', label: t('filters.field.pipeline'), type: 'select' as const, group, options: opts.pipelines }] : []),
    { key: 'stage', label: t('deals.form.stage'), type: 'select', group, options: opts.stages },
    {
      key: 'status',
      label: t('filters.field.dealStatus'),
      type: 'select',
      group,
      options: (['open', 'won', 'lost'] as const).map((v) => ({ value: v, label: t(`filters.dealStatus.${v}`) })),
      ops: ['is', 'isnot'],
    },
    { key: 'owner', label: t('deals.form.owner'), type: 'select', group, options: ownerOptions(t, opts.owners) },
    followingField(t, group),
    { key: 'closeDate', label: t('deals.form.closeDate'), type: 'date', group },
    { key: 'priority', label: t('deals.form.priority'), type: 'select', group, options: opts.priorities },
    { key: 'source', label: t('deals.form.source'), type: 'select', group, options: opts.sources },
    { key: 'companyName', label: t('filters.field.companyName'), type: 'text', group },
    { key: 'currency', label: t('deals.form.currency'), type: 'select', group, options: opts.currencies },
    { key: 'forecastCategory', label: t('filters.field.forecastCategory'), type: 'select', group, options: opts.forecastCategories },
    { key: 'description', label: t('deals.form.description'), type: 'text', group },
    { key: 'lostReason', label: t('filters.field.lostReason'), type: 'text', group },
    {
      key: 'dealType',
      label: t('deals.form.dealType'),
      type: 'select',
      group,
      options: opts.dealTypes ?? DEAL_TYPES.map((v) => ({ value: v, label: t(`enums.dealType.${v}`) })),
    },
    { key: 'nextStep', label: t('deals.form.nextStep'), type: 'text', group },
    { key: 'wonReason', label: t('deals.form.wonReason'), type: 'text', group },
    ...tagField(t, opts.tags, group),
    { key: 'created', label: t('filters.field.created'), type: 'date', group },
    { key: 'updated', label: t('filters.field.updated'), type: 'date', group },
    { key: 'closedAt', label: t('filters.field.closedAt'), type: 'date', group },
    { key: 'timeInStage', label: t('filters.field.timeInStage'), type: 'number', group },
    ...customFilterFields(opts.customDefs, opts.owners, t('filters.groupCustom')),
    ...activityFields(t),
    ...listField(t, opts.staticLists),
  ];
}

/**
 * Las propiedades de un objeto asociado (`assoc.<objeto>.<key>`), tomadas de
 * las del propio objeto (`fields`, con sus opciones) y limitadas a las que el
 * server sabe cruzar (ASSOC_FILTER_KEYS). El nombre lleva el objeto adelante
 * ("Empresa asociada: Industria") así el chip se entiende solo.
 */
export function associatedFilterFields(
  t: T,
  kind: AssocFilterKind,
  fields: AdvFilterField[],
  labels?: AdvFilterOption[],
  extra: { customDefs?: CrmCustomFieldRow[]; owners?: AdvFilterOption[] } = {},
): AdvFilterField[] {
  const prefix = t(`filters.assoc.${kind}`);
  const group = t(`filters.groupAssoc.${kind}`);
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const props = ASSOC_FILTER_KEYS[kind].flatMap((key): AdvFilterField[] => {
    const f = byKey.get(key);
    return f ? [{ ...f, key: `assoc.${kind}.${key}`, label: `${prefix}: ${f.label}`, group }] : [];
  });
  // Etiqueta de asociación ("Empresa asociada: Etiqueta de asociación"), si el par tiene alguna.
  const label: AdvFilterField[] = labels?.length
    ? [{ key: `assoc.${kind}.label`, label: `${prefix}: ${t('filters.assocLabel')}`, type: 'select', group, options: labels }]
    : [];
  // Cuántos asociados tiene ("Cantidad de empresas asociadas").
  const count: AdvFilterField = { key: `assoc.${kind}.count`, label: t(`filters.assocCount.${kind}`), type: 'number', group, ops: COUNT_OPS };
  // Las propiedades propias del asociado que quien mira ve.
  const custom = customFilterFields(extra.customDefs ?? [], extra.owners ?? [], group).map((f) => ({
    ...f,
    key: `assoc.${kind}.${f.key}`,
    label: `${prefix}: ${f.label}`,
  }));
  return [...label, ...props, ...custom, count];
}

const COUNT_OPS = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between'];

/** Las propiedades de un lead asociado (las claves de LEAD_ASSOC_FIELDS en lib/crm.ts). */
function leadFilterFields(t: T, o: { owners: AdvFilterOption[]; sources: AdvFilterOption[]; stages: AdvFilterOption[] }): AdvFilterField[] {
  const group = '';
  return [
    { key: 'name', label: t('leads.form.name'), type: 'text', group },
    { key: 'stage', label: t('leads.form.stage'), type: 'select', group, options: o.stages },
    {
      key: 'status',
      label: t('listFilters.fields.status'),
      type: 'select',
      group,
      options: (['open', 'qualified', 'disqualified'] as const).map((v) => ({ value: v, label: t(`leads.stageKinds.${v}`) })),
      ops: ['is', 'isnot'],
    },
    { key: 'source', label: t('leads.form.source'), type: 'select', group, options: o.sources },
    { key: 'owner', label: t('leads.form.owner'), type: 'select', group, options: ownerOptions(t, o.owners) },
    { key: 'created', label: t('filters.field.created'), type: 'date', group },
  ];
}

/** Las propiedades de un ticket asociado (las claves de TICKET_ASSOC_FIELDS en lib/crm.ts). */
function ticketFilterFields(t: T, o: { owners: AdvFilterOption[]; pipelines: AssocFilterSources['pipelines'] }): AdvFilterField[] {
  const group = '';
  return [
    { key: 'name', label: t('tickets.form.name'), type: 'text', group },
    { key: 'pipeline', label: t('tickets.form.pipeline'), type: 'select', group, options: o.pipelines.map((p) => ({ value: p.id, label: p.name })) },
    { key: 'stage', label: t('tickets.form.stage'), type: 'select', group, options: stageOptionsOf(o.pipelines) },
    {
      key: 'status',
      label: t('listFilters.fields.status'),
      type: 'select',
      group,
      options: TICKET_STAGE_KINDS.map((v) => ({ value: v, label: t(`tickets.status.${v}`) })),
      ops: ['is', 'isnot'],
    },
    { key: 'priority', label: t('tickets.form.priority'), type: 'select', group, options: CRM_TICKET_PRIORITIES.map((v) => ({ value: v, label: t(`tickets.priority.${v}`) })) },
    { key: 'source', label: t('tickets.form.source'), type: 'select', group, options: CRM_TICKET_SOURCES.map((v) => ({ value: v, label: t(`tickets.source.${v}`) })) },
    { key: 'owner', label: t('tickets.form.owner'), type: 'select', group, options: ownerOptions(t, o.owners) },
    { key: 'created', label: t('filters.field.created'), type: 'date', group },
    { key: 'closedAt', label: t('tickets.columns.closed'), type: 'date', group },
  ];
}

/**
 * El panel de filtros del listado de tickets (alias t en lib/crm.ts,
 * CRM_FILTER_FIELDS.tickets): las propiedades del ticket, las propias y
 * "Miembro de la lista". Los asociados se suman con associatedFilterSets.
 */
export function ticketIndexFilterFields(opts: {
  t: T;
  owners: AdvFilterOption[];
  customDefs: CrmCustomFieldRow[];
  pipelines: AssocFilterSources['pipelines'];
  staticLists?: AdvFilterOption[];
}): AdvFilterField[] {
  const { t } = opts;
  const group = t('filters.groupTicket');
  const base = ticketFilterFields(t, { owners: opts.owners, pipelines: opts.pipelines }).map((f) => ({ ...f, group }));
  return [
    ...base.slice(0, 1),
    { key: 'description', label: t('tickets.form.description'), type: 'text', group },
    ...base.slice(1),
    { key: 'updated', label: t('filters.field.updated'), type: 'date', group },
    ...customFilterFields(opts.customDefs, opts.owners, t('filters.groupCustom')),
    ...listField(t, opts.staticLists),
  ];
}

/**
 * El panel de filtros del listado de leads (alias l, CRM_FILTER_FIELDS.leads):
 * las propiedades del lead, las propias y "Miembro de la lista".
 */
export function leadIndexFilterFields(opts: {
  t: T;
  owners: AdvFilterOption[];
  sources: AdvFilterOption[];
  stages: AdvFilterOption[];
  customDefs: CrmCustomFieldRow[];
  staticLists?: AdvFilterOption[];
}): AdvFilterField[] {
  const { t } = opts;
  const group = t('filters.groupLead');
  return [
    ...leadFilterFields(t, { owners: opts.owners, sources: opts.sources, stages: opts.stages }).map((f) => ({ ...f, group })),
    { key: 'disqualifyReason', label: t('leads.export.disqualifyReason'), type: 'text', group },
    { key: 'convertedAt', label: t('leads.export.converted'), type: 'date', group },
    { key: 'updated', label: t('filters.field.updated'), type: 'date', group },
    ...customFilterFields(opts.customDefs, opts.owners, t('filters.groupCustom')),
    ...listField(t, opts.staticLists),
  ];
}

/** Etapas de todos los pipelines para un select ("Pipeline › Etapa"). */
export function stageOptionsOf(pipelines: Array<{ name: string; stages: Array<{ id: string; name: string }> }>): AdvFilterOption[] {
  return pipelines.flatMap((p) => p.stages.map((s) => ({ value: s.id, label: pipelines.length > 1 ? `${p.name} › ${s.name}` : s.name })));
}

/** Lo que necesitan las propiedades de los objetos asociados para sus selects. */
export interface AssocFilterSources {
  owners: AdvFilterOption[];
  /** Lifecycle, lead status, fuente y prioridad: las opciones del workspace. */
  lifecycles: AdvFilterOption[];
  leadStatuses: AdvFilterOption[];
  sources: AdvFilterOption[];
  priorities: AdvFilterOption[];
  /** Industrias presentes en las empresas que ve quien mira. */
  industries: AdvFilterOption[];
  /** Pipelines que ve quien mira, con sus etapas. */
  pipelines: Array<{ id: string; name: string; stages: Array<{ id: string; name: string }> }>;
  /** Etiquetas de asociación del vínculo con cada objeto (assocLabelOptions del par). */
  labels?: Partial<Record<AssocFilterKind, AdvFilterOption[]>>;
  /** Propiedades propias que quien mira ve en cada objeto asociado. */
  customDefs?: Partial<Record<AssocFilterKind, CrmCustomFieldRow[]>>;
  /** Etapas de leads (para los leads asociados). */
  leadStages?: AdvFilterOption[];
  /** Pipelines de tickets con sus etapas (para los tickets asociados). */
  ticketPipelines?: AssocFilterSources['pipelines'];
}

/** Las propiedades de los objetos asociados de un listado, en el orden de `kinds`. */
export function associatedFilterSets(t: T, kinds: AssocFilterKind[], o: AssocFilterSources): AdvFilterField[] {
  const common: Common = { t, owners: o.owners, tags: [], customDefs: [] };
  const source: Record<AssocFilterKind, () => AdvFilterField[]> = {
    company: () => companyFilterFields({ ...common, industries: o.industries, lifecycles: o.lifecycles }),
    contact: () =>
      contactFilterFields({ ...common, companies: [], lifecycles: o.lifecycles, leadStatuses: o.leadStatuses, sources: o.sources, scores: [] }),
    deal: () =>
      dealFilterFields({
        ...common,
        stages: stageOptionsOf(o.pipelines),
        priorities: o.priorities,
        sources: o.sources,
        currencies: [],
        forecastCategories: [],
        pipelines: o.pipelines.map((p) => ({ value: p.id, label: p.name })),
      }),
    lead: () => leadFilterFields(t, { owners: o.owners, sources: o.sources, stages: o.leadStages ?? [] }),
    ticket: () => ticketFilterFields(t, { owners: o.owners, pipelines: o.ticketPipelines ?? [] }),
  };
  return kinds.flatMap((kind) =>
    associatedFilterFields(t, kind, source[kind](), o.labels?.[kind], { customDefs: o.customDefs?.[kind], owners: o.owners }),
  );
}

/** Un objeto propio del workspace, con los textos ya traducidos con su nombre (el panel no sabe interpolar). */
export interface ObjectAssocSource {
  id: string;
  /** "Vehículo asociado": va adelante de cada propiedad. */
  prefix: string;
  /** "Propiedades de vehículos asociados": el grupo del panel. */
  group: string;
  /** "Cantidad de vehículos asociados". */
  countLabel: string;
  /** Label de la propiedad primaria del objeto (vacío = el genérico "Nombre"). */
  primaryLabel: string;
  customDefs: CrmCustomFieldRow[];
  /** Las etiquetas de asociación del objeto (su juego, `custom:<id>`); sin ninguna no hay filtro por etiqueta. */
  labels?: AdvFilterOption[];
}

/** Los textos de cada objeto propio para el panel, traducidos con su nombre (`tv` = el `t` de next-intl con valores). */
export function objectAssocSources(
  objects: Array<{ id: string; singular: string; plural: string; primaryLabel: string; customDefs: CrmCustomFieldRow[]; labels?: AdvFilterOption[] }>,
  tv: (key: string, values: Record<string, string>) => string,
): ObjectAssocSource[] {
  return objects.map((o) => {
    const values = { name: o.singular, plural: o.plural };
    return {
      id: o.id,
      prefix: tv('filters.assocObject', values),
      group: tv('filters.groupAssocObject', values),
      countLabel: tv('filters.assocCountObject', values),
      primaryLabel: o.primaryLabel,
      customDefs: o.customDefs,
      labels: o.labels,
    };
  });
}

/**
 * Las propiedades de los registros de objetos propios asociados
 * (`assoc.obj:<id>.<prop>`, lib/crm-filter-model.ts OBJECT_ASSOC_KEYS): nombre,
 * owner, creación, actualización, las propiedades propias que quien mira ve y
 * la cantidad, un grupo por objeto.
 */
export function objectAssocFilterFields(t: T, objects: ObjectAssocSource[], owners: AdvFilterOption[]): AdvFilterField[] {
  return objects.flatMap((o): AdvFilterField[] => {
    const { group, prefix } = o;
    const props: AdvFilterField[] = [
      { key: 'name', label: o.primaryLabel || t('filters.field.name'), type: 'text', group },
      { key: 'owner', label: t('filters.field.owner'), type: 'select', group, options: ownerOptions(t, owners) },
      { key: 'created', label: t('filters.field.created'), type: 'date', group },
      { key: 'updated', label: t('filters.field.updated'), type: 'date', group },
      ...customFilterFields(o.customDefs, owners, group),
    ];
    // Etiqueta de asociación ("Vehículo asociado: Etiqueta de asociación"), si el objeto tiene alguna.
    const label: AdvFilterField[] = o.labels?.length
      ? [{ key: objectAssocKey(o.id, 'label'), label: `${prefix}: ${t('filters.assocLabel')}`, type: 'select', group, options: o.labels }]
      : [];
    return [
      ...label,
      ...props.map((f) => ({ ...f, key: objectAssocKey(o.id, f.key), label: `${prefix}: ${f.label}` })),
      { key: objectAssocKey(o.id, 'count'), label: o.countLabel, type: 'number', group, ops: COUNT_OPS },
    ];
  });
}

/** key → tipo y operadores, para validar el filtro de la URL contra lo que el panel ofrece. */
export function filterFieldShapes(fields: AdvFilterField[]): Record<string, FilterFieldShape> {
  const out: Record<string, FilterFieldShape> = {};
  for (const f of fields) out[f.key] = f.ops ? { type: f.type, ops: f.ops } : { type: f.type };
  return out;
}
