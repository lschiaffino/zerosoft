/**
 * CRM — capa de queries (server-only).
 * Sigue el patrón de lib/links.ts: getDb() singleton, WHERE builders,
 * paginación con clamp, ids crypto.randomUUID(), timestamps UTC.
 */
import { shiftReminder } from './crm-tasks-shared';
import { recordStageEntry, undoStageEntry } from './crm-stage-history';
import { stageEnteredSql, timeInStageDaysSql, timeInStageOrderSql, type TimeInStageSort } from './crm-stage-time';
import { closeDateAfterMove, closeDateAutoOf, closeDateClearOnReopenOf, closedOnCreate, stageKind, todayIn } from './crm-deal-close';
import { assertRefs, CrmRefError, isWorkspacePerson, ownedContactIds, workspaceEditRule } from './crm-refs';
import { activityBodyText, plainToMarkdown, sanitizeNoteMarkdown, type NoteFormat } from './crm-note-format';
import { deleteUploads } from './uploads';
import { dayRangeUtc, getUserTimeZone } from './user-tz';
import type { WebhookEvent } from './webhooks';
import { emitEvent } from './events';
import { emitCrmHookSoon, recordPayload } from './crm-hooks';
import {
  associateDealCompany,
  autoAssociateContactCompanies,
  listContactCompanies,
  listCompanyContacts,
  listCompanyDeals,
  listChildCompanies,
  companyAncestors,
  companyRollup,
  listDealCompanies,
  setContactPrimaryCompany,
  setParentCompany,
  syncContactPrimary,
  syncDealPrimary,
  type CompanyContactRow,
  type CompanyDealRow,
  type CompanyRollup,
  type ContactCompanyRow,
  type DealCompanyRow,
} from './crm-assoc';
import { tagCondition } from './crm-tags';
import {
  CUSTOM_NAME,
  appendAdvancedFilters,
  buildRuleCondition,
  compileFilterModel,
  dayStartUtc,
  escapeLike,
  parseFilterRules,
  type AdvancedFieldDef,
  type FilterCond,
  type FilterEnv,
  type FilterFieldType,
  type FilterModel,
  type FilterRule,
} from './crm-filters';
import { filterTypeFor, UNIQUE_FIELD_TYPES } from './crm-custom-fields';
import { ASSOC_FILTER_KEYS, MAX_LIST_GROUPS, OBJECT_ASSOC_ID, OWNER_UNASSIGNED, type AssocFilterKind, type NestedFilter } from './crm-filter-model';
export { ASSOC_FILTER_KEYS, type AssocFilterKind } from './crm-filter-model';
import { assertUniqueCustom, hasDuplicateValues, isUniqueEntity } from './crm-unique';
import { trashRecords } from './crm-trash';
import { isCoreListEntity, listEntityOf, listKeyOf, listObjectIdOf, type ListEntity, type ListKey } from './crm-list-shared';
import { changedFields } from './crm-workflow-rules';
import { nextRepeatDue, type TaskRepeat } from './crm-task-repeat';
import { cleanPriority, storeTaskStatus, taskStatusOf, type TaskPriority, type TaskStatus } from './tasks-shared';
import { activityDateOrder, ACTIVITY_DATE_SORTS, type ActivityDateSort } from './crm-activity-dates';
import { combineOrders, extraSortOrder, orderWithThenBy, sortColumn, type ExtraSort } from './crm-list-sort';
import { missingRequiredFields, normalizeRequiredFields, parseRequiredFields } from './crm-stage-rules';
import { deleteConditionsForField } from './crm-property-conditions';
import { ensureCalcFresh, syncCalcState } from './crm-calc';
import {
  canCreateInStage,
  createRuleOf,
  editRuleOf,
  hasPipelineRules,
  pipelineRulesOf,
  pipelineRuleViolation,
  serializeAccessRule,
  editRuleNamesTeams,
  serializeStageRule,
  stageLockedFor,
  type PipelineAccessRule,
  type PipelineRuleViolation,
  type PipelineRules,
  type StageEditRuleInput,
  type StageRule,
} from './crm-pipeline-rules';

export { ACTIVITY_DATE_SORTS, type ActivityDateSort };
import { activityScopeSql, canSeePipeline, inlineScopeSql, ownerScopeSql, salesTeamIdsOf, type OwnerScope } from './crm-visibility';
import { visibleScoreSql, type VisibleScoreRules } from './crm-field-perms';
import { maskPrivateRefs, PRIVATE_REFS, type PrivateRefFlags } from './crm-record-scope';
import type { ChatReader } from './crm-chat-privacy';
import {
  additionalEmailLikeSql,
  assertEmailsFree,
  cleanAdditionalEmails,
  cleanContactEmail,
  ContactEmailTakenError,
  dropAdditionalEmail,
  emailFreeSql,
  emailKey,
  findContactByEmail,
  listAdditionalEmails,
  sameContactEmail,
  setAdditionalEmails,
} from './crm-contact-email';
import { baseAmountSql, getCrmSettings } from './crm-currency';
import {
  ensureMigrated,
  getClient,
  getDb,
  txDb,
  type CrmActivityRow,
  type CrmCompanyRow,
  type CrmContactRow,
  type CrmCustomFieldRow,
  type CrmCustomFieldType,
  type CrmDealRow,
  type CrmLeadRow,
  type CrmObjectRecordRow,
  type CrmTicketRow,
  type CrmEmailRow,
  type CrmListRow,
  type CrmPipelineRow,
  type CrmPropertyEventRow,
  type CrmSavedReportRow,
  type CrmStageRow,
  type CrmTaskProjectRow,
  type CrmTaskFileRow,
  type Db,
} from './db';

// ---------- Constantes ----------

import { assertOptionValues, defaultOptionValue, listOptionSets } from './crm-property-options';
import { CONTACT_EXTRA_COL_OF, cleanTimeZone, contactPropOrders, type ContactPropSort } from './crm-contact-props';
import { COMPANY_EXTRA_COL_OF, cleanAnnualRevenue, cleanCompanyType } from './crm-company-props';
import { companyDomainFromEmailDomain, companyNameFromDomain } from './crm-auto-company';

import {
  ACTIVITY_TYPES,
  LIFECYCLE_STAGES,
  LEAD_STATUSES,
  PRIORITIES,
  SOURCES,
  type ActivityType,
  type LeadStatus,
  type LifecycleStage,
  type Priority,
  type Source,
  type TaskKind,
} from './crm-constants';

export {
  ACTIVITY_TYPES,
  LIFECYCLE_STAGES,
  LEAD_STATUSES,
  PRIORITIES,
  SOURCES,
  type ActivityType,
  type LeadStatus,
  type LifecycleStage,
  type Priority,
  type Source,
};

// ---------- Helpers ----------

function activityDateOrders(alias: string): Record<ActivityDateSort, string> {
  return {
    last_activity: activityDateOrder(alias, 'lastActivity', 'desc'),
    last_activity_asc: activityDateOrder(alias, 'lastActivity', 'asc'),
    last_contacted: activityDateOrder(alias, 'lastContacted', 'desc'),
    last_contacted_asc: activityDateOrder(alias, 'lastContacted', 'asc'),
    next_activity: activityDateOrder(alias, 'nextActivity', 'asc'),
    next_activity_desc: activityDateOrder(alias, 'nextActivity', 'desc'),
  };
}

/** Campos de filtro avanzado para las fechas de actividad. */
function activityDateAdvFields(alias: string): Record<string, AdvancedFieldDef> {
  return {
    lastActivity: { expr: `${alias}.last_activity_at`, type: 'date' },
    lastContacted: { expr: `${alias}.last_contacted_at`, type: 'date' },
    nextActivity: { expr: `${alias}.next_activity_at`, type: 'date' },
    created: { expr: `${alias}.created_at`, type: 'date', date: 'utc' },
    updated: { expr: `${alias}.updated_at`, type: 'date', date: 'utc' },
    owner: { expr: `${alias}.owner_id`, type: 'select', owner: true },
  };
}

/** Timestamp UTC 'YYYY-MM-DD HH:MM:SS' (mismo formato que datetime('now')). */
function now(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

/** Inicio y fin del día de hoy (UTC) en formato de la DB. */
/** "Hoy" en la zona horaria de quien mira (cookie tz), como rango UTC de la DB. */
async function todayRange(): Promise<{ start: string; end: string }> {
  return dayRangeUtc(await getUserTimeZone());
}

// ============================================================
// ADVANCED FILTERS (query param `filters`)
// El modelo vive en lib/crm-filter-model.ts y el compilador a SQL en
// lib/crm-filters.ts; acá quedan los mapas de propiedades de cada objeto.
// ============================================================

export {
  appendAdvancedFilters,
  buildRuleCondition,
  parseFilterRules,
  type AdvancedFieldDef,
  type FilterEnv,
  type FilterFieldType,
  type FilterModel,
  type FilterRule,
};

/** Dispara workflows habilitados para un evento. Import dinámico evita dependencia circular. */
async function fireEvent(
  userId: string,
  event: {
    type: import('./crm-workflows').TriggerType;
    entity: 'contact' | 'company' | 'deal' | 'task' | 'email';
    entityId: string;
    payload?: Record<string, unknown>;
  },
): Promise<void> {
  // Lead scoring primero (reglas de propiedad): los workflows ven el score nuevo.
  if (event.entity === 'contact' && (event.type === 'contact_created' || event.type === 'contact_updated')) {
    const { recalcContactScoreSafe } = await import('./crm-scoring');
    await recalcContactScoreSafe(userId, event.entityId);
  }
  // Lifecycle automático (C2): Opportunity al crear un deal, Customer al ganarlo. Nunca tira.
  if (event.entity === 'deal' && (event.type === 'deal_created' || event.type === 'deal_won')) {
    const { advanceLifecycleForDeal } = await import('./crm-lifecycle-auto');
    await advanceLifecycleForDeal(userId, event.entityId, event.type);
    // Un deal que se crea ya ganado también lleva a Customer.
    if (event.type === 'deal_created') {
      const won = await getDb()
        .prepare('SELECT 1 FROM crm_deals d JOIN crm_stages s ON s.id = d.stage_id WHERE d.id = ? AND d.user_id = ? AND s.is_won = 1')
        .get(event.entityId, userId);
      if (won) await advanceLifecycleForDeal(userId, event.entityId, 'deal_won');
    }
  }
  try {
    const mod = await import('./crm-workflows');
    await mod.runWorkflowsForEvent(userId, event);
  } catch {
    /* no debe bloquear la operación principal */
  }
  const hook = CRM_WEBHOOK_EVENTS[event.type];
  if (hook) {
    try {
      const table = event.entity === 'contact' ? 'crm_contacts' : 'crm_deals';
      const row = (await getDb()
        .prepare(`SELECT * FROM ${table} WHERE id = ? AND user_id = ?`)
        .get(event.entityId, userId)) as ({ user_id: string; custom?: string } & Record<string, unknown>) | undefined;
      if (row) {
        const { user_id: _owner, ...rest } = row;
        const data = {
          ...rest,
          custom: parseCustom((rest.custom as string | undefined) ?? null),
          ...(event.payload ? { change: event.payload } : {}),
        };
        // Cada webhook y flow recibe lo que ve quien lo creó (sin campos ocultos ni registros fuera de su alcance).
        const { crmPersonalizer } = await import('./crm-event-privacy');
        await emitEvent(userId, hook, data, { personalize: crmPersonalizer(userId, hook, data), appsData: data });
      }
    } catch {
      /* el webhook nunca bloquea la operación */
    }
  }
}

/** Dispara workflows (+ webhook si corresponde) de un evento del CRM. Lo usan los quotes. */
export const fireCrmEvent = fireEvent;

/** company.created / company.updated: cada webhook con lo que ve quien lo creó. */
async function emitCompanyHook(userId: string, event: 'company.created' | 'company.updated', company: Record<string, unknown>): Promise<void> {
  const data = recordPayload(company);
  const { crmPersonalizer } = await import('./crm-event-privacy');
  await emitCrmHookSoon(userId, event, data, crmPersonalizer(userId, event, data));
}

/** Eventos del CRM que también salen como webhooks (lib/webhooks.ts). */
const CRM_WEBHOOK_EVENTS: Partial<Record<import('./crm-workflows').TriggerType, Extract<WebhookEvent, import('./flow-schema').FlowEventType>>> = {
  contact_created: 'contact.created',
  contact_updated: 'contact.updated',
  deal_created: 'deal.created',
  deal_updated: 'deal.updated',
  deal_stage_changed: 'deal.stage_changed',
  deal_won: 'deal.won',
  deal_lost: 'deal.lost',
};

/** Parsea la columna custom (JSON object) sin romper ante datos corruptos. */
export function parseCustom(json: string | null): Record<string, unknown> {
  if (!json) return {};
  try {
    const value: unknown = JSON.parse(json);
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function parseJsonObject(json: string | null): Record<string, unknown> {
  return parseCustom(json);
}

/**
 * Convierte un objeto camelCase (solo claves presentes y !== undefined) en
 * pares [columna, valor] listos para un UPDATE. `custom` se serializa a JSON.
 */
function toColumnValues(
  cols: Record<string, string>,
  data: Record<string, unknown>,
): Array<[string, string | number | null]> {
  const out: Array<[string, string | number | null]> = [];
  for (const [key, col] of Object.entries(cols)) {
    if (!(key in data)) continue;
    const v = data[key];
    if (v === undefined) continue;
    if (key === 'custom') out.push([col, JSON.stringify(v ?? {})]);
    else out.push([col, v as string | number | null]);
  }
  return out;
}

/** Normaliza cualquier valor de BD a string para comparar en el audit. */
function normValue(v: unknown): string {
  if (v === null || v === undefined) return '';
  return String(v);
}

/**
 * Inserta una fila de audit por cada propiedad de `sets` que cambió
 * respecto de `before` (la fila completa pre-UPDATE). La columna `custom`
 * se compara clave por clave para evitar loguear el blob JSON entero.
 */
async function logPropertyEvents(
  userId: string,
  entity: 'contact' | 'company' | 'deal',
  entityId: string,
  before: Record<string, unknown>,
  sets: Array<[string, string | number | null]>,
  actorEmail: string,
  db: Db = getDb(),
): Promise<void> {
  const ins = db.prepare(
    `INSERT INTO crm_property_events
       (id, user_id, entity, entity_id, field, old_value, new_value, actor_email)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  // Cada propiedad que cambia sale como <entity>.property_changed (webhooks y apps).
  const changed: Array<{ property: string; oldValue: string | null; newValue: string | null }> = [];
  for (const [col, value] of sets) {
    if (col === 'custom') {
      const oldCustom = parseCustom(normValue(before[col]));
      const newCustom = parseCustom(normValue(value));
      const keys = new Set([...Object.keys(oldCustom), ...Object.keys(newCustom)]);
      for (const k of keys) {
        const oldV = normValue(oldCustom[k]);
        const newV = normValue(newCustom[k]);
        if (oldV !== newV) {
          await ins.run(
            crypto.randomUUID(),
            userId,
            entity,
            entityId,
            `custom.${k}`,
            oldV,
            newV,
            actorEmail,
          );
          changed.push({ property: `custom.${k}`, oldValue: oldV, newValue: newV });
        }
      }
      continue;
    }
    const oldV = normValue(before[col]);
    const newV = normValue(value);
    if (oldV !== newV) {
      await ins.run(crypto.randomUUID(), userId, entity, entityId, col, oldV, newV, actorEmail);
      changed.push({ property: col, oldValue: oldV, newValue: newV });
    }
  }
  if (!changed.length) return;
  const { crmPersonalizer } = await import('./crm-event-privacy');
  for (const c of changed) {
    const event = `${entity}.property_changed` as const;
    const data = { objectType: entity, id: entityId, ...c, changedBy: actorEmail || null };
    await emitCrmHookSoon(userId, event, data, crmPersonalizer(userId, event, data));
  }
}

export async function listPropertyEvents(
  userId: string,
  entity: 'contact' | 'company' | 'deal',
  entityId: string,
  limit = 50,
): Promise<(CrmPropertyEventRow & { new_company_name: string | null; old_company_name: string | null })[]> {
  return (await getDb()
    .prepare(
      `SELECT e.*,
        nco.name AS new_company_name,
        oco.name AS old_company_name
       FROM crm_property_events e
       LEFT JOIN crm_companies nco
         ON e.field = 'company_id' AND nco.id = e.new_value
       LEFT JOIN crm_companies oco
         ON e.field = 'company_id' AND oco.id = e.old_value
       WHERE e.user_id = ? AND e.entity = ? AND e.entity_id = ?
       ORDER BY e.created_at DESC, e.rowid DESC
       LIMIT ?`,
    )
    .all(userId, entity, entityId, limit)) as (CrmPropertyEventRow & {
    new_company_name: string | null;
    old_company_name: string | null;
  })[];
}

// ============================================================
// CONTACTS
// ============================================================

/**
 * Rango de días de los filtros rápidos de fecha (creación, última actividad) sobre una columna UTC:
 * desde el comienzo de `from` hasta el comienzo del día siguiente a `to`, en la zona horaria de la
 * persona (como el filtro avanzado). Sin zona, UTC. Un día mal formado no filtra.
 */
function appendDayRange(where: string[], args: Array<string | number>, col: string, from: string | undefined, to: string | undefined, timeZone: string | undefined): void {
  const tz = timeZone || 'UTC';
  const isDay = (v: string | undefined): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
  if (isDay(from)) {
    where.push(`${col} IS NOT NULL AND ${col} >= ?`);
    args.push(dayStartUtc(from, tz));
  }
  if (isDay(to)) {
    const next = new Date(Date.parse(`${to}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    where.push(`${col} IS NOT NULL AND ${col} < ?`);
    args.push(dayStartUtc(next, tz));
  }
}

export interface ContactFilter {
  q?: string;
  lifecycle?: string;
  leadStatus?: string;
  source?: string;
  companyId?: string;
  owner?: string;
  createdFrom?: string;
  createdTo?: string;
  /** Fecha de última actividad, días YYYY-MM-DD inclusive en la zona de `filterEnv` (filtro rápido). */
  activityFrom?: string;
  activityTo?: string;
  /** Sin ninguna actividad registrada (opción "Sin actividad" del filtro rápido). */
  activityNone?: boolean;
  /** Id de tag: solo contactos con ese tag. */
  tag?: string;
  custom?: Record<string, string>;
  /** Filtro avanzado: el modelo con grupos (lib/crm-filter-model.ts) o la lista plana de reglas. */
  filters?: FilterCond[] | FilterModel | NestedFilter;
  /** Cómo se combinan las reglas de una lista plana: todas (AND) o cualquiera (OR). */
  filtersMatch?: 'all' | 'any';
  /** Quién mira y su zona horaria ("yo", fechas relativas); `strictCustom` rechaza propiedades propias desconocidas. */
  filterEnv?: FilterEnv & { strictCustom?: boolean };
  /** Tipos de los custom fields (para operadores correctos en reglas `custom:*`). */
  customTypes?: Record<string, FilterFieldType>;
  /** Visibilidad por owner (lib/crm-visibility.ts). null/undefined = todo. */
  ownerScope?: OwnerScope;
  /**
   * Reglas de score que ve quien pide, si tiene campos ocultos
   * (hiddenFieldsFor('contacts').scoreRules): el orden y los filtros por score
   * usan el total que esa persona ve, no el guardado.
   */
  scoreRules?: VisibleScoreRules;
  sort?: 'newest' | 'oldest' | 'name' | 'name_desc' | 'email' | 'email_desc' | 'score' | 'score_asc' | ActivityDateSort | ContactPropSort | ExtraSort;
  /** "Después por": desempata `sort` (otro valor de los mismos; el de la misma columna no cuenta). */
  sort2?: string;
  page?: number;
  pageSize?: number;
}

export type ContactListRow = CrmContactRow & { company_name: string | null } & PrivateRefFlags;

/** La empresa primaria de un contacto que la persona no ve sale como "Registro privado". */
const CONTACT_LIST_REFS = [PRIVATE_REFS.company(['company_name'])] as const;

/** Días desde una fecha de la DB (nunca = 100000, así "hace más de N días" incluye a los que nunca tuvieron). */
function daysSince(col: string): string {
  return `CAST(julianday('now') - julianday(COALESCE(${col}, '1700-01-01')) AS INTEGER)`;
}

/**
 * Filtros de actividad del contacto (listas dinámicas y filtro avanzado):
 * deals abiertos, emails abiertos o respondidos, formularios enviados y días
 * desde el último contacto o actividad.
 */
export const CONTACT_ACTIVITY_FIELDS: Record<string, AdvancedFieldDef> = {
  hasOpenDeal: {
    expr: `EXISTS (SELECT 1 FROM crm_deal_contacts xdc JOIN crm_deals xd ON xd.id = xdc.deal_id
      JOIN crm_stages xs ON xs.id = xd.stage_id WHERE xdc.contact_id = c.id AND xs.is_won = 0 AND xs.is_lost = 0)`,
    type: 'boolean',
  },
  dealCount: { expr: '(SELECT COUNT(*) FROM crm_deal_contacts xdc WHERE xdc.contact_id = c.id)', type: 'number' },
  emailsOpened: {
    expr: `(SELECT COUNT(*) FROM crm_email_contacts xec JOIN crm_emails xe ON xe.id = xec.email_id
      WHERE xec.contact_id = c.id AND xe.open_count > 0)`,
    type: 'number',
  },
  emailsReplied: {
    expr: `(SELECT COUNT(*) FROM crm_email_contacts xec JOIN crm_emails xe ON xe.id = xec.email_id
      WHERE xec.contact_id = c.id AND xe.replied_at IS NOT NULL)`,
    type: 'number',
  },
  formSubmissions: { expr: '(SELECT COUNT(*) FROM crm_form_submissions xf WHERE xf.contact_id = c.id)', type: 'number' },
  daysSinceContacted: { expr: daysSince('c.last_contacted_at'), type: 'number' },
  daysSinceActivity: { expr: daysSince('c.last_activity_at'), type: 'number' },
};

/**
 * Los filtros por empresa (nombre e id) con el alcance de la persona: una
 * empresa que no ve no matchea (si no, filtrar por ella delataría la asociación).
 */
function scopedCompanyNameFields(fields: Record<string, AdvancedFieldDef>, scope: OwnerScope | undefined): Record<string, AdvancedFieldDef> {
  if (!scope || !fields.companyName) return fields;
  const inScope = (alias: string) => inlineScopeSql(alias, scope);
  const expr = fields.companyName.expr.replace(/\)\s*$/, ` AND ${inScope('xco')})`);
  const out: Record<string, AdvancedFieldDef> = { ...fields, companyName: { ...fields.companyName, expr } };
  // Por id de empresa, igual: una que no ve cuenta como sin empresa (filtrar por su id no dice quién está ahí).
  const company = fields.company;
  if (company && /^[a-z]+\.company_id$/.test(company.expr)) {
    out.company = { ...company, expr: `(SELECT xcv.id FROM crm_companies xcv WHERE xcv.id = ${company.expr} AND ${inScope('xcv')})` };
  }
  return out;
}

/**
 * Recuentos de asociados del filtro avanzado (contactos de una empresa, deals
 * de un contacto, tiene un deal abierto) con el alcance de quien mira, como
 * la columna Contactos de empresas: cuentan los registros que la persona ve.
 */
function scopedAssocCountFields(fields: Record<string, AdvancedFieldDef>, scope: OwnerScope | undefined): Record<string, AdvancedFieldDef> {
  if (!scope || !(fields.contactCount || fields.dealCount || fields.hasOpenDeal)) return fields;
  // Con pipelines ocultos, los deals de esos pipelines tampoco cuentan.
  const inScope = (a: string) => inlineScopeSql(a, scope);
  const out = { ...fields };
  if (out.contactCount) {
    out.contactCount = {
      ...out.contactCount,
      expr: `(SELECT COUNT(*) FROM crm_contact_companies xct JOIN crm_contacts xcc ON xcc.id = xct.contact_id WHERE xct.company_id = co.id AND ${inScope('xcc')})`,
    };
  }
  if (out.dealCount) {
    out.dealCount = {
      ...out.dealCount,
      expr: `(SELECT COUNT(*) FROM crm_deal_contacts xdc JOIN crm_deals xdd ON xdd.id = xdc.deal_id WHERE xdc.contact_id = c.id AND ${inScope('xdd')})`,
    };
  }
  if (out.hasOpenDeal) out.hasOpenDeal = { ...out.hasOpenDeal, expr: out.hasOpenDeal.expr.replace(/\)\s*$/, ` AND ${inScope('xd')})`) };
  return out;
}

const CONTACT_ADV_FIELDS: Record<string, AdvancedFieldDef> = {
  name: { expr: "trim(c.first_name || ' ' || c.last_name)", type: 'text' },
  firstName: { expr: 'c.first_name', type: 'text' },
  lastName: { expr: 'c.last_name', type: 'text' },
  email: { expr: 'c.email', type: 'text' },
  phone: { expr: 'c.phone', type: 'text' },
  jobTitle: { expr: 'c.job_title', type: 'text' },
  website: { expr: 'c.website', type: 'text' },
  city: { expr: 'c.city', type: 'text' },
  country: { expr: 'c.country', type: 'text' },
  mobilePhone: { expr: 'c.mobile_phone', type: 'text' },
  streetAddress: { expr: 'c.street_address', type: 'text' },
  state: { expr: 'c.state', type: 'text' },
  postalCode: { expr: 'c.postal_code', type: 'text' },
  timeZone: { expr: 'c.time_zone', type: 'text' },
  linkedinUrl: { expr: 'c.linkedin_url', type: 'text' },
  company: { expr: 'c.company_id', type: 'select' },
  // El nombre de la empresa principal (con alcance: scopedCompanyNameFields).
  companyName: { expr: '(SELECT xco.name FROM crm_companies xco WHERE xco.id = c.company_id)', type: 'text' },
  lifecycle: { expr: 'c.lifecycle_stage', type: 'select' },
  leadStatus: { expr: 'c.lead_status', type: 'select' },
  source: { expr: 'c.source', type: 'select' },
  score: { expr: 'c.score', type: 'number' },
  ...activityDateAdvFields('c'),
  ...CONTACT_ACTIVITY_FIELDS,
};

/** Agrega la condición de visibilidad por owner al WHERE. */
function appendOwnerScope(
  where: string[],
  args: Array<string | number>,
  alias: string,
  scope: OwnerScope | undefined,
): void {
  const cond = ownerScopeSql(alias, scope);
  if (!cond.sql) return;
  where.push(cond.sql);
  args.push(...cond.args);
}

/** "Nombre Apellido" del contacto: buscar el nombre completo encuentra a la persona (no solo cada parte). */
const CONTACT_FULL_NAME = "(COALESCE(c.first_name, '') || ' ' || COALESCE(c.last_name, ''))";

function buildContactWhere(
  userId: string,
  f: ContactFilter,
): { where: string; args: Array<string | number> } {
  const where: string[] = ['c.user_id = ?'];
  const args: Array<string | number> = [userId];
  if (f.q) {
    const like = `%${escapeLike(f.q)}%`;
    // Cualquier email del contacto: el principal o uno adicional.
    where.push(
      `(${CONTACT_FULL_NAME} LIKE ? ESCAPE '\\' OR c.email LIKE ? ESCAPE '\\' OR ${additionalEmailLikeSql('c')})`,
    );
    args.push(like, like, like);
  }
  if (f.lifecycle) {
    where.push('c.lifecycle_stage = ?');
    args.push(f.lifecycle);
  }
  if (f.leadStatus) {
    where.push('c.lead_status = ?');
    args.push(f.leadStatus);
  }
  if (f.source) {
    where.push('c.source = ?');
    args.push(f.source);
  }
  if (f.companyId) {
    // Cualquier asociación (no solo la primaria).
    where.push('EXISTS (SELECT 1 FROM crm_contact_companies xcc WHERE xcc.contact_id = c.id AND xcc.company_id = ?)');
    args.push(f.companyId);
  }
  if (f.tag) {
    where.push(tagCondition('c', 'contact'));
    args.push(f.tag);
  }
  if (f.owner === OWNER_UNASSIGNED) {
    // Sin owner (filtro rápido "Sin owner"), como la regla del filtro avanzado.
    where.push("(c.owner_id IS NULL OR c.owner_id = '')");
  } else if (f.owner) {
    where.push('c.owner_id = ?');
    args.push(f.owner);
  }
  appendDayRange(where, args, 'c.created_at', f.createdFrom, f.createdTo, f.filterEnv?.timeZone);
  appendDayRange(where, args, 'c.last_activity_at', f.activityFrom, f.activityTo, f.filterEnv?.timeZone);
  if (f.activityNone) where.push('c.last_activity_at IS NULL');
  if (f.custom) {
    // Filtros rápidos por propiedad propia (`custom_<name>` en "Más filtros"), como en empresas y deals.
    for (const [name, value] of Object.entries(f.custom)) {
      if (!value || !CUSTOM_NAME.test(name)) continue;
      where.push(`json_extract(c.custom, '$.${name}') = ?`);
      args.push(value);
    }
  }
  appendAdvancedFilters(where, args, 'c', scopedFilterFields(CRM_FILTER_FIELDS.contacts.fields, f.ownerScope), f.filters, f.customTypes, f.filtersMatch, {
    ...f.filterEnv,
    scoreRules: f.scoreRules,
  });
  appendOwnerScope(where, args, 'c', f.ownerScope);
  return { where: where.join(' AND '), args };
}

const CONTACT_ORDER: Record<Exclude<NonNullable<ContactFilter['sort']>, ExtraSort>, string> = {
  newest: 'c.created_at DESC, c.rowid DESC',
  oldest: 'c.created_at ASC, c.rowid ASC',
  name: "c.first_name COLLATE NOCASE ASC, c.last_name COLLATE NOCASE ASC, c.id",
  name_desc: "c.first_name COLLATE NOCASE DESC, c.last_name COLLATE NOCASE DESC, c.id",
  email: "c.email COLLATE NOCASE ASC, c.id",
  email_desc: "c.email COLLATE NOCASE DESC, c.id",
  score: 'c.score DESC, c.created_at DESC, c.rowid DESC',
  score_asc: 'c.score ASC, c.created_at DESC, c.rowid DESC',
  ...activityDateOrders('c'),
  // Celular, dirección, provincia, código postal, zona horaria y LinkedIn (columnas de la tabla).
  ...contactPropOrders('c'),
};

/** ORDER BY de un valor de orden de contactos (null si no lo conoce): el score, el que ve quien pide (ContactFilter.scoreRules). */
function contactSortOrder(sort: string, f: ContactFilter): string | null {
  const custom = extraSortOrder('c', sort, f.customTypes);
  if (custom) return custom;
  if (f.scoreRules && (sort === 'score' || sort === 'score_asc')) {
    return `${visibleScoreSql('c.score', 'c.score_breakdown', f.scoreRules)} ${sort === 'score' ? 'DESC' : 'ASC'}, c.created_at DESC, c.rowid DESC`;
  }
  return Object.hasOwn(CONTACT_ORDER, sort) ? CONTACT_ORDER[sort as keyof typeof CONTACT_ORDER] : null;
}

/** ORDER BY del listado de contactos: `sort` y, si hay, `sort2` para los empates. */
function contactOrder(f: ContactFilter): string {
  return orderWithThenBy(f.sort, f.sort2, (s) => contactSortOrder(s, f), CONTACT_ORDER.newest);
}

export async function listContacts(
  userId: string,
  f: ContactFilter,
): Promise<{ rows: ContactListRow[]; total: number }> {
  const db = getDb();
  // Propiedades calculadas al día antes de leer (lib/crm-calc.ts).
  await ensureCalcFresh(userId, db);
  const { where, args } = buildContactWhere(userId, f);
  const total = (
    (await db.prepare(`SELECT COUNT(*) AS c FROM crm_contacts c WHERE ${where}`).get(...args)) as {
      c: number;
    }
  ).c;
  const pageSize = Math.min(Math.max(f.pageSize ?? 25, 1), 100);
  const pages = Math.max(Math.ceil(total / pageSize), 1);
  const page = Math.min(Math.max(f.page ?? 1, 1), pages);
  const order = contactOrder(f);
  const rows = (await db
    .prepare(
      `SELECT c.*, co.name AS company_name
       FROM crm_contacts c
       LEFT JOIN crm_companies co ON co.id = c.company_id
       WHERE ${where}
       ORDER BY ${order}
       LIMIT ? OFFSET ?`,
    )
    .all(...args, pageSize, (page - 1) * pageSize)) as ContactListRow[];
  return { rows: await maskPrivateRefs(userId, rows, CONTACT_LIST_REFS, f.ownerScope, db), total };
}

/**
 * Ids de los contactos que cumplen el filtro, en el orden del listado, hasta
 * `cap` (seleccionar todos los que coinciden, exportar la vista). El filtro
 * trae el alcance de quien pide (`ownerScope`): nunca sale uno que no ve.
 */
export async function listContactIds(userId: string, f: ContactFilter, cap: number): Promise<{ ids: string[]; total: number }> {
  const db = getDb();
  // Propiedades calculadas al día antes de leer (lib/crm-calc.ts).
  await ensureCalcFresh(userId, db);
  const { where, args } = buildContactWhere(userId, f);
  const total = ((await db.prepare(`SELECT COUNT(*) AS c FROM crm_contacts c WHERE ${where}`).get(...args)) as { c: number }).c;
  const order = contactOrder(f);
  const rows = (await db
    .prepare(`SELECT c.id FROM crm_contacts c WHERE ${where} ORDER BY ${order} LIMIT ?`)
    .all(...args, Math.max(0, Math.floor(cap)))) as Array<{ id: string }>;
  return { ids: rows.map((r) => r.id), total };
}

/** `assoc_label`: label de la asociación deal ↔ contacto ('' = sin label). */
export type ContactDealRow = CrmDealRow & { stage_name: string; pipeline_name: string; assoc_label: string; assoc_labels: string };

export interface ContactDetail {
  contact: CrmContactRow;
  /** Empresa primaria (= contact.company_id). */
  company: CrmCompanyRow | null;
  /** Todas las empresas asociadas (primaria primero) con su label. */
  companies: ContactCompanyRow[];
  deals: ContactDealRow[];
  lists: CrmListRow[];
  /** Emails adicionales (el principal es contact.email), en el orden en que se agregaron. */
  additionalEmails: string[];
}

export async function getContact(userId: string, id: string): Promise<ContactDetail | null> {
  const db = getDb();
  // Propiedades calculadas al día antes de leer (lib/crm-calc.ts).
  await ensureCalcFresh(userId, db);
  const contact = (await db
    .prepare('SELECT * FROM crm_contacts WHERE id = ? AND user_id = ?')
    .get(id, userId)) as CrmContactRow | undefined;
  if (!contact) return null;
  const company = contact.company_id
    ? ((await db
        .prepare('SELECT * FROM crm_companies WHERE id = ? AND user_id = ?')
        .get(contact.company_id, userId)) as
        | CrmCompanyRow
        | undefined) ?? null
    : null;
  const deals = (await db
    .prepare(
      `SELECT d.*, s.name AS stage_name, p.name AS pipeline_name, dc.label AS assoc_label, dc.labels AS assoc_labels
       FROM crm_deals d
       JOIN crm_deal_contacts dc ON dc.deal_id = d.id
       LEFT JOIN crm_stages s ON s.id = d.stage_id
       LEFT JOIN crm_pipelines p ON p.id = d.pipeline_id
       WHERE dc.contact_id = ? AND d.user_id = ?
       ORDER BY d.created_at DESC`,
    )
    .all(id, userId)) as ContactDealRow[];
  const lists = (await db
    .prepare(
      `SELECT l.* FROM crm_lists l
       JOIN crm_list_members m ON m.list_id = l.id
       WHERE m.contact_id = ? AND l.user_id = ?
       ORDER BY l.name ASC`,
    )
    .all(id, userId)) as CrmListRow[];
  const companies = await listContactCompanies(userId, id, db);
  const additionalEmails = await listAdditionalEmails(userId, id, db);
  return { contact, company, companies, deals, lists, additionalEmails };
}

export interface ContactInput {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  jobTitle?: string;
  website?: string;
  city?: string;
  country?: string;
  /** Propiedades de fábrica de HubSpot (lib/crm-contact-props.ts). */
  mobilePhone?: string;
  streetAddress?: string;
  state?: string;
  postalCode?: string;
  /** Zona horaria IANA o '' (otra: invalid_option). */
  timeZone?: string;
  linkedinUrl?: string;
  lifecycleStage?: string;
  leadStatus?: string;
  source?: string;
  companyId?: string | null;
  ownerId?: string | null;
  custom?: Record<string, unknown>;
  /**
   * Emails adicionales (lib/crm-contact-email.ts). En un update reemplaza la
   * lista entera; undefined la deja como está.
   */
  additionalEmails?: string[];
}

const CONTACT_COLS: Record<string, string> = {
  firstName: 'first_name',
  lastName: 'last_name',
  email: 'email',
  phone: 'phone',
  jobTitle: 'job_title',
  website: 'website',
  city: 'city',
  country: 'country',
  ...CONTACT_EXTRA_COL_OF,
  lifecycleStage: 'lifecycle_stage',
  leadStatus: 'lead_status',
  source: 'source',
  companyId: 'company_id',
  ownerId: 'owner_id',
  custom: 'custom',
};

/**
 * La zona horaria de un contacto con su nombre canónico; undefined si no vino.
 * Una que el runtime no conoce no se guarda (invalid_option, como una opción).
 */
function contactTimeZone(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const tz = cleanTimeZone(String(raw));
  if (tz === null) throw new CrmRefError('invalid_option');
  return tz;
}

/** Dominios de email gratuito: nunca se auto-vinculan a una empresa. */
const FREE_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'yahoo.com',
  'yahoo.es',
  'yahoo.com.br',
  'icloud.com',
  'me.com',
  'mac.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'gmx.com',
  'zoho.com',
  'yandex.com',
]);

/** Dominio lowercase de un email ('' si no tiene). */
function domainOf(email: string): string {
  const at = email.lastIndexOf('@');
  return at < 0 ? '' : email.slice(at + 1).trim().toLowerCase();
}

/**
 * Id de la empresa del usuario con ese dominio (null si no hay / es freemail).
 * Con `scope` (quien crea o edita el contacto), solo una empresa que esa
 * persona ve: si no ve ninguna con ese dominio, el contacto queda sin empresa
 * (no se crea otra ni se dice que existe).
 */
async function findCompanyByDomain(userId: string, domain: string, db: Db, scope?: OwnerScope): Promise<string | null> {
  if (!domain || FREE_EMAIL_DOMAINS.has(domain)) return null;
  const cond = ownerScopeSql('crm_companies', scope);
  const row = (await db
    .prepare(`SELECT id FROM crm_companies WHERE user_id = ? AND lower(domain) = ?${cond.sql ? ` AND ${cond.sql}` : ''} ORDER BY created_at ASC, id ASC LIMIT 1`)
    .get(userId, domain, ...cond.args)) as { id: string } | undefined;
  return row?.id ?? null;
}

/**
 * Empresa del contacto por el dominio de su email: la que ya existe (y quien
 * escribe ve) o, con el ajuste "Crear empresas desde el dominio del email"
 * prendido, una nueva con ese dominio, el nombre que sale de él y el owner
 * del contacto. Si en el workspace ya hay una empresa con ese dominio que
 * quien escribe no ve, no se crea otra ni se vincula (igual que antes).
 * El NOT EXISTS va en el mismo INSERT: dos altas a la vez crean una sola.
 */
async function companyForContactEmail(
  userId: string,
  email: string,
  ownerId: string | null,
  db: Db,
  scope?: OwnerScope,
  allowCreate = true,
  onCreated?: (id: string) => void,
): Promise<string | null> {
  const raw = domainOf(email);
  const found = await findCompanyByDomain(userId, raw, db, scope);
  if (found || !allowCreate) return found;
  const domain = companyDomainFromEmailDomain(raw);
  if (!domain || FREE_EMAIL_DOMAINS.has(domain)) return null;
  const settings = await getCrmSettings(userId, db);
  if (!settings.autoCreateCompany) return null;
  const optionSets = await listOptionSets(userId, db);
  const id = crypto.randomUUID();
  const inserted = await db
    .prepare(
      `INSERT INTO crm_companies (id, user_id, owner_id, name, domain, lifecycle_stage, custom)
       SELECT ?, ?, ?, ?, ?, ?, '{}'
       WHERE NOT EXISTS (SELECT 1 FROM crm_companies WHERE user_id = ? AND lower(domain) IN (?, ?))`,
    )
    .run(id, userId, ownerId, companyNameFromDomain(domain), domain, defaultOptionValue(optionSets.lifecycle, 'lifecycle'), userId, domain, `www.${domain}`);
  if (!inserted.changes) return findCompanyByDomain(userId, raw, db, scope);
  onCreated?.(id);
  const company = (await db.prepare('SELECT * FROM crm_companies WHERE id = ?').get(id)) as CrmCompanyRow;
  await emitCompanyHook(userId, 'company.created', company as unknown as Record<string, unknown>);
  await fireEvent(userId, { type: 'company_created', entity: 'company', entityId: id });
  return id;
}

/** Opciones de una alta o edición de contacto hecha por una persona. */
export interface ContactWriteOpts {
  /**
   * Alcance de quien escribe: la empresa que se vincula sola por el dominio
   * del email tiene que ser una que ve. undefined = sin persona (formularios,
   * integraciones, flows): cualquier empresa del workspace.
   */
  linkScope?: OwnerScope;
  /** La empresa que se creó sola por el dominio del email (el import la anota para poder deshacerlo). */
  onCompanyCreated?: (id: string) => void;
}

export async function createContact(
  userId: string,
  data: ContactInput,
  db: Db = getDb(),
  opts: ContactWriteOpts = {},
): Promise<CrmContactRow> {
  await assertRefs(userId, { companyId: data.companyId, ownerId: data.ownerId }, db);
  await assertUniqueCustom(userId, 'contacts', null, data.custom, {}, db);
  // Lifecycle y lead status: opciones activas del workspace (lib/crm-property-options.ts).
  const optionSets = await listOptionSets(userId, db);
  await assertOptionValues(userId, data, null, db, optionSets);
  const timeZone = contactTimeZone(data.timeZone) ?? '';
  const id = crypto.randomUUID();
  // Los adicionales también son identidad: si alguno es de otro contacto, no se crea nada.
  // Sin principal, el primero pasa a principal (como en HubSpot).
  const additional = data.additionalEmails ? cleanAdditionalEmails(data.additionalEmails, data.email) : [];
  const email = cleanContactEmail(data.email) || (additional.shift() ?? '');
  await assertEmailsFree(userId, additional, undefined, db);
  // Auto-link: si no vino empresa explícita, intentamos por dominio del email.
  let companyId =
    data.companyId ?? (await findCompanyByDomain(userId, domainOf(email), db, opts.linkScope));
  // El email es la identidad del contacto (lib/crm-contact-email.ts): el
  // NOT EXISTS va en la misma sentencia para que dos altas a la vez no pasen.
  const inserted = await db
    .prepare(
      `INSERT INTO crm_contacts
       (id, user_id, owner_id, first_name, last_name, email, phone, job_title, website, city, country,
        mobile_phone, street_address, state, postal_code, time_zone, linkedin_url,
        lifecycle_stage, lead_status, source, company_id, custom)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
     WHERE ? = '' OR (${emailFreeSql(userId, email).sql})`,
    )
    .run(
      id,
      userId,
      data.ownerId ?? userId,
      data.firstName ?? '',
      data.lastName ?? '',
      email,
      data.phone ?? '',
      data.jobTitle ?? '',
      data.website ?? '',
      data.city ?? '',
      data.country ?? '',
      data.mobilePhone ?? '',
      data.streetAddress ?? '',
      data.state ?? '',
      data.postalCode ?? '',
      timeZone,
      data.linkedinUrl ?? '',
      data.lifecycleStage ?? defaultOptionValue(optionSets.lifecycle, 'lifecycle'),
      data.leadStatus ?? defaultOptionValue(optionSets.leadStatus, 'leadStatus'),
      data.source ?? '',
      companyId,
      JSON.stringify(data.custom ?? {}),
      email,
      ...emailFreeSql(userId, email).args,
    );
  if (!inserted.changes) {
    const taken = await findContactByEmail(userId, email, db);
    if (taken) throw new ContactEmailTakenError(taken);
    throw new Error('contact_not_created');
  }
  // Sin empresa con ese dominio: con el ajuste prendido se crea ahora, ya con
  // el contacto guardado (un email repetido no deja una empresa suelta).
  if (!companyId && email) {
    companyId = await companyForContactEmail(userId, email, data.ownerId ?? userId, db, opts.linkScope, true, opts.onCompanyCreated);
    if (companyId) await db.prepare('UPDATE crm_contacts SET company_id = ? WHERE id = ?').run(companyId, id);
  }
  if (companyId) await setContactPrimaryCompany(userId, id, companyId, db);
  // Ya chequeados arriba: uno que otro contacto tomó recién no frena el alta.
  if (additional.length) await setAdditionalEmails(userId, id, additional, db, { skipTaken: true });
  const contact = (await db.prepare('SELECT * FROM crm_contacts WHERE id = ?').get(id)) as CrmContactRow;
  await fireEvent(userId, { type: 'contact_created', entity: 'contact', entityId: id });
  return contact;
}

export async function updateContact(
  userId: string,
  id: string,
  data: ContactInput,
  db: Db = getDb(),
  actorEmail = '',
  opts: ContactWriteOpts = {},
): Promise<CrmContactRow | null> {
  const existing = (await db
    .prepare('SELECT * FROM crm_contacts WHERE id = ? AND user_id = ?')
    .get(id, userId)) as CrmContactRow | undefined;
  if (!existing) return null;
  await assertRefs(userId, { companyId: data.companyId, ownerId: data.ownerId }, db);
  await assertUniqueCustom(userId, 'contacts', id, data.custom, parseCustom(existing.custom), db);
  await assertOptionValues(userId, data, existing, db);
  const timeZone = contactTimeZone(data.timeZone);
  const sets = toColumnValues(CONTACT_COLS, (timeZone === undefined ? data : { ...data, timeZone }) as Record<string, unknown>);
  // El email es la identidad del contacto (lib/crm-contact-email.ts). Solo se
  // chequea cuando cambia: un duplicado de antes se puede seguir editando.
  let emailSet = sets.find(([c]) => c === 'email');
  if (emailSet) emailSet[1] = cleanContactEmail(String(emailSet[1] ?? ''));
  // Emails adicionales (lib/crm-contact-email.ts): la lista entera, sin el principal que queda.
  const currentExtra = await listAdditionalEmails(userId, id, db);
  let additional = data.additionalEmails ? cleanAdditionalEmails(data.additionalEmails, emailSet ? (emailSet[1] as string) : existing.email) : undefined;
  // Sin principal y con adicionales (se sacó el principal, o se agregan a un contacto sin email):
  // el primero pasa a principal, como en HubSpot.
  if (!cleanContactEmail(emailSet ? (emailSet[1] as string) : existing.email)) {
    const pool = additional ?? (emailSet ? currentExtra : []);
    if (pool.length) {
      if (!emailSet) {
        emailSet = ['email', ''];
        sets.push(emailSet);
      }
      emailSet[1] = pool[0];
      additional = pool.slice(1);
    }
  }
  const newEmail = emailSet && !sameContactEmail(emailSet[1] as string, existing.email) ? (emailSet[1] as string) : '';
  // Se chequean antes de escribir nada: si alguno es de otro contacto no cambia ningún campo.
  if (additional) {
    const current = new Set(currentExtra.map(emailKey));
    await assertEmailsFree(userId, additional.filter((e) => !current.has(emailKey(e))), id, db);
  }
  // Auto-link: si cambia el email, no vino companyId explícito y el contacto
  // no tiene empresa, intentamos vincular por dominio del email nuevo.
  if (data.email !== undefined && data.companyId === undefined && !existing.company_id) {
    // Crear la empresa solo cuando el email cambia de verdad (como HubSpot), no al volver a guardar el mismo.
    const linked = await companyForContactEmail(userId, data.email, data.ownerId ?? existing.owner_id, db, opts.linkScope, !!newEmail, opts.onCompanyCreated);
    if (linked) sets.push(['company_id', linked]);
  }
  const setSql = sets.map(([c]) => `${c} = ?`).join(', ');
  // Sus propios adicionales no cuentan: pasar uno a principal es válido.
  const free = newEmail ? emailFreeSql(userId, newEmail, [id]) : null;
  const written = await db
    .prepare(`UPDATE crm_contacts SET ${setSql ? `${setSql}, ` : ''}updated_at = ? WHERE id = ?${free ? ` AND ${free.sql}` : ''}`)
    .run(...sets.map(([, v]) => v), now(), id, ...(free ? free.args : []));
  if (newEmail && !written.changes) {
    const taken = await findContactByEmail(userId, newEmail, db, id);
    if (taken) throw new ContactEmailTakenError(taken);
    return null;
  }
  // Un adicional que pasó a principal deja de estar en la lista.
  if (newEmail && !additional) await dropAdditionalEmail(userId, id, newEmail, db);
  if (additional) {
    const { before, after } = await setAdditionalEmails(userId, id, additional, db);
    const joined = (l: string[]) => l.join(';');
    if (joined(before) !== joined(after)) {
      // Historial y property_changed con el mismo nombre que HubSpot usa en sus exports.
      await logPropertyEvents(userId, 'contact', id, { additional_emails: joined(before) }, [['additional_emails', joined(after)]], actorEmail, db);
    }
  }
  // company_id es el espejo de la asociación primaria: la tabla de
  // asociaciones manda (asocia la nueva como primaria o quita la actual).
  const companySet = sets.find(([c]) => c === 'company_id');
  if (companySet) {
    await setContactPrimaryCompany(userId, id, (companySet[1] as string | null) ?? null, db);
    companySet[1] = await syncContactPrimary(id, db);
  }
  await logPropertyEvents(userId, 'contact', id, existing as unknown as Record<string, unknown>, sets, actorEmail, db);
  const contact = (await db.prepare('SELECT * FROM crm_contacts WHERE id = ?').get(id)) as CrmContactRow;
  await fireEvent(userId, { type: 'contact_updated', entity: 'contact', entityId: id, payload: { changed: changedFields(existing as unknown as Record<string, unknown>, sets) } });
  return contact;
}

/** Borra un contacto: va a la papelera (lib/crm-trash.ts) con sus actividades propias. */
export async function deleteContact(userId: string, id: string, actorEmail = ''): Promise<boolean> {
  return (await trashRecords(userId, 'contact', [id], actorEmail)) > 0;
}

export { findDuplicateContacts, type DuplicateGroup } from './crm-contact-email';

/**
 * Merge: mueve todo lo del contacto `dropId` a `keepId` y borra `dropId`.
 * Transacción única. Devuelve el contacto conservado, o null si falta alguno.
 */
/** Columnas de texto que un merge completa si están vacías en el que queda. */
const MERGE_FILL_COLUMNS = [
  'first_name',
  'last_name',
  'email',
  'phone',
  'job_title',
  'website',
  'city',
  'country',
  'mobile_phone',
  'street_address',
  'state',
  'postal_code',
  'time_zone',
  'linkedin_url',
  'source',
] as const;

/**
 * Pares [columna, valor] para completar en `keep` los campos vacíos con los
 * de `drop` (estilo HubSpot: el que queda gana, salvo que no tenga valor).
 * Incluye owner_id y los custom fields ausentes en `keep`; la empresa la
 * resuelve syncContactPrimary con las asociaciones migradas.
 */
export function mergeFillPatch(keep: CrmContactRow, drop: CrmContactRow): [string, string][] {
  const out: [string, string][] = [];
  const k = keep as unknown as Record<string, unknown>;
  const d = drop as unknown as Record<string, unknown>;
  for (const col of MERGE_FILL_COLUMNS) {
    const kv = String(k[col] ?? '').trim();
    const dv = String(d[col] ?? '').trim();
    if (!kv && dv) out.push([col, String(d[col])]);
  }
  if (!keep.owner_id && drop.owner_id) out.push(['owner_id', drop.owner_id]);
  const kc = parseCustom(keep.custom);
  const dc = parseCustom(drop.custom);
  let changed = false;
  for (const [key, v] of Object.entries(dc)) {
    const cur = kc[key];
    const empty = cur === undefined || cur === null || cur === '' || (Array.isArray(cur) && cur.length === 0);
    if (empty && v !== undefined && v !== null && v !== '') {
      kc[key] = v;
      changed = true;
    }
  }
  if (changed) out.push(['custom', JSON.stringify(kc)]);
  return out;
}

export async function mergeContacts(
  userId: string,
  keepId: string,
  dropId: string,
): Promise<CrmContactRow | null> {
  const db = getDb();
  if (keepId === dropId) return null;
  const keep = (await db
    .prepare('SELECT * FROM crm_contacts WHERE id = ? AND user_id = ?')
    .get(keepId, userId)) as CrmContactRow | undefined;
  const drop = (await db
    .prepare('SELECT * FROM crm_contacts WHERE id = ? AND user_id = ?')
    .get(dropId, userId)) as CrmContactRow | undefined;
  if (!keep || !drop) return null;

  await ensureMigrated();
  const tx = await getClient().transaction();
  const tdb = txDb(tx);
  try {
    // Empresas: las del descartado pasan como no primarias; si el que queda
    // no tenía, se promueve la más antigua (syncContactPrimary).
    await tdb
      .prepare('UPDATE OR IGNORE crm_contact_companies SET contact_id = ?, is_primary = 0 WHERE contact_id = ?')
      .run(keepId, dropId);
    await tdb.prepare('DELETE FROM crm_contact_companies WHERE contact_id = ?').run(dropId);
    await syncContactPrimary(keepId, tdb);
    // Campos vacíos del que queda se completan con los del descartado.
    const filled = mergeFillPatch(keep, drop);
    const fill = filled.filter(([col]) => col !== 'email');
    const sets = ['updated_at = ?', ...fill.map(([col]) => `${col} = ?`)];
    await tdb
      .prepare(`UPDATE crm_contacts SET ${sets.join(', ')} WHERE id = ?`)
      .run(now(), ...fill.map(([, v]) => v), keepId);
    // El email del descartado pasa al que queda solo si ningún tercero lo
    // tiene (el chequeo va en la misma sentencia; lib/crm-contact-email.ts).
    const email = filled.find(([col]) => col === 'email')?.[1];
    if (email) {
      const free = emailFreeSql(userId, email, [keepId, dropId]);
      await tdb.prepare(`UPDATE crm_contacts SET email = ? WHERE id = ? AND ${free.sql}`).run(email.trim(), keepId, ...free.args);
    }
    // Emails adicionales (como en HubSpot): los del descartado pasan al que queda
    // y su principal, si el que queda ya tiene otro, queda como adicional.
    await tdb.prepare('UPDATE OR IGNORE crm_contact_emails SET contact_id = ? WHERE contact_id = ?').run(keepId, dropId);
    const dropEmail = cleanContactEmail(drop.email);
    if (dropEmail && !email) {
      const free = emailFreeSql(userId, dropEmail, [keepId, dropId]);
      await tdb
        .prepare(
          `INSERT OR IGNORE INTO crm_contact_emails (contact_id, user_id, email, email_key)
           SELECT ?, ?, ?, ? WHERE lower(trim((SELECT email FROM crm_contacts WHERE id = ?))) != ? AND ${free.sql}`,
        )
        .run(keepId, userId, dropEmail, emailKey(dropEmail), keepId, emailKey(dropEmail), ...free.args);
    }
    // Ninguno repite el principal que quedó.
    await tdb
      .prepare('DELETE FROM crm_contact_emails WHERE contact_id = ? AND email_key = (SELECT lower(trim(email)) FROM crm_contacts WHERE id = ?)')
      .run(keepId, keepId);
    // Tags del descartado.
    await tdb
      .prepare("UPDATE OR IGNORE crm_record_tags SET record_id = ? WHERE entity = 'contact' AND record_id = ?")
      .run(keepId, dropId);
    // Deals: migra los vínculos; si el keep ya estaba en el deal, descarta el dupe.
    await tdb
      .prepare('UPDATE OR IGNORE crm_deal_contacts SET contact_id = ? WHERE contact_id = ?')
      .run(keepId, dropId);
    await tdb.prepare('DELETE FROM crm_deal_contacts WHERE contact_id = ?').run(dropId);
    // Tickets: los del descartado pasan al que queda, como principal o como uno de los demás (sin repetirlo).
    await tdb.prepare('UPDATE crm_tickets SET contact_id = ? WHERE contact_id = ? AND user_id = ?').run(keepId, dropId, userId);
    await tdb.prepare('UPDATE OR IGNORE crm_ticket_contacts SET contact_id = ? WHERE contact_id = ? AND user_id = ?').run(keepId, dropId, userId);
    await tdb.prepare('DELETE FROM crm_ticket_contacts WHERE contact_id = ? AND user_id = ?').run(dropId, userId);
    await tdb
      .prepare('DELETE FROM crm_ticket_contacts WHERE contact_id = ? AND user_id = ? AND ticket_id IN (SELECT id FROM crm_tickets WHERE contact_id = ? AND user_id = ?)')
      .run(keepId, userId, keepId, userId);
    // Leads: los del descartado pasan al que queda, como principal o como uno de los demás (sin repetirlo).
    await (await import('./crm-lead-assoc')).moveLeadAssoc(userId, 'contact', dropId, keepId, tdb);
    // Activities.
    await tdb
      .prepare('UPDATE crm_activities SET contact_id = ?, updated_at = ? WHERE contact_id = ?')
      .run(keepId, now(), dropId);
    await (await import('./crm-activity-links')).moveActivityLinks(userId, 'contact', dropId, keepId, tdb);
    // Emails (Gmail y enviados desde el CRM). El timeline lee por
    // crm_email_contacts: si no se re-apunta, el CASCADE del DELETE final se
    // lleva los emails del descartado.
    await tdb.prepare('UPDATE crm_emails SET contact_id = ? WHERE contact_id = ?').run(keepId, dropId);
    await tdb
      .prepare('UPDATE OR IGNORE crm_email_contacts SET contact_id = ? WHERE contact_id = ?')
      .run(keepId, dropId);
    await tdb.prepare('DELETE FROM crm_email_contacts WHERE contact_id = ?').run(dropId);
    // Llamadas desde el navegador (grabación y transcripción) y reuniones de Outlook.
    await tdb.prepare('UPDATE crm_calls SET contact_id = ? WHERE contact_id = ?').run(keepId, dropId);
    // Secuencias: si ambos están vivos en la misma secuencia, la del
    // descartado sale con motivo 'merged' (el índice único es parcial sobre
    // active/paused); el historial completo pasa al que queda.
    await tdb
      .prepare(
        `UPDATE crm_sequence_enrollments SET status = 'exited', exit_reason = 'merged', finished_at = ?, updated_at = ?
         WHERE contact_id = ? AND status IN ('active', 'paused')
           AND sequence_id IN (SELECT sequence_id FROM crm_sequence_enrollments
                               WHERE contact_id = ? AND status IN ('active', 'paused'))`,
      )
      .run(now(), now(), dropId, keepId);
    await tdb.prepare('UPDATE crm_sequence_enrollments SET contact_id = ? WHERE contact_id = ?').run(keepId, dropId);
    // Formularios, historial de asignación y de propiedades.
    await tdb.prepare('UPDATE crm_form_submissions SET contact_id = ? WHERE contact_id = ?').run(keepId, dropId);
    await tdb.prepare('UPDATE crm_assignment_history SET contact_id = ? WHERE contact_id = ?').run(keepId, dropId);
    await tdb
      .prepare("UPDATE crm_property_events SET entity_id = ? WHERE user_id = ? AND entity = 'contact' AND entity_id = ?")
      .run(keepId, userId, dropId);
    // Listas estáticas.
    await tdb
      .prepare('UPDATE OR IGNORE crm_list_members SET contact_id = ? WHERE contact_id = ?')
      .run(keepId, dropId);
    await tdb.prepare('DELETE FROM crm_list_members WHERE contact_id = ?').run(dropId);
    // Borra el contacto descartado.
    await tdb.prepare('DELETE FROM crm_contacts WHERE id = ?').run(dropId);
    await tx.commit();
  } catch (e) {
    await tx.rollback();
    throw e;
  }
  return (await db.prepare('SELECT * FROM crm_contacts WHERE id = ?').get(keepId)) as CrmContactRow;
}

export async function bulkUpdateContacts(
  userId: string,
  ids: string[],
  patch: { lifecycleStage?: string },
): Promise<number> {
  if (!ids.length || !patch.lifecycleStage) return 0;
  await assertOptionValues(userId, { lifecycleStage: patch.lifecycleStage });
  const ph = ids.map(() => '?').join(',');
  return (
    await getDb()
      .prepare(
        `UPDATE crm_contacts SET lifecycle_stage = ?, updated_at = ? WHERE user_id = ? AND id IN (${ph})`,
      )
      .run(patch.lifecycleStage, now(), userId, ...ids)
  ).changes;
}

export async function bulkDeleteContacts(userId: string, ids: string[], actorEmail = ''): Promise<number> {
  return trashRecords(userId, 'contact', ids, actorEmail);
}

// ============================================================
// COMPANIES
// ============================================================

export async function bulkUpdateCompanies(
  userId: string,
  ids: string[],
  patch: { lifecycleStage?: string },
): Promise<number> {
  if (!ids.length || !patch.lifecycleStage) return 0;
  await assertOptionValues(userId, { lifecycleStage: patch.lifecycleStage });
  const ph = ids.map(() => '?').join(',');
  return (
    await getDb()
      .prepare(
        `UPDATE crm_companies SET lifecycle_stage = ?, updated_at = ? WHERE user_id = ? AND id IN (${ph})`,
      )
      .run(patch.lifecycleStage, now(), userId, ...ids)
  ).changes;
}

export async function bulkDeleteCompanies(userId: string, ids: string[], actorEmail = ''): Promise<number> {
  if (!ids.length) return 0;
  const db = getDb();
  const affected = await companyDependents(userId, ids, db);
  const changes = await trashRecords(userId, 'company', ids, actorEmail, db);
  await afterCompanyDelete(userId, affected, db);
  return changes;
}

/** Contactos y deals asociados + hijas de las empresas que se van a borrar. */
async function companyDependents(
  userId: string,
  ids: string[],
  db: Db,
): Promise<{ contacts: string[]; deals: string[] }> {
  const ph = ids.map(() => '?').join(',');
  const contacts = (await db
    .prepare(`SELECT DISTINCT contact_id AS id FROM crm_contact_companies WHERE user_id = ? AND company_id IN (${ph})`)
    .all(userId, ...ids)) as Array<{ id: string }>;
  const deals = (await db
    .prepare(`SELECT DISTINCT deal_id AS id FROM crm_deal_companies WHERE user_id = ? AND company_id IN (${ph})`)
    .all(userId, ...ids)) as Array<{ id: string }>;
  return { contacts: contacts.map((r) => r.id), deals: deals.map((r) => r.id) };
}

/**
 * Tras borrar empresas: las FKs ya borraron las asociaciones; se re-elige la
 * primaria de contactos/deals afectados y las hijas huérfanas quedan como raíz.
 */
async function afterCompanyDelete(
  userId: string,
  affected: { contacts: string[]; deals: string[] },
  db: Db,
): Promise<void> {
  for (const id of affected.contacts) await syncContactPrimary(id, db);
  for (const id of affected.deals) await syncDealPrimary(id, db);
  await db
    .prepare(
      `UPDATE crm_companies SET parent_company_id = NULL
       WHERE user_id = ? AND parent_company_id IS NOT NULL
         AND parent_company_id NOT IN (SELECT id FROM crm_companies WHERE user_id = ?)`,
    )
    .run(userId, userId);
  // Contactos que apuntaban a una empresa borrada sin asociación (datos viejos).
  await db
    .prepare(
      `UPDATE crm_contacts SET company_id = NULL
       WHERE user_id = ? AND company_id IS NOT NULL
         AND company_id NOT IN (SELECT id FROM crm_companies WHERE user_id = ?)`,
    )
    .run(userId, userId);
}

export interface CompanyFilter {
  q?: string;
  industry?: string;
  lifecycle?: string;
  owner?: string;
  createdFrom?: string;
  createdTo?: string;
  /** Fecha de última actividad, días YYYY-MM-DD inclusive en la zona de `filterEnv` (filtro rápido). */
  activityFrom?: string;
  activityTo?: string;
  /** Sin ninguna actividad registrada (opción "Sin actividad" del filtro rápido). */
  activityNone?: boolean;
  /** Id de tag: solo empresas con ese tag. */
  tag?: string;
  /** Solo hijas directas de esta empresa. */
  parentId?: string;
  custom?: Record<string, string>;
  filters?: FilterCond[] | FilterModel | NestedFilter;
  /** Lista plana de reglas: todas (AND, por defecto) o cualquiera (las listas dinámicas). */
  filtersMatch?: 'all' | 'any';
  filterEnv?: FilterEnv & { strictCustom?: boolean };
  customTypes?: Record<string, FilterFieldType>;
  ownerScope?: OwnerScope;
  sort?: 'newest' | 'oldest' | 'name' | 'name_desc' | ActivityDateSort | ExtraSort;
  /** "Después por": desempata `sort` (otro valor de los mismos; el de la misma columna no cuenta). */
  sort2?: string;
  page?: number;
  pageSize?: number;
}

export type CompanyListRow = CrmCompanyRow & { contact_count: number } & PrivateRefFlags;

const COMPANY_ADV_FIELDS: Record<string, AdvancedFieldDef> = {
  name: { expr: 'co.name', type: 'text' },
  domain: { expr: 'co.domain', type: 'text' },
  industry: { expr: 'co.industry', type: 'select' },
  lifecycle: { expr: 'co.lifecycle_stage', type: 'select' },
  phone: { expr: 'co.phone', type: 'text' },
  website: { expr: 'co.website', type: 'text' },
  city: { expr: 'co.city', type: 'text' },
  country: { expr: 'co.country', type: 'text' },
  description: { expr: 'co.description', type: 'text' },
  employees: { expr: 'co.employees', type: 'number' },
  foundedYear: { expr: 'co.founded_year', type: 'number' },
  annualRevenue: { expr: 'co.annual_revenue', type: 'number' },
  companyType: { expr: 'co.company_type', type: 'select' },
  streetAddress: { expr: 'co.street_address', type: 'text' },
  state: { expr: 'co.state', type: 'text' },
  postalCode: { expr: 'co.postal_code', type: 'text' },
  timeZone: { expr: 'co.time_zone', type: 'text' },
  contactCount: { expr: '(SELECT COUNT(*) FROM crm_contact_companies xct WHERE xct.company_id = co.id)', type: 'number' },
  ...activityDateAdvFields('co'),
};

function buildCompanyWhere(userId: string, f: CompanyFilter): { where: string; args: Array<string | number> } {
  const where: string[] = ['co.user_id = ?'];
  const args: Array<string | number> = [userId];
  if (f.q) {
    const like = `%${escapeLike(f.q)}%`;
    where.push(`(co.name LIKE ? ESCAPE '\\' OR co.domain LIKE ? ESCAPE '\\')`);
    args.push(like, like);
  }
  if (f.industry) {
    where.push('co.industry = ?');
    args.push(f.industry);
  }
  if (f.lifecycle) {
    where.push('co.lifecycle_stage = ?');
    args.push(f.lifecycle);
  }
  if (f.owner === OWNER_UNASSIGNED) {
    // Sin owner (filtro rápido "Sin owner"), como la regla del filtro avanzado.
    where.push("(co.owner_id IS NULL OR co.owner_id = '')");
  } else if (f.owner) {
    where.push('co.owner_id = ?');
    args.push(f.owner);
  }
  appendDayRange(where, args, 'co.created_at', f.createdFrom, f.createdTo, f.filterEnv?.timeZone);
  appendDayRange(where, args, 'co.last_activity_at', f.activityFrom, f.activityTo, f.filterEnv?.timeZone);
  if (f.activityNone) where.push('co.last_activity_at IS NULL');
  if (f.parentId) {
    where.push('co.parent_company_id = ?');
    args.push(f.parentId);
  }
  if (f.custom) {
    for (const [name, value] of Object.entries(f.custom)) {
      if (!value || !CUSTOM_NAME.test(name)) continue;
      where.push(`json_extract(co.custom, '$.${name}') = ?`);
      args.push(value);
    }
  }
  appendAdvancedFilters(where, args, 'co', scopedFilterFields(CRM_FILTER_FIELDS.companies.fields, f.ownerScope), f.filters, f.customTypes, f.filtersMatch ?? 'all', f.filterEnv);
  appendOwnerScope(where, args, 'co', f.ownerScope);
  return { where: where.join(' AND '), args };
}

const COMPANY_ORDER: Record<string, string> = {
  newest: 'co.created_at DESC, co.rowid DESC',
  oldest: 'co.created_at ASC, co.rowid ASC',
  name: 'co.name COLLATE NOCASE ASC, co.id',
  name_desc: 'co.name COLLATE NOCASE DESC, co.id',
  ...activityDateOrders('co'),
};

/** ORDER BY del listado de empresas: `sort` y, si hay, `sort2` para los empates. */
function companyOrder(f: CompanyFilter): string {
  const orderOf = (s: string) => extraSortOrder('co', s, f.customTypes) ?? (Object.hasOwn(COMPANY_ORDER, s) ? COMPANY_ORDER[s] : null);
  return orderWithThenBy(f.sort, f.sort2, orderOf, COMPANY_ORDER.newest);
}

/** Ids de las empresas que cumplen el filtro (con el alcance de quien pide), en orden, hasta `cap`. */
export async function listCompanyIds(userId: string, f: CompanyFilter, cap: number): Promise<{ ids: string[]; total: number }> {
  const db = getDb();
  // Propiedades calculadas al día antes de leer (lib/crm-calc.ts).
  await ensureCalcFresh(userId, db);
  const { where, args } = buildCompanyWhere(userId, f);
  const total = ((await db.prepare(`SELECT COUNT(*) AS c FROM crm_companies co WHERE ${where}`).get(...args)) as { c: number }).c;
  const rows = (await db
    .prepare(`SELECT co.id FROM crm_companies co WHERE ${where} ORDER BY ${companyOrder(f)} LIMIT ?`)
    .all(...args, Math.max(0, Math.floor(cap)))) as Array<{ id: string }>;
  return { ids: rows.map((r) => r.id), total };
}

export async function listCompanies(
  userId: string,
  f: CompanyFilter,
): Promise<{ rows: CompanyListRow[]; total: number }> {
  const db = getDb();
  // Propiedades calculadas al día antes de leer (lib/crm-calc.ts).
  await ensureCalcFresh(userId, db);
  const { where: whereSql, args } = buildCompanyWhere(userId, f);
  const total = (
    (await db.prepare(`SELECT COUNT(*) AS c FROM crm_companies co WHERE ${whereSql}`).get(
      ...args,
    )) as {
      c: number;
    }
  ).c;
  const pageSize = Math.min(Math.max(f.pageSize ?? 25, 1), 100);
  const pages = Math.max(Math.ceil(total / pageSize), 1);
  const page = Math.min(Math.max(f.page ?? 1, 1), pages);
  const order = companyOrder(f);
  // La cantidad de contactos cuenta solo los que la persona ve, y la madre que no ve no sale ni por id.
  const countScope = scopeAnd('xc', f.ownerScope);
  const rows = (await db
    .prepare(
      `SELECT co.*,
         (SELECT COUNT(*) FROM crm_contact_companies ct JOIN crm_contacts xc ON xc.id = ct.contact_id
          WHERE ct.company_id = co.id${countScope.sql}) AS contact_count
       FROM crm_companies co
       WHERE ${whereSql}
       ORDER BY ${order}
       LIMIT ? OFFSET ?`,
    )
    .all(...countScope.args, ...args, pageSize, (page - 1) * pageSize)) as CompanyListRow[];
  return { rows: await maskPrivateRefs(userId, rows, [PRIVATE_REFS.parent()], f.ownerScope, db), total };
}

/** Industrias de las empresas que la persona ve (opciones del filtro del índice). */
export async function listIndustries(userId: string, ownerScope?: OwnerScope): Promise<string[]> {
  const sc = scopeAnd('co', ownerScope);
  const rows = (await getDb()
    .prepare(
      `SELECT DISTINCT co.industry FROM crm_companies co
       WHERE co.user_id = ? AND co.industry != ''${sc.sql} ORDER BY co.industry COLLATE NOCASE`,
    )
    .all(userId, ...sc.args)) as Array<{ industry: string }>;
  return rows.map((r) => r.industry);
}

export interface CompanyDetail {
  company: CrmCompanyRow;
  /** Contactos asociados (con label y si esta es su empresa primaria). */
  contacts: CompanyContactRow[];
  /** Deals asociados (crm_deal_companies). */
  deals: CompanyDealRow[];
  /** Empresa madre inmediata (null = raíz). */
  parent: { id: string; name: string } | null;
  /** Cadena de madres hasta la raíz (inmediata primero). */
  ancestors: Array<{ id: string; name: string }>;
  children: CrmCompanyRow[];
  /** Valor de deals propio y del árbol completo, en moneda base. */
  rollup: CompanyRollup;
}

export async function getCompany(userId: string, id: string): Promise<CompanyDetail | null> {
  const db = getDb();
  // Propiedades calculadas al día antes de leer (lib/crm-calc.ts).
  await ensureCalcFresh(userId, db);
  const company = (await db
    .prepare('SELECT * FROM crm_companies WHERE id = ? AND user_id = ?')
    .get(id, userId)) as CrmCompanyRow | undefined;
  if (!company) return null;
  const contacts = await listCompanyContacts(userId, id, db);
  const deals = await listCompanyDeals(userId, id, db);
  const ancestors = await companyAncestors(userId, id, db);
  const children = await listChildCompanies(userId, id, db);
  const rollup = await companyRollup(userId, id, db);
  return { company, contacts, deals, parent: ancestors[0] ?? null, ancestors, children, rollup };
}

export interface CompanyInput {
  name?: string;
  domain?: string;
  industry?: string;
  employees?: number | null;
  phone?: string;
  website?: string;
  city?: string;
  country?: string;
  lifecycleStage?: string;
  ownerId?: string | null;
  /** Empresa madre (jerarquía). null = raíz. Valida ciclos. */
  parentCompanyId?: string | null;
  /** Datos del sitio (lib/crm-enrich.ts). */
  description?: string;
  linkedinUrl?: string;
  twitterUrl?: string;
  facebookUrl?: string;
  instagramUrl?: string;
  foundedYear?: number | null;
  /** Propiedades de fábrica de HubSpot (lib/crm-company-props.ts). */
  annualRevenue?: number | null;
  /** '' | COMPANY_TYPES (otro: invalid_option). */
  companyType?: string;
  streetAddress?: string;
  state?: string;
  postalCode?: string;
  /** Zona horaria IANA o '' (otra: invalid_option). */
  timeZone?: string;
  custom?: Record<string, unknown>;
}

/**
 * Columnas que el alta guarda con un UPDATE aparte: los datos del sitio (072)
 * y las propiedades de fábrica de HubSpot (lib/crm-company-props.ts).
 */
const COMPANY_SITE_COLS: Record<string, string> = {
  description: 'description',
  linkedinUrl: 'linkedin_url',
  twitterUrl: 'twitter_url',
  facebookUrl: 'facebook_url',
  instagramUrl: 'instagram_url',
  foundedYear: 'founded_year',
  ...COMPANY_EXTRA_COL_OF,
};

/**
 * El tipo, la zona horaria y la facturación de una empresa, limpios. Un tipo o
 * una zona que no existen no se guardan (invalid_option, como una opción).
 */
function cleanCompanyExtras(data: CompanyInput): CompanyInput {
  const out: CompanyInput = { ...data };
  if (data.companyType !== undefined) {
    const t = cleanCompanyType(String(data.companyType));
    if (t === null) throw new CrmRefError('invalid_option');
    out.companyType = t;
  }
  if (data.timeZone !== undefined) {
    const tz = cleanTimeZone(String(data.timeZone));
    if (tz === null) throw new CrmRefError('invalid_option');
    out.timeZone = tz;
  }
  if (data.annualRevenue !== undefined) out.annualRevenue = data.annualRevenue === null ? null : cleanAnnualRevenue(data.annualRevenue);
  return out;
}

const COMPANY_COLS: Record<string, string> = {
  ...COMPANY_SITE_COLS,
  name: 'name',
  domain: 'domain',
  industry: 'industry',
  employees: 'employees',
  phone: 'phone',
  website: 'website',
  city: 'city',
  country: 'country',
  lifecycleStage: 'lifecycle_stage',
  ownerId: 'owner_id',
  custom: 'custom',
};

export async function createCompany(
  userId: string,
  input: CompanyInput,
  db: Db = getDb(),
): Promise<CrmCompanyRow> {
  const data = cleanCompanyExtras(input);
  await assertRefs(userId, { ownerId: data.ownerId }, db);
  await assertUniqueCustom(userId, 'companies', null, data.custom, {}, db);
  const optionSets = await listOptionSets(userId, db);
  await assertOptionValues(userId, { lifecycleStage: data.lifecycleStage }, null, db, optionSets);
  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO crm_companies
       (id, user_id, owner_id, name, domain, industry, employees, phone, website, city, country, lifecycle_stage, custom)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      userId,
      data.ownerId ?? userId,
      data.name ?? '',
      data.domain ?? '',
      data.industry ?? '',
      data.employees ?? null,
      data.phone ?? '',
      data.website ?? '',
      data.city ?? '',
      data.country ?? '',
      data.lifecycleStage ?? defaultOptionValue(optionSets.lifecycle, 'lifecycle'),
      JSON.stringify(data.custom ?? {}),
    );
  const siteSets = toColumnValues(COMPANY_SITE_COLS, data as Record<string, unknown>);
  if (siteSets.length) {
    await db
      .prepare(`UPDATE crm_companies SET ${siteSets.map(([c]) => `${c} = ?`).join(', ')} WHERE id = ?`)
      .run(...siteSets.map(([, v]) => v), id);
  }
  if (data.parentCompanyId) await setParentCompany(userId, id, data.parentCompanyId, db);
  const company = (await db.prepare('SELECT * FROM crm_companies WHERE id = ?').get(id)) as CrmCompanyRow;
  await emitCompanyHook(userId, 'company.created', company as unknown as Record<string, unknown>);
  await fireEvent(userId, { type: 'company_created', entity: 'company', entityId: id });
  return company;
}

export async function updateCompany(
  userId: string,
  id: string,
  input: CompanyInput,
  db: Db = getDb(),
  actorEmail = '',
): Promise<CrmCompanyRow | null> {
  const data = cleanCompanyExtras(input);
  const existing = (await db
    .prepare('SELECT * FROM crm_companies WHERE id = ? AND user_id = ?')
    .get(id, userId)) as CrmCompanyRow | undefined;
  if (!existing) return null;
  await assertRefs(userId, { ownerId: data.ownerId }, db);
  await assertUniqueCustom(userId, 'companies', id, data.custom, parseCustom(existing.custom), db);
  await assertOptionValues(userId, { lifecycleStage: data.lifecycleStage }, existing, db);
  // Primero la jerarquía: si hay ciclo lanza CrmRefError y no se guarda nada.
  if (data.parentCompanyId !== undefined) {
    await setParentCompany(userId, id, data.parentCompanyId, db);
  }
  const sets = toColumnValues(COMPANY_COLS, data as Record<string, unknown>);
  if (data.parentCompanyId !== undefined) sets.push(['parent_company_id', data.parentCompanyId]);
  const setSql = sets.map(([c]) => `${c} = ?`).join(', ');
  await db
    .prepare(`UPDATE crm_companies SET ${setSql ? `${setSql}, ` : ''}updated_at = ? WHERE id = ?`)
    .run(...sets.map(([, v]) => v), now(), id);
  await logPropertyEvents(userId, 'company', id, existing as unknown as Record<string, unknown>, sets, actorEmail, db);
  const company = (await db.prepare('SELECT * FROM crm_companies WHERE id = ?').get(id)) as CrmCompanyRow;
  if (sets.length) {
    await emitCompanyHook(userId, 'company.updated', company as unknown as Record<string, unknown>);
    await fireEvent(userId, { type: 'company_updated', entity: 'company', entityId: id, payload: { changed: changedFields(existing as unknown as Record<string, unknown>, sets) } });
  }
  return company;
}

/** Borra una empresa: va a la papelera (lib/crm-trash.ts) con sus actividades propias. */
export async function deleteCompany(userId: string, id: string, actorEmail = ''): Promise<boolean> {
  const db = getDb();
  const affected = await companyDependents(userId, [id], db);
  const deleted = (await trashRecords(userId, 'company', [id], actorEmail, db)) > 0;
  if (deleted) await afterCompanyDelete(userId, affected, db);
  return deleted;
}

// ============================================================
// PIPELINES & STAGES
// ============================================================

export interface PipelineWithStages extends CrmPipelineRow {
  stages: CrmStageRow[];
}

/**
 * Pipelines del workspace con sus etapas. Con `scope` (quien mira), sin los
 * limitados a otras personas o equipos (crm_pipelines.access_rule): para el
 * selector, el board, los filtros y los reportes. Sin scope, todos (admins,
 * importaciones, workflows).
 */
export async function listPipelinesWithStages(userId: string, scope?: OwnerScope): Promise<PipelineWithStages[]> {
  const db = getDb();
  const pipelines = ((await db
    .prepare('SELECT * FROM crm_pipelines WHERE user_id = ? ORDER BY position ASC, created_at ASC')
    .all(userId)) as CrmPipelineRow[]).filter((p) => canSeePipeline(scope, p.id));
  const stageStmt = db.prepare(
    'SELECT * FROM crm_stages WHERE pipeline_id = ? ORDER BY position ASC',
  );
  return Promise.all(
    pipelines.map(async (p) => ({ ...p, stages: (await stageStmt.all(p.id)) as CrmStageRow[] })),
  );
}

async function getOwnedPipeline(userId: string, id: string): Promise<CrmPipelineRow | null> {
  return (
    ((await getDb()
      .prepare('SELECT * FROM crm_pipelines WHERE id = ? AND user_id = ?')
      .get(id, userId)) as CrmPipelineRow | undefined) ?? null
  );
}

/** Stage cuyo pipeline pertenece al usuario (las stages no tienen user_id propio). */
async function getOwnedStage(userId: string, id: string): Promise<CrmStageRow | null> {
  return (
    ((await getDb()
      .prepare(
        `SELECT s.* FROM crm_stages s
         JOIN crm_pipelines p ON p.id = s.pipeline_id
         WHERE s.id = ? AND p.user_id = ?`,
      )
      .get(id, userId)) as CrmStageRow | undefined) ?? null
  );
}

export async function createPipeline(userId: string, name: string): Promise<CrmPipelineRow> {
  const db = getDb();
  const id = crypto.randomUUID();
  const maxPos = (
    (await db
      .prepare('SELECT COALESCE(MAX(position), -1) AS m FROM crm_pipelines WHERE user_id = ?')
      .get(userId)) as {
      m: number;
    }
  ).m;
  await db
    .prepare('INSERT INTO crm_pipelines (id, user_id, name, position) VALUES (?, ?, ?, ?)')
    .run(id, userId, name, maxPos + 1);
  return (await db.prepare('SELECT * FROM crm_pipelines WHERE id = ?').get(id)) as CrmPipelineRow;
}

export async function renamePipeline(
  userId: string,
  id: string,
  name: string,
): Promise<CrmPipelineRow | null> {
  const db = getDb();
  if (!(await getOwnedPipeline(userId, id))) return null;
  await db.prepare('UPDATE crm_pipelines SET name = ? WHERE id = ?').run(name, id);
  return (await db.prepare('SELECT * FROM crm_pipelines WHERE id = ?').get(id)) as CrmPipelineRow;
}

/** Guarda las reglas del pipeline (solo admins: lo chequea la ruta). Las etapas elegidas tienen que ser del pipeline. */
/** Ajuste del pipeline: al reabrir un deal (de ganado o perdido a abierto) se borra su fecha de cierre (lib/crm-deal-close.ts). */
export async function setPipelineCloseDateClearOnReopen(userId: string, id: string, on: boolean): Promise<CrmPipelineRow | null> {
  const db = getDb();
  if (!(await getOwnedPipeline(userId, id))) return null;
  await db.prepare('UPDATE crm_pipelines SET close_date_clear_on_reopen = ? WHERE id = ?').run(on ? 1 : 0, id);
  return (await db.prepare('SELECT * FROM crm_pipelines WHERE id = ?').get(id)) as CrmPipelineRow;
}

/** Ajuste del pipeline: la fecha de cierre pasa a hoy al ganar o perder un deal (lib/crm-deal-close.ts). */
export async function setPipelineCloseDateAuto(userId: string, id: string, on: boolean): Promise<CrmPipelineRow | null> {
  const db = getDb();
  if (!(await getOwnedPipeline(userId, id))) return null;
  await db.prepare('UPDATE crm_pipelines SET close_date_auto = ? WHERE id = ?').run(on ? 1 : 0, id);
  return (await db.prepare('SELECT * FROM crm_pipelines WHERE id = ?').get(id)) as CrmPipelineRow;
}

export async function setPipelineRules(
  userId: string,
  id: string,
  rules: Partial<PipelineRules> & { create?: StageRule; edit?: StageEditRuleInput },
): Promise<CrmPipelineRow | null> {
  const db = getDb();
  if (!(await getOwnedPipeline(userId, id))) return null;
  const own = new Set(
    ((await db.prepare('SELECT id FROM crm_stages WHERE pipeline_id = ?').all(id)) as Array<{ id: string }>).map((r) => r.id),
  );
  const sets: string[] = [];
  const args: string[] = [];
  for (const [key, col] of [['skip', 'skip_rule'], ['back', 'back_rule'], ['create', 'create_rule']] as const) {
    const rule = rules[key];
    if (!rule) continue;
    // Crear "en todas las etapas" es lo mismo que sin regla.
    const mode = key === 'create' && rule.mode === 'all' ? 'off' : rule.mode;
    sets.push(`${col} = ?`);
    args.push(serializeStageRule({ mode, stageIds: rule.stageIds.filter((sid) => own.has(sid)) }));
  }
  if (rules.edit) {
    // Quién edita deals en ciertas etapas: solo personas y equipos de venta del workspace (los demás se descartan).
    sets.push('edit_rule = ?');
    args.push(await workspaceEditRule(userId, rules.edit, own, db));
  }
  if (sets.length) await db.prepare(`UPDATE crm_pipelines SET ${sets.join(', ')} WHERE id = ?`).run(...args, id);
  return (await db.prepare('SELECT * FROM crm_pipelines WHERE id = ?').get(id)) as CrmPipelineRow;
}

/**
 * Quién ve el pipeline (solo admins: lo chequea la ruta). null = todos; si
 * no, solo las personas y los equipos de venta elegidos (los ajenos al
 * workspace se descartan). Los deals que ya están en el pipeline no cambian.
 */
export async function setPipelineAccess(
  userId: string,
  id: string,
  rule: PipelineAccessRule | null,
): Promise<CrmPipelineRow | null> {
  const db = getDb();
  if (!(await getOwnedPipeline(userId, id))) return null;
  let clean: PipelineAccessRule | null = null;
  if (rule) {
    const people: string[] = [];
    for (const pid of [...new Set(rule.people)].slice(0, 200)) if (await isWorkspacePerson(userId, pid, db)) people.push(pid);
    const teamIds = rule.teams.length
      ? new Set(
          ((await db
            .prepare(`SELECT id FROM crm_sales_teams WHERE user_id = ? AND id IN (${rule.teams.map(() => '?').join(',')})`)
            .all(userId, ...rule.teams)) as Array<{ id: string }>).map((r) => r.id),
        )
      : new Set<string>();
    clean = { people, teams: rule.teams.filter((t) => teamIds.has(t)) };
  }
  await db.prepare('UPDATE crm_pipelines SET access_rule = ? WHERE id = ? AND user_id = ?').run(serializeAccessRule(clean), id, userId);
  return (await db.prepare('SELECT * FROM crm_pipelines WHERE id = ?').get(id)) as CrmPipelineRow;
}

export type DeletePipelineResult = { ok: true } | { ok: false; reason: 'not_found' | 'not_empty' };

/** Solo borra pipelines sin deals (las stages caen en cascada). */
export async function deletePipeline(userId: string, id: string): Promise<DeletePipelineResult> {
  const db = getDb();
  if (!(await getOwnedPipeline(userId, id))) return { ok: false, reason: 'not_found' };
  const dealCount = (
    (await db
      .prepare('SELECT COUNT(*) AS c FROM crm_deals WHERE pipeline_id = ? AND user_id = ?')
      .get(id, userId)) as { c: number }
  ).c;
  if (dealCount > 0) return { ok: false, reason: 'not_empty' };
  await db.prepare('DELETE FROM crm_pipelines WHERE id = ?').run(id);
  return { ok: true };
}

export async function createStage(
  userId: string,
  pipelineId: string,
  data: { name: string; probability?: number },
): Promise<CrmStageRow | null> {
  const db = getDb();
  if (!(await getOwnedPipeline(userId, pipelineId))) return null;
  const id = crypto.randomUUID();
  const maxPos = (
    (await db
      .prepare('SELECT COALESCE(MAX(position), -1) AS m FROM crm_stages WHERE pipeline_id = ?')
      .get(pipelineId)) as { m: number }
  ).m;
  await db
    .prepare(
      'INSERT INTO crm_stages (id, pipeline_id, name, probability, position) VALUES (?, ?, ?, ?, ?)',
    )
    .run(id, pipelineId, data.name, data.probability ?? 0, maxPos + 1);
  return (await db.prepare('SELECT * FROM crm_stages WHERE id = ?').get(id)) as CrmStageRow;
}

export async function updateStage(
  userId: string,
  id: string,
  data: {
    name?: string;
    probability?: number;
    isWon?: boolean;
    isLost?: boolean;
    rottingDays?: number | null;
    /** Propiedades obligatorias para entrar (lib/crm-stage-rules.ts). */
    requiredFields?: string[];
  },
): Promise<CrmStageRow | null> {
  const db = getDb();
  if (!(await getOwnedStage(userId, id))) return null;
  const sets: Array<[string, string | number | null]> = [];
  if (data.requiredFields !== undefined) sets.push(['required_fields', JSON.stringify(normalizeRequiredFields(data.requiredFields))]);
  if (data.rottingDays !== undefined) sets.push(['rotting_days', data.rottingDays]);
  if (data.name !== undefined) sets.push(['name', data.name]);
  if (data.probability !== undefined) sets.push(['probability', data.probability]);
  if (data.isWon !== undefined) sets.push(['is_won', data.isWon ? 1 : 0]);
  if (data.isLost !== undefined) sets.push(['is_lost', data.isLost ? 1 : 0]);
  if (sets.length) {
    await db
      .prepare(`UPDATE crm_stages SET ${sets.map(([c]) => `${c} = ?`).join(', ')} WHERE id = ?`)
      .run(...sets.map(([, v]) => v), id);
  }
  return (await db.prepare('SELECT * FROM crm_stages WHERE id = ?').get(id)) as CrmStageRow;
}

export type DeleteStageResult = { ok: true } | { ok: false; reason: 'not_found' | 'not_empty' };

/** Solo borra stages sin deals. */
export async function deleteStage(userId: string, id: string): Promise<DeleteStageResult> {
  const db = getDb();
  if (!(await getOwnedStage(userId, id))) return { ok: false, reason: 'not_found' };
  const dealCount = (
    (await db
      .prepare('SELECT COUNT(*) AS c FROM crm_deals WHERE stage_id = ? AND user_id = ?')
      .get(id, userId)) as { c: number }
  ).c;
  if (dealCount > 0) return { ok: false, reason: 'not_empty' };
  await db.prepare('DELETE FROM crm_stages WHERE id = ?').run(id);
  return { ok: true };
}

/** Reordena stages: position = índice en el array recibido. */
export async function reorderStages(
  userId: string,
  pipelineId: string,
  stageIds: string[],
): Promise<boolean> {
  const db = getDb();
  if (!(await getOwnedPipeline(userId, pipelineId))) return false;
  await ensureMigrated();
  const tx = await getClient().transaction();
  const tdb = txDb(tx);
  try {
    const stmt = tdb.prepare('UPDATE crm_stages SET position = ? WHERE id = ? AND pipeline_id = ?');
    for (let i = 0; i < stageIds.length; i++) {
      await stmt.run(i, stageIds[i], pipelineId);
    }
    await tx.commit();
  } catch (e) {
    await tx.rollback();
    throw e;
  }
  return true;
}

// ============================================================
// DEALS
// ============================================================

export interface DealFilter {
  pipelineId: string;
  q?: string;
  stageId?: string;
  priority?: string;
  source?: string;
  owner?: string;
  createdFrom?: string;
  createdTo?: string;
  /** Fecha de cierre entre estos días (YYYY-MM-DD, inclusive). */
  closeFrom?: string;
  closeTo?: string;
  /** Última actividad entre estos días (UTC, YYYY-MM-DD, inclusive). */
  activityFrom?: string;
  activityTo?: string;
  /** Sin ninguna actividad registrada (opción "Sin actividad" del filtro rápido). */
  activityNone?: boolean;
  /** Id de tag: solo deals con ese tag. */
  tag?: string;
  /** Deals asociados a esta empresa. */
  companyId?: string;
  /** Solo deals abiertos que pasaron el umbral de rotting de su etapa (lib/crm-rotting.ts). */
  stalled?: boolean;
  custom?: Record<string, string>;
  filters?: FilterCond[] | FilterModel | NestedFilter;
  /** Lista plana de reglas: todas (AND, por defecto) o cualquiera (las listas dinámicas). */
  filtersMatch?: 'all' | 'any';
  filterEnv?: FilterEnv & { strictCustom?: boolean };
  customTypes?: Record<string, FilterFieldType>;
  ownerScope?: OwnerScope;
  sort?: 'newest' | 'oldest' | 'amount' | 'amount_asc' | 'close_date' | 'close_date_desc' | TimeInStageSort | ActivityDateSort | ExtraSort;
  /** "Después por": desempata `sort` (otro valor de los mismos; el de la misma columna no cuenta). */
  sort2?: string;
  page?: number;
  pageSize?: number;
}

/**
 * Misma regla que `isDealRotting`: días enteros sin actividad ni email (o desde el último
 * update) mayores al umbral de la etapa, en etapas abiertas.
 */
export const STALLED_DEAL_SQL = `EXISTS (
  SELECT 1 FROM crm_stages sx
  WHERE sx.id = d.stage_id AND sx.is_won = 0 AND sx.is_lost = 0
    AND julianday('now') - (
      CASE WHEN MAX(
        COALESCE((SELECT julianday(MAX(a.created_at)) FROM crm_activities a WHERE a.deal_id = d.id), 0),
        COALESCE((SELECT julianday(MAX(e.sent_at)) FROM crm_deal_contacts edc
                  JOIN crm_email_contacts ec ON ec.contact_id = edc.contact_id
                  JOIN crm_emails e ON e.id = ec.email_id
                  WHERE edc.deal_id = d.id AND e.sent_at != ''), 0)
      ) > 0
      THEN MAX(
        COALESCE((SELECT julianday(MAX(a.created_at)) FROM crm_activities a WHERE a.deal_id = d.id), 0),
        COALESCE((SELECT julianday(MAX(e.sent_at)) FROM crm_deal_contacts edc
                  JOIN crm_email_contacts ec ON ec.contact_id = edc.contact_id
                  JOIN crm_emails e ON e.id = ec.email_id
                  WHERE edc.deal_id = d.id AND e.sent_at != ''), 0)
      )
      ELSE julianday(d.updated_at) END
    ) >= (CASE WHEN sx.rotting_days IS NOT NULL AND sx.rotting_days > 0 THEN sx.rotting_days ELSE 14 END) + 1
)`;

export type DealListRow = CrmDealRow & {
  stage_name: string | null;
  company_name: string | null;
  company_id: string | null;
  /** Entrada a la etapa actual (lib/crm-stage-time.ts); NULL si el historial no la tiene. */
  stage_entered_at?: string | null;
} & PrivateRefFlags;

const DEAL_ADV_FIELDS: Record<string, AdvancedFieldDef> = {
  name: { expr: 'd.name', type: 'text' },
  amount: { expr: 'd.amount', type: 'number' },
  pipeline: { expr: 'd.pipeline_id', type: 'select' },
  stage: { expr: 'd.stage_id', type: 'select' },
  // Abierto, ganado o perdido según la etapa (la vista "Deals abiertos").
  status: {
    expr: `(SELECT CASE WHEN xst.is_won = 1 THEN 'won' WHEN xst.is_lost = 1 THEN 'lost' ELSE 'open' END
      FROM crm_stages xst WHERE xst.id = d.stage_id)`,
    type: 'select',
  },
  priority: { expr: 'd.priority', type: 'select' },
  source: { expr: 'd.source', type: 'select' },
  currency: { expr: 'd.currency', type: 'select' },
  forecastCategory: { expr: 'd.forecast_category', type: 'select' },
  description: { expr: 'd.description', type: 'text' },
  lostReason: { expr: 'd.lost_reason', type: 'text' },
  dealType: { expr: 'd.deal_type', type: 'select' },
  nextStep: { expr: 'd.next_step', type: 'text' },
  wonReason: { expr: 'd.won_reason', type: 'text' },
  // La empresa principal (con alcance: scopedCompanyNameFields).
  companyName: {
    expr: `(SELECT xco.name FROM crm_deal_companies xpdc JOIN crm_companies xco ON xco.id = xpdc.company_id
      WHERE xpdc.deal_id = d.id AND xpdc.is_primary = 1)`,
    type: 'text',
  },
  closeDate: { expr: 'd.close_date', type: 'date', date: 'day' },
  closedAt: { expr: 'd.closed_at', type: 'date' },
  // Días en la etapa actual, como la columna; vacío en los cerrados (HubSpot "Time in current stage").
  timeInStage: { expr: timeInStageDaysSql('d'), type: 'number' },
  ...activityDateAdvFields('d'),
};

/** Propiedades de un lead asociado (alias l), las mismas que LEAD_LIST_FIELDS. */
const LEAD_ASSOC_FIELDS: Record<string, AdvancedFieldDef> = {
  name: { expr: 'l.name', type: 'text' },
  stage: { expr: 'l.stage_id', type: 'select' },
  status: { expr: '(SELECT xls.kind FROM crm_lead_stages xls WHERE xls.id = l.stage_id)', type: 'select' },
  source: { expr: 'l.source', type: 'select' },
  owner: { expr: 'l.owner_id', type: 'select', owner: true },
  created: { expr: 'l.created_at', type: 'date', date: 'utc' },
};

/** Propiedades de un ticket asociado (alias tk), las del listado de tickets. */
const TICKET_ASSOC_FIELDS: Record<string, AdvancedFieldDef> = {
  name: { expr: 'tk.name', type: 'text' },
  pipeline: { expr: '(SELECT xts.pipeline_id FROM crm_ticket_stages xts WHERE xts.id = tk.stage_id)', type: 'select' },
  stage: { expr: 'tk.stage_id', type: 'select' },
  status: { expr: '(SELECT xts.kind FROM crm_ticket_stages xts WHERE xts.id = tk.stage_id)', type: 'select' },
  priority: { expr: 'tk.priority', type: 'select' },
  source: { expr: 'tk.source', type: 'select' },
  owner: { expr: 'tk.owner_id', type: 'select', owner: true },
  created: { expr: 'tk.created_at', type: 'date', date: 'utc' },
  closedAt: { expr: 'tk.closed_at', type: 'date' },
};

/** Propiedades de fábrica del listado de tickets (alias t), para su filtro avanzado. */
const TICKET_ADV_FIELDS: Record<string, AdvancedFieldDef> = {
  name: { expr: 't.name', type: 'text' },
  description: { expr: 't.description', type: 'text' },
  pipeline: { expr: '(SELECT xts.pipeline_id FROM crm_ticket_stages xts WHERE xts.id = t.stage_id)', type: 'select' },
  stage: { expr: 't.stage_id', type: 'select' },
  status: { expr: '(SELECT xts.kind FROM crm_ticket_stages xts WHERE xts.id = t.stage_id)', type: 'select' },
  priority: { expr: 't.priority', type: 'select' },
  source: { expr: 't.source', type: 'select' },
  owner: { expr: 't.owner_id', type: 'select', owner: true },
  created: { expr: 't.created_at', type: 'date', date: 'utc' },
  updated: { expr: 't.updated_at', type: 'date', date: 'utc' },
  closedAt: { expr: 't.closed_at', type: 'date' },
};

/** Propiedades de fábrica del listado de leads (alias l), para su filtro avanzado. */
const LEAD_ADV_FIELDS: Record<string, AdvancedFieldDef> = {
  ...LEAD_ASSOC_FIELDS,
  disqualifyReason: { expr: 'l.disqualify_reason', type: 'text' },
  updated: { expr: 'l.updated_at', type: 'date', date: 'utc' },
  convertedAt: { expr: 'l.converted_at', type: 'date' },
};

/**
 * Cómo se llega del registro del listado (alias de afuera) a cada objeto
 * asociado (alias de adentro, el de su mapa de propiedades). La empresa de un
 * contacto cuenta la principal y las demás asociadas. El lead de un deal es
 * el que se convirtió en él. Los leads y los tickets de un contacto o una
 * empresa son aquellos donde es el principal o uno de los demás
 * (crm_lead_contacts, crm_lead_companies, crm_ticket_contacts,
 * crm_ticket_companies); los tickets de un deal, los que lo tienen como deal.
 */
const ASSOC_LINKS: Record<'contacts' | 'companies' | 'deals' | 'tickets' | 'leads', Partial<Record<AssocFilterKind, { alias: string; head: string }>>> = {
  contacts: {
    company: {
      alias: 'co',
      head: `EXISTS (SELECT 1 FROM crm_companies co WHERE co.user_id = c.user_id
        AND (co.id = c.company_id OR co.id IN (SELECT xfa.company_id FROM crm_contact_companies xfa WHERE xfa.contact_id = c.id))`,
    },
    deal: {
      alias: 'd',
      head: 'EXISTS (SELECT 1 FROM crm_deal_contacts xfa JOIN crm_deals d ON d.id = xfa.deal_id WHERE xfa.contact_id = c.id AND d.user_id = c.user_id',
    },
    lead: {
      alias: 'l',
      head: `EXISTS (SELECT 1 FROM crm_leads l WHERE l.user_id = c.user_id
        AND (l.contact_id = c.id OR l.id IN (SELECT xfa.lead_id FROM crm_lead_contacts xfa WHERE xfa.contact_id = c.id AND xfa.user_id = c.user_id))`,
    },
    ticket: {
      alias: 'tk',
      head: `EXISTS (SELECT 1 FROM crm_tickets tk WHERE tk.user_id = c.user_id
        AND (tk.contact_id = c.id OR tk.id IN (SELECT xfa.ticket_id FROM crm_ticket_contacts xfa WHERE xfa.contact_id = c.id AND xfa.user_id = c.user_id))`,
    },
  },
  companies: {
    contact: {
      alias: 'c',
      head: `EXISTS (SELECT 1 FROM crm_contacts c WHERE c.user_id = co.user_id
        AND (c.company_id = co.id OR c.id IN (SELECT xfa.contact_id FROM crm_contact_companies xfa WHERE xfa.company_id = co.id))`,
    },
    deal: {
      alias: 'd',
      head: 'EXISTS (SELECT 1 FROM crm_deal_companies xfa JOIN crm_deals d ON d.id = xfa.deal_id WHERE xfa.company_id = co.id AND d.user_id = co.user_id',
    },
    lead: {
      alias: 'l',
      head: `EXISTS (SELECT 1 FROM crm_leads l WHERE l.user_id = co.user_id
        AND (l.company_id = co.id OR l.id IN (SELECT xfa.lead_id FROM crm_lead_companies xfa WHERE xfa.company_id = co.id AND xfa.user_id = co.user_id))`,
    },
    ticket: {
      alias: 'tk',
      head: `EXISTS (SELECT 1 FROM crm_tickets tk WHERE tk.user_id = co.user_id
        AND (tk.company_id = co.id OR tk.id IN (SELECT xfa.ticket_id FROM crm_ticket_companies xfa WHERE xfa.company_id = co.id AND xfa.user_id = co.user_id))`,
    },
  },
  deals: {
    company: {
      alias: 'co',
      head: 'EXISTS (SELECT 1 FROM crm_deal_companies xfa JOIN crm_companies co ON co.id = xfa.company_id WHERE xfa.deal_id = d.id AND co.user_id = d.user_id',
    },
    contact: {
      alias: 'c',
      head: 'EXISTS (SELECT 1 FROM crm_deal_contacts xfa JOIN crm_contacts c ON c.id = xfa.contact_id WHERE xfa.deal_id = d.id AND c.user_id = d.user_id',
    },
    lead: { alias: 'l', head: 'EXISTS (SELECT 1 FROM crm_leads l WHERE l.deal_id = d.id AND l.user_id = d.user_id' },
    ticket: { alias: 'tk', head: 'EXISTS (SELECT 1 FROM crm_tickets tk WHERE tk.deal_id = d.id AND tk.user_id = d.user_id' },
  },
  // Un ticket: su contacto y su empresa (el principal y los demás, crm_ticket_contacts y crm_ticket_companies) y su deal.
  tickets: {
    contact: {
      alias: 'c',
      head: `EXISTS (SELECT 1 FROM crm_contacts c WHERE c.user_id = t.user_id
        AND (c.id = t.contact_id OR c.id IN (SELECT xfa.contact_id FROM crm_ticket_contacts xfa WHERE xfa.ticket_id = t.id AND xfa.user_id = t.user_id))`,
    },
    company: {
      alias: 'co',
      head: `EXISTS (SELECT 1 FROM crm_companies co WHERE co.user_id = t.user_id
        AND (co.id = t.company_id OR co.id IN (SELECT xfa.company_id FROM crm_ticket_companies xfa WHERE xfa.ticket_id = t.id AND xfa.user_id = t.user_id))`,
    },
    deal: { alias: 'd', head: 'EXISTS (SELECT 1 FROM crm_deals d WHERE d.id = t.deal_id AND d.user_id = t.user_id' },
  },
  // Un lead: sus contactos y empresas (el principal y los demás, crm_lead_contacts y crm_lead_companies) y el deal que salió de convertirlo.
  leads: {
    contact: {
      alias: 'c',
      head: `EXISTS (SELECT 1 FROM crm_contacts c WHERE c.user_id = l.user_id
        AND (c.id = l.contact_id OR c.id IN (SELECT xfa.contact_id FROM crm_lead_contacts xfa WHERE xfa.lead_id = l.id AND xfa.user_id = l.user_id))`,
    },
    company: {
      alias: 'co',
      head: `EXISTS (SELECT 1 FROM crm_companies co WHERE co.user_id = l.user_id
        AND (co.id = l.company_id OR co.id IN (SELECT xfa.company_id FROM crm_lead_companies xfa WHERE xfa.lead_id = l.id AND xfa.user_id = l.user_id))`,
    },
    deal: { alias: 'd', head: 'EXISTS (SELECT 1 FROM crm_deals d WHERE d.id = l.deal_id AND d.user_id = l.user_id' },
  },
};

const ASSOC_BASE_FIELDS: Record<AssocFilterKind, Record<string, AdvancedFieldDef>> = {
  company: COMPANY_ADV_FIELDS,
  contact: CONTACT_ADV_FIELDS,
  deal: DEAL_ADV_FIELDS,
  lead: LEAD_ASSOC_FIELDS,
  ticket: TICKET_ASSOC_FIELDS,
};

/**
 * Etiquetas de asociación (`assoc.<objeto>.label`): la fila del vínculo (alias
 * `xal`, con `label` y `labels`) unida al otro registro (su alias, para sumarle
 * el alcance de quien mira). La empresa principal de un contacto también está
 * en crm_contact_companies (lib/crm-assoc.ts la espeja en company_id).
 */
const ASSOC_LABEL_LINKS: Record<keyof typeof ASSOC_LINKS, Partial<Record<AssocFilterKind, { alias: string; head: string }>>> = {
  contacts: {
    company: {
      alias: 'co',
      head: 'EXISTS (SELECT 1 FROM crm_contact_companies xal JOIN crm_companies co ON co.id = xal.company_id WHERE xal.contact_id = c.id AND co.user_id = c.user_id',
    },
    deal: {
      alias: 'd',
      head: 'EXISTS (SELECT 1 FROM crm_deal_contacts xal JOIN crm_deals d ON d.id = xal.deal_id WHERE xal.contact_id = c.id AND d.user_id = c.user_id',
    },
  },
  companies: {
    contact: {
      alias: 'c',
      head: 'EXISTS (SELECT 1 FROM crm_contact_companies xal JOIN crm_contacts c ON c.id = xal.contact_id WHERE xal.company_id = co.id AND c.user_id = co.user_id',
    },
    deal: {
      alias: 'd',
      head: 'EXISTS (SELECT 1 FROM crm_deal_companies xal JOIN crm_deals d ON d.id = xal.deal_id WHERE xal.company_id = co.id AND d.user_id = co.user_id',
    },
  },
  deals: {
    company: {
      alias: 'co',
      head: 'EXISTS (SELECT 1 FROM crm_deal_companies xal JOIN crm_companies co ON co.id = xal.company_id WHERE xal.deal_id = d.id AND co.user_id = d.user_id',
    },
    contact: {
      alias: 'c',
      head: 'EXISTS (SELECT 1 FROM crm_deal_contacts xal JOIN crm_contacts c ON c.id = xal.contact_id WHERE xal.deal_id = d.id AND c.user_id = d.user_id',
    },
  },
  // Los vínculos de tickets y leads con contactos, empresas y deals no llevan etiquetas.
  tickets: {},
  leads: {},
};

/** Propiedades de un registro de objeto propio asociado (alias orc), las del listado del objeto. */
const OBJECT_ASSOC_FIELDS: Record<string, AdvancedFieldDef> = {
  name: { expr: 'orc.name', type: 'text' },
  owner: { expr: 'orc.owner_id', type: 'select', owner: true },
  created: { expr: 'orc.created_at', type: 'date', date: 'utc' },
  updated: { expr: 'orc.updated_at', type: 'date', date: 'utc' },
};

/**
 * Los registros de un objeto propio asociados al registro del listado
 * (crm_object_links, del lado del registro del objeto), con OBJECT_ASSOC_ID en
 * lugar del id del objeto (lib/crm-filters.ts fieldDefOf lo reemplaza).
 */
function objectAssocHead(entity: 'contact' | 'company' | 'deal' | 'ticket' | 'lead', outer: string): string {
  return `EXISTS (SELECT 1 FROM crm_object_links xol JOIN crm_object_records orc ON orc.id = xol.record_id
        WHERE xol.user_id = ${outer}.user_id AND xol.entity = '${entity}' AND xol.entity_id = ${outer}.id
        AND orc.user_id = ${outer}.user_id AND orc.object_id = '${OBJECT_ASSOC_ID}'`;
}

const OBJECT_ASSOC_LINKS: Record<keyof typeof ASSOC_LINKS, { alias: string; head: string }> = {
  contacts: { alias: 'orc', head: objectAssocHead('contact', 'c') },
  companies: { alias: 'orc', head: objectAssocHead('company', 'co') },
  deals: { alias: 'orc', head: objectAssocHead('deal', 'd') },
  tickets: { alias: 'orc', head: objectAssocHead('ticket', 't') },
  leads: { alias: 'orc', head: objectAssocHead('lead', 'l') },
};

function assocFilterFields(entity: keyof typeof ASSOC_LINKS): Record<string, AdvancedFieldDef> {
  const out: Record<string, AdvancedFieldDef> = {};
  for (const [kind, link] of Object.entries(ASSOC_LINKS[entity]) as Array<[AssocFilterKind, { alias: string; head: string }]>) {
    for (const key of ASSOC_FILTER_KEYS[kind]) {
      const base = ASSOC_BASE_FIELDS[kind][key];
      if (base) out[`assoc.${kind}.${key}`] = { ...base, exists: link.head, existsAlias: link.alias };
    }
    // Sus propiedades propias (`assoc.<objeto>.custom:<name>`) usan este vínculo; el tipo viene de FilterEnv.assocCustomTypes.
    out[`assoc.${kind}.custom`] = { expr: '', type: 'text', linkOnly: true, exists: link.head, existsAlias: link.alias };
    // Cuántos asociados tiene (los que ve quien mira: scopedAssocFilterFields).
    const countHead = link.head.replace(/^EXISTS \(SELECT 1 FROM/, '(SELECT COUNT(*) FROM');
    out[`assoc.${kind}.count`] = { expr: `${countHead})`, type: 'number', countHead, countAlias: link.alias };
  }
  for (const [kind, link] of Object.entries(ASSOC_LABEL_LINKS[entity]) as Array<[AssocFilterKind, { alias: string; head: string }]>) {
    out[`assoc.${kind}.label`] = { expr: 'xal', type: 'select', assocLabels: true, exists: link.head, existsAlias: link.alias };
  }
  // Registros de objetos propios (`assoc.obj:<id>.<prop>`): plantillas que fieldDefOf completa con el id del objeto.
  const obj = OBJECT_ASSOC_LINKS[entity];
  for (const [key, base] of Object.entries(OBJECT_ASSOC_FIELDS)) out[`assoc.obj:*.${key}`] = { ...base, exists: obj.head, existsAlias: obj.alias };
  out['assoc.obj:*.custom'] = { expr: '', type: 'text', linkOnly: true, exists: obj.head, existsAlias: obj.alias };
  // Las etiquetas del vínculo con el registro (las del objeto propio, lista JSON en xol.labels).
  out['assoc.obj:*.label'] = { expr: 'xol', type: 'select', assocLabels: true, labelList: true, exists: obj.head, existsAlias: obj.alias };
  const objCountHead = obj.head.replace(/^EXISTS \(SELECT 1 FROM/, '(SELECT COUNT(*) FROM');
  out['assoc.obj:*.count'] = { expr: `${objCountHead})`, type: 'number', countHead: objCountHead, countAlias: obj.alias };
  return out;
}

/**
 * Cómo se llega de un registro de objeto propio (alias `r`, el del listado
 * del objeto) a sus contactos, empresas, deals, leads y tickets asociados
 * (crm_object_links del lado del registro).
 */
const RECORD_ASSOC_TABLES: Record<AssocFilterKind, { table: string; alias: string }> = {
  contact: { table: 'crm_contacts', alias: 'c' },
  company: { table: 'crm_companies', alias: 'co' },
  deal: { table: 'crm_deals', alias: 'd' },
  lead: { table: 'crm_leads', alias: 'l' },
  ticket: { table: 'crm_tickets', alias: 'tk' },
};

function recordAssocHead(kind: AssocFilterKind): { alias: string; head: string } {
  const { table, alias } = RECORD_ASSOC_TABLES[kind];
  return {
    alias,
    head: `EXISTS (SELECT 1 FROM crm_object_links xol JOIN ${table} ${alias} ON ${alias}.id = xol.entity_id
        WHERE xol.record_id = r.id AND xol.user_id = r.user_id AND xol.entity = '${kind}' AND ${alias}.user_id = r.user_id`,
  };
}

/**
 * Otros registros de objetos propios asociados al registro (`assoc.obj:<id>.*`,
 * con OBJECT_ASSOC_ID en lugar del id del objeto): el par se guarda una vez,
 * desde cualquiera de las dos puntas.
 */
const RECORD_OBJECT_ASSOC_HEAD = `EXISTS (SELECT 1 FROM crm_object_records orc WHERE orc.user_id = r.user_id AND orc.object_id = '${OBJECT_ASSOC_ID}'
        AND orc.id != r.id AND orc.id IN (
          SELECT xol.entity_id FROM crm_object_links xol WHERE xol.user_id = r.user_id AND xol.record_id = r.id AND xol.entity = 'record'
          UNION SELECT xol.record_id FROM crm_object_links xol WHERE xol.user_id = r.user_id AND xol.entity = 'record' AND xol.entity_id = r.id)`;

/**
 * Lo mismo que RECORD_OBJECT_ASSOC_HEAD con la fila del vínculo a la vista
 * (alias xol, en cualquiera de las dos direcciones), para sus etiquetas.
 */
const RECORD_OBJECT_LINK_HEAD = `EXISTS (SELECT 1 FROM crm_object_links xol JOIN crm_object_records orc ON orc.user_id = r.user_id
        AND orc.object_id = '${OBJECT_ASSOC_ID}' AND orc.id != r.id
        AND ((xol.record_id = r.id AND orc.id = xol.entity_id) OR (xol.entity_id = r.id AND orc.id = xol.record_id))
        WHERE xol.user_id = r.user_id AND xol.entity = 'record'`;

const RECORD_ASSOC_FIELDS: Record<string, AdvancedFieldDef> = (() => {
  const out: Record<string, AdvancedFieldDef> = {};
  for (const kind of Object.keys(RECORD_ASSOC_TABLES) as AssocFilterKind[]) {
    const link = recordAssocHead(kind);
    for (const key of ASSOC_FILTER_KEYS[kind]) {
      const base = ASSOC_BASE_FIELDS[kind][key];
      if (base) out[`assoc.${kind}.${key}`] = { ...base, exists: link.head, existsAlias: link.alias };
    }
    // Sus propiedades propias (`assoc.<objeto>.custom:<name>`); el tipo viene de FilterEnv.assocCustomTypes.
    out[`assoc.${kind}.custom`] = { expr: '', type: 'text', linkOnly: true, exists: link.head, existsAlias: link.alias };
    const countHead = link.head.replace(/^EXISTS \(SELECT 1 FROM/, '(SELECT COUNT(*) FROM');
    out[`assoc.${kind}.count`] = { expr: `${countHead})`, type: 'number', countHead, countAlias: link.alias };
    // Las etiquetas del vínculo (las del objeto del listado, lista JSON en xol.labels).
    out[`assoc.${kind}.label`] = { expr: 'xol', type: 'select', assocLabels: true, labelList: true, exists: link.head, existsAlias: link.alias };
  }
  out['assoc.obj:*.label'] = { expr: 'xol', type: 'select', assocLabels: true, labelList: true, exists: RECORD_OBJECT_LINK_HEAD, existsAlias: 'orc' };
  for (const [key, base] of Object.entries(OBJECT_ASSOC_FIELDS)) out[`assoc.obj:*.${key}`] = { ...base, exists: RECORD_OBJECT_ASSOC_HEAD, existsAlias: 'orc' };
  out['assoc.obj:*.custom'] = { expr: '', type: 'text', linkOnly: true, exists: RECORD_OBJECT_ASSOC_HEAD, existsAlias: 'orc' };
  const objCountHead = RECORD_OBJECT_ASSOC_HEAD.replace(/^EXISTS \(SELECT 1 FROM/, '(SELECT COUNT(*) FROM');
  out['assoc.obj:*.count'] = { expr: `${objCountHead})`, type: 'number', countHead: objCountHead, countAlias: 'orc' };
  return out;
})();

/**
 * Las propiedades de los asociados de un registro de objeto propio para su
 * listado (lib/crm-objects.ts), con el alcance de quien mira: solo cuentan los
 * asociados que ve.
 */
export function recordAssocFilterFields(scope: OwnerScope | undefined): Record<string, AdvancedFieldDef> {
  return scopedAssocFilterFields(RECORD_ASSOC_FIELDS, scope);
}

/** Propiedades de fábrica que admite el filtro avanzado de cada objeto (las propias van como `custom:<name>`). */
export const CRM_FILTER_FIELDS = {
  contacts: { alias: 'c', fields: { ...CONTACT_ADV_FIELDS, ...assocFilterFields('contacts') } },
  companies: { alias: 'co', fields: { ...COMPANY_ADV_FIELDS, ...assocFilterFields('companies') } },
  deals: { alias: 'd', fields: { ...DEAL_ADV_FIELDS, ...assocFilterFields('deals') } },
  tickets: { alias: 't', fields: { ...TICKET_ADV_FIELDS, ...assocFilterFields('tickets') } },
  leads: { alias: 'l', fields: { ...LEAD_ADV_FIELDS, ...assocFilterFields('leads') } },
} as const;

/**
 * Las propiedades de asociados con el alcance de quien mira: solo cuentan los
 * asociados que ve (si no, el filtro delataría un vínculo con un registro oculto).
 */
function scopedAssocFilterFields(fields: Record<string, AdvancedFieldDef>, scope: OwnerScope | undefined): Record<string, AdvancedFieldDef> {
  if (!scope) return fields;
  const out = { ...fields };
  for (const [key, def] of Object.entries(fields)) {
    if (def.exists && def.existsAlias) out[key] = { ...def, exists: `${def.exists} AND ${inlineScopeSql(def.existsAlias, scope)}` };
    if (def.countHead && def.countAlias) out[key] = { ...def, expr: `${def.countHead} AND ${inlineScopeSql(def.countAlias, scope)})` };
  }
  return out;
}

/**
 * Las propiedades del filtro avanzado de tickets o leads con el alcance de
 * quien mira (lib/crm-tickets.ts y lib/crm-leads.ts arman su WHERE con esto).
 */
export function scopedListFilterFields(entity: 'tickets' | 'leads', scope: OwnerScope | undefined): Record<string, AdvancedFieldDef> {
  return scopedFilterFields(CRM_FILTER_FIELDS[entity].fields, scope);
}

/** El mapa de propiedades de un listado con todo lo que depende del alcance de quien mira. */
function scopedFilterFields(fields: Record<string, AdvancedFieldDef>, scope: OwnerScope | undefined): Record<string, AdvancedFieldDef> {
  return scopedAssocFilterFields(scopedAssocCountFields(scopedCompanyNameFields(fields, scope), scope), scope);
}

const DEAL_ORDER: Record<Exclude<NonNullable<DealFilter['sort']>, ExtraSort>, string> = {
  newest: 'd.created_at DESC, d.rowid DESC',
  oldest: 'd.created_at ASC, d.rowid ASC',
  amount: 'd.amount DESC, d.id',
  amount_asc: 'd.amount ASC, d.id',
  close_date: "d.close_date IS NULL, d.close_date ASC, d.id",
  close_date_desc: "d.close_date IS NULL, d.close_date DESC, d.id",
  time_in_stage: timeInStageOrderSql('d', true),
  time_in_stage_asc: timeInStageOrderSql('d', false),
  ...activityDateOrders('d'),
};

function dealSortOrder(sort: string | undefined, customTypes: DealFilter['customTypes']): string | null {
  const key = sort ?? 'newest';
  return extraSortOrder('d', key, customTypes) ?? (Object.hasOwn(DEAL_ORDER, key) ? DEAL_ORDER[key as keyof typeof DEAL_ORDER] : null);
}

/** ORDER BY de la tabla de deals: `sort` y, si hay, `sort2` para los empates. */
function dealOrder(f: Pick<DealFilter, 'sort' | 'sort2' | 'customTypes'>): string {
  const primary = dealSortOrder(f.sort, f.customTypes) ?? DEAL_ORDER.newest;
  const sort = f.sort ?? 'newest';
  if (!f.sort2 || sortColumn(f.sort2) === sortColumn(sort) || sortColumn(sort) === 'created') return primary;
  const secondary = sortColumn(f.sort2) === 'created' ? null : dealSortOrder(f.sort2, f.customTypes);
  return secondary ? combineOrders(primary, secondary) : primary;
}

/** Condiciones de los filtros de deals (tabla y board) sobre el alias `d`. */
function appendDealFilters(where: string[], args: Array<string | number>, f: Omit<DealFilter, 'pipelineId'>): void {
  if (f.q) {
    where.push(`d.name LIKE ? ESCAPE '\\'`);
    args.push(`%${escapeLike(f.q)}%`);
  }
  if (f.stageId) {
    where.push('d.stage_id = ?');
    args.push(f.stageId);
  }
  if (f.priority) {
    where.push('d.priority = ?');
    args.push(f.priority);
  }
  if (f.source) {
    where.push('d.source = ?');
    args.push(f.source);
  }
  if (f.owner) {
    where.push('d.owner_id = ?');
    args.push(f.owner);
  }
  appendDayRange(where, args, 'd.created_at', f.createdFrom, f.createdTo, f.filterEnv?.timeZone);
  if (f.closeFrom) {
    where.push('d.close_date IS NOT NULL AND substr(d.close_date, 1, 10) >= ?');
    args.push(f.closeFrom);
  }
  if (f.closeTo) {
    where.push('d.close_date IS NOT NULL AND substr(d.close_date, 1, 10) <= ?');
    args.push(f.closeTo);
  }
  appendDayRange(where, args, 'd.last_activity_at', f.activityFrom, f.activityTo, f.filterEnv?.timeZone);
  if (f.activityNone) where.push('d.last_activity_at IS NULL');
  if (f.tag) {
    where.push(tagCondition('d', 'deal'));
    args.push(f.tag);
  }
  if (f.companyId) {
    where.push('EXISTS (SELECT 1 FROM crm_deal_companies xdc WHERE xdc.deal_id = d.id AND xdc.company_id = ?)');
    args.push(f.companyId);
  }
  if (f.stalled) where.push(STALLED_DEAL_SQL);
  if (f.custom) {
    for (const [name, value] of Object.entries(f.custom)) {
      if (!value || !CUSTOM_NAME.test(name)) continue;
      where.push(`json_extract(d.custom, '$.${name}') = ?`);
      args.push(value);
    }
  }
  appendAdvancedFilters(where, args, 'd', scopedFilterFields(CRM_FILTER_FIELDS.deals.fields, f.ownerScope), f.filters, f.customTypes, f.filtersMatch ?? 'all', f.filterEnv);
  appendOwnerScope(where, args, 'd', f.ownerScope);
}

/** Ids de los deals del pipeline que cumplen el filtro (con el alcance de quien pide), en orden, hasta `cap`. */
export async function listDealIds(userId: string, f: DealFilter, cap: number): Promise<{ ids: string[]; total: number }> {
  const db = getDb();
  // Propiedades calculadas al día antes de leer (lib/crm-calc.ts).
  await ensureCalcFresh(userId, db);
  const where: string[] = ['d.user_id = ?', 'd.pipeline_id = ?'];
  const args: Array<string | number> = [userId, f.pipelineId];
  appendDealFilters(where, args, f);
  const whereSql = where.join(' AND ');
  const total = ((await db.prepare(`SELECT COUNT(*) AS c FROM crm_deals d WHERE ${whereSql}`).get(...args)) as { c: number }).c;
  const order = dealOrder(f);
  const rows = (await db
    .prepare(`SELECT d.id FROM crm_deals d WHERE ${whereSql} ORDER BY ${order} LIMIT ?`)
    .all(...args, Math.max(0, Math.floor(cap)))) as Array<{ id: string }>;
  return { ids: rows.map((r) => r.id), total };
}

export async function listDeals(
  userId: string,
  f: DealFilter,
): Promise<{ rows: DealListRow[]; total: number }> {
  const db = getDb();
  // Propiedades calculadas al día antes de leer (lib/crm-calc.ts).
  await ensureCalcFresh(userId, db);
  const where: string[] = ['d.user_id = ?', 'd.pipeline_id = ?'];
  const args: Array<string | number> = [userId, f.pipelineId];
  appendDealFilters(where, args, f);
  const whereSql = where.join(' AND ');
  const total = (
    (await db.prepare(`SELECT COUNT(*) AS c FROM crm_deals d WHERE ${whereSql}`).get(...args)) as {
      c: number;
    }
  ).c;
  const pageSize = Math.min(Math.max(f.pageSize ?? 25, 1), 100);
  const pages = Math.max(Math.ceil(total / pageSize), 1);
  const page = Math.min(Math.max(f.page ?? 1, 1), pages);
  const rows = (await db
    .prepare(
      `SELECT d.*, s.name AS stage_name,
         (SELECT co.name FROM crm_deal_companies pdc JOIN crm_companies co ON co.id = pdc.company_id
          WHERE pdc.deal_id = d.id AND pdc.is_primary = 1) AS company_name,
         (SELECT pdc.company_id FROM crm_deal_companies pdc WHERE pdc.deal_id = d.id AND pdc.is_primary = 1) AS company_id,
         ${stageEnteredSql('d')} AS stage_entered_at
       FROM crm_deals d
       LEFT JOIN crm_stages s ON s.id = d.stage_id
       WHERE ${whereSql}
       ORDER BY ${dealOrder(f)}
       LIMIT ? OFFSET ?`,
    )
    .all(...args, pageSize, (page - 1) * pageSize)) as DealListRow[];
  // La empresa primaria que la persona no ve sale como "Registro privado".
  return { rows: await maskPrivateRefs(userId, rows, [PRIVATE_REFS.company(['company_name'])], f.ownerScope, db), total };
}

export interface DealTotals {
  count: number;
  /** Montos en la moneda base del workspace. */
  amount: number;
  /** Monto por la probabilidad de su etapa. */
  weighted: number;
  /** Monto de los deals en etapas ganadas. */
  won: number;
}

/** Totales de la tabla de deals: todo lo que cumple el filtro (no solo la página), con el alcance de quien pide. */
export async function dealTotals(userId: string, f: DealFilter): Promise<DealTotals> {
  const where: string[] = ['d.user_id = ?', 'd.pipeline_id = ?'];
  const args: Array<string | number> = [userId, f.pipelineId];
  appendDealFilters(where, args, f);
  const amt = baseAmountSql('d');
  const r = (await getDb()
    .prepare(
      `SELECT COUNT(*) AS count,
         COALESCE(SUM(${amt}), 0) AS amount,
         COALESCE(SUM(${amt} * COALESCE(s.probability, 0) / 100.0), 0) AS weighted,
         COALESCE(SUM(CASE WHEN s.is_won = 1 THEN ${amt} END), 0) AS won
       FROM crm_deals d
       LEFT JOIN crm_stages s ON s.id = d.stage_id
       WHERE ${where.join(' AND ')}`,
    )
    .get(...args)) as DealTotals;
  return { count: Number(r.count), amount: Number(r.amount), weighted: Number(r.weighted), won: Number(r.won) };
}

export interface BoardDeal extends CrmDealRow, PrivateRefFlags {
  contact_id: string | null;
  contact_name: string | null;
  /** Empresa primaria. */
  company_id: string | null;
  company_name: string | null;
  last_activity_at: string | null;
  /** Último email sincronizado o enviado con alguno de los contactos del deal. */
  last_email_at: string | null;
  /** amount convertido a la moneda base del workspace (totales del board). */
  amount_base: number;
  /** Entrada a la etapa actual (lib/crm-stage-time.ts); NULL si el historial no la tiene. */
  stage_entered_at?: string | null;
  /** Calculados en la page (días desde created_at / última actividad / entrada a la etapa). */
  age_days?: number;
  idle_days?: number;
  stage_days?: number | null;
  /** Score con IA guardado (lib/crm-ai.ts) y su primera razón. */
  ai_score?: number | null;
  ai_reason?: string;
}

export interface BoardStage {
  stage: CrmStageRow;
  deals: BoardDeal[];
  count: number;
  amount: number;
}

/** Columnas del kanban: stages ordenados con sus deals (orden position). */
export async function listDealsForBoard(
  userId: string,
  pipelineId: string,
  ownerScope?: OwnerScope,
  /** Filtros de la vista activa (los mismos de la tabla, sin etapa ni orden). */
  filter?: Omit<DealFilter, 'pipelineId' | 'stageId' | 'sort' | 'page' | 'pageSize' | 'ownerScope' | 'companyId'>,
): Promise<BoardStage[]> {
  const db = getDb();
  await ensureCalcFresh(userId, db);
  // Un pipeline limitado a otras personas no existe para quien mira: ni sus etapas.
  if (!canSeePipeline(ownerScope, pipelineId)) return [];
  const scope = ownerScopeSql('d', ownerScope);
  // El pipeline tiene que ser del workspace (sus etapas no salen para otro).
  const fWhere: string[] = [];
  const fArgs: Array<string | number> = [];
  if (filter) appendDealFilters(fWhere, fArgs, filter);
  const filterSql = fWhere.length ? ` AND d.id IN (SELECT d.id FROM crm_deals d WHERE d.user_id = ? AND ${fWhere.join(' AND ')})` : '';
  const stages = (await db
    .prepare(
      `SELECT s.* FROM crm_stages s JOIN crm_pipelines p ON p.id = s.pipeline_id
       WHERE s.pipeline_id = ? AND p.user_id = ? ORDER BY s.position ASC`,
    )
    .all(pipelineId, userId)) as CrmStageRow[];
  const rawDeals = (await db
    .prepare(
      `SELECT d.*,
         c.id AS contact_id, co.id AS company_id,
         NULLIF(trim(c.first_name || ' ' || c.last_name), '') AS contact_name,
         co.name AS company_name,
         (SELECT MAX(a.created_at) FROM crm_activities a WHERE a.deal_id = d.id) AS last_activity_at,
         (SELECT MAX(e.sent_at) FROM crm_deal_contacts edc
            JOIN crm_email_contacts ec ON ec.contact_id = edc.contact_id
            JOIN crm_emails e ON e.id = ec.email_id
          WHERE edc.deal_id = d.id AND e.sent_at != '') AS last_email_at,
         ${stageEnteredSql('d')} AS stage_entered_at,
         ${baseAmountSql('d')} AS amount_base
       FROM crm_deals d
       LEFT JOIN crm_contacts c ON c.id = (
         SELECT dc.contact_id FROM crm_deal_contacts dc WHERE dc.deal_id = d.id ORDER BY dc.rowid LIMIT 1
       )
       LEFT JOIN crm_deal_companies pdc ON pdc.deal_id = d.id AND pdc.is_primary = 1
       LEFT JOIN crm_companies co ON co.id = pdc.company_id
       WHERE d.user_id = ? AND d.pipeline_id = ?${scope.sql ? ` AND ${scope.sql}` : ''}${filterSql}
       ORDER BY d.position ASC`,
    )
    .all(userId, pipelineId, ...scope.args, ...(filterSql ? [userId, ...fArgs] : []))) as BoardDeal[];
  // La tarjeta no nombra un contacto o empresa que la persona no ve: sale como "Registro privado".
  const deals = await maskPrivateRefs(
    userId,
    rawDeals,
    [PRIVATE_REFS.contact(['contact_name']), PRIVATE_REFS.company(['company_name'])],
    ownerScope,
    db,
  );
  return stages.map((stage) => {
    const stageDeals = deals.filter((d) => d.stage_id === stage.id);
    return {
      stage,
      deals: stageDeals,
      count: stageDeals.length,
      // Totales en moneda base (deals en otras monedas se convierten).
      amount: stageDeals.reduce((s, d) => s + d.amount_base, 0),
    };
  });
}

export interface DealDetail {
  deal: CrmDealRow;
  stage: CrmStageRow | null;
  pipeline: CrmPipelineRow | null;
  /** `assoc_label`: label de la asociación deal ↔ contacto ('' = sin label). */
  contacts: Array<CrmContactRow & { assoc_label: string; assoc_labels: string }>;
  /** Empresa primaria del deal. */
  company: CrmCompanyRow | null;
  /** Todas las empresas asociadas (primaria primero). */
  companies: DealCompanyRow[];
}

export async function getDeal(userId: string, id: string): Promise<DealDetail | null> {
  const db = getDb();
  // Propiedades calculadas al día antes de leer (lib/crm-calc.ts).
  await ensureCalcFresh(userId, db);
  const deal = (await db
    .prepare('SELECT * FROM crm_deals WHERE id = ? AND user_id = ?')
    .get(id, userId)) as CrmDealRow | undefined;
  if (!deal) return null;
  const stage =
    ((await db.prepare('SELECT * FROM crm_stages WHERE id = ?').get(deal.stage_id)) as
      | CrmStageRow
      | undefined) ?? null;
  const pipeline =
    ((await db.prepare('SELECT * FROM crm_pipelines WHERE id = ?').get(deal.pipeline_id)) as
      | CrmPipelineRow
      | undefined) ?? null;
  const contacts = (await db
    .prepare(
      `SELECT c.*, dc.label AS assoc_label, dc.labels AS assoc_labels FROM crm_contacts c
       JOIN crm_deal_contacts dc ON dc.contact_id = c.id
       WHERE dc.deal_id = ?
       ORDER BY dc.rowid ASC`,
    )
    .all(id)) as Array<CrmContactRow & { assoc_label: string; assoc_labels: string }>;
  const companies = await listDealCompanies(userId, id, db);
  const primary = companies.find((c) => c.is_primary) ?? null;
  let company: CrmCompanyRow | null = null;
  if (primary) {
    const { is_primary: _p, ...row } = primary;
    company = row;
  }
  return { deal, stage, pipeline, contacts, company, companies };
}

export interface DealInput {
  pipelineId?: string;
  stageId?: string;
  name?: string;
  amount?: number;
  currency?: string;
  closeDate?: string | null;
  priority?: string;
  source?: string;
  description?: string;
  lostReason?: string;
  /** '' (sin tipo) o una opción de deal type del workspace (DEAL_TYPES o propias). */
  dealType?: string;
  nextStep?: string;
  wonReason?: string;
  ownerId?: string | null;
  custom?: Record<string, unknown>;
  contactIds?: string[];
  addContactIds?: string[];
  removeContactIds?: string[];
  /** Empresa primaria (se asocia si hace falta). */
  companyId?: string | null;
  /** Empresas a asociar (no primarias, salvo que no haya otra). */
  companyIds?: string[];
  /** true = el amount es manual aunque haya line items. */
  amountOverride?: boolean;
}

export type CreateDealResult =
  | { ok: true; deal: CrmDealRow }
  | { ok: false; reason: 'invalid_pipeline' | 'invalid_stage' };

async function stageInPipeline(stageId: string, pipelineId: string): Promise<CrmStageRow | null> {
  return (
    ((await getDb()
      .prepare('SELECT * FROM crm_stages WHERE id = ? AND pipeline_id = ?')
      .get(stageId, pipelineId)) as CrmStageRow | undefined) ?? null
  );
}

async function setDealContacts(
  dealId: string,
  contactIds: string[],
  db: Db = getDb(),
): Promise<void> {
  // Los contactos que siguen conservan las etiquetas de su asociación.
  const labels = (await db
    .prepare("SELECT contact_id, label, labels FROM crm_deal_contacts WHERE deal_id = ? AND (label != '' OR labels != '')")
    .all(dealId)) as Array<{ contact_id: string; label: string; labels: string }>;
  const keep = new Map(labels.map((r) => [r.contact_id, r]));
  await db.prepare('DELETE FROM crm_deal_contacts WHERE deal_id = ?').run(dealId);
  const insert = db.prepare(
    'INSERT OR IGNORE INTO crm_deal_contacts (deal_id, contact_id, label, labels) VALUES (?, ?, ?, ?)',
  );
  for (const contactId of contactIds) await insert.run(dealId, contactId, keep.get(contactId)?.label ?? '', keep.get(contactId)?.labels ?? '');
}

export async function createDeal(userId: string, data: DealInput): Promise<CreateDealResult> {
  const db = getDb();
  const pipeline = data.pipelineId ? await getOwnedPipeline(userId, data.pipelineId) : null;
  if (!data.pipelineId || !pipeline) {
    return { ok: false, reason: 'invalid_pipeline' };
  }
  const stage = data.stageId ? await stageInPipeline(data.stageId, data.pipelineId) : null;
  if (!data.stageId || !stage) {
    return { ok: false, reason: 'invalid_stage' };
  }
  await assertRefs(userId, { ownerId: data.ownerId, companyId: data.companyId }, db);
  for (const companyId of data.companyIds ?? []) await assertRefs(userId, { companyId }, db);
  await assertUniqueCustom(userId, 'deals', null, data.custom, {}, db);
  // Deal type y prioridad: una opción activa del workspace ('' deja el tipo sin elegir).
  const dealOptionSets = await listOptionSets(userId, db);
  // Una prioridad vacía cuenta como sin prioridad: un deal siempre tiene una.
  const askedPriority = data.priority?.trim() ? data.priority : undefined;
  await assertOptionValues(userId, { dealType: data.dealType, priority: askedPriority, source: data.source }, null, db, dealOptionSets);
  // Sin prioridad: la de siempre (medium) si sigue activa; si no, la primera activa.
  const priority = askedPriority ?? defaultOptionValue(dealOptionSets.priority, 'priority');
  const contactIds = await ownedContactIds(userId, data.contactIds ?? [], db);
  const currency = (data.currency || (await getCrmSettings(userId, db)).baseCurrency).toUpperCase();
  const id = crypto.randomUUID();
  const maxPos = (
    (await db
      .prepare('SELECT COALESCE(MAX(position), 0) AS m FROM crm_deals WHERE stage_id = ?')
      .get(data.stageId)) as { m: number }
  ).m;
  const ts = now();
  // Un deal que nace en una etapa de ganado o perdido nace cerrado (lib/crm-deal-close.ts): si no, quedaba
  // contando como pipeline abierto y nunca como ganado.
  const closing = closedOnCreate({
    kind: stageKind(stage),
    closeDate: data.closeDate,
    today: todayIn(await getUserTimeZone()),
    now: ts,
    auto: closeDateAutoOf(pipeline as { close_date_auto?: number | null }),
  });
  await ensureMigrated();
  const tx = await getClient().transaction();
  const tdb = txDb(tx);
  try {
    await tdb
      .prepare(
        `INSERT INTO crm_deals
         (id, user_id, owner_id, pipeline_id, stage_id, name, amount, currency, close_date, closed_at, priority,
          source, description, lost_reason, deal_type, next_step, won_reason, position, custom, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        userId,
        data.ownerId ?? userId,
        data.pipelineId!,
        data.stageId!,
        data.name ?? '',
        data.amount ?? 0,
        currency,
        closing.closeDate,
        closing.closedAt,
        priority,
        data.source ?? '',
        data.description ?? '',
        data.lostReason ?? '',
        data.dealType ?? '',
        data.nextStep ?? '',
        data.wonReason ?? '',
        maxPos + 1024,
        JSON.stringify(data.custom ?? {}),
        ts,
        ts,
      );
    await recordStageEntry({ userId, dealId: id, pipelineId: data.pipelineId!, stageId: data.stageId!, at: ts }, tdb);
    if (contactIds.length) await setDealContacts(id, contactIds, tdb);
    if (data.companyId) await associateDealCompany(userId, id, data.companyId, { primary: true }, tdb);
    for (const companyId of data.companyIds ?? []) await associateDealCompany(userId, id, companyId, {}, tdb);
    // Las empresas primarias de los contactos quedan asociadas (como HubSpot).
    if (contactIds.length) await autoAssociateContactCompanies(userId, id, contactIds, tdb);
    await tx.commit();
  } catch (e) {
    await tx.rollback();
    throw e;
  }
  const deal = (await db.prepare('SELECT * FROM crm_deals WHERE id = ?').get(id)) as CrmDealRow;
  await fireEvent(userId, { type: 'deal_created', entity: 'deal', entityId: id });
  return { ok: true, deal };
}

const DEAL_COLS: Record<string, string> = {
  name: 'name',
  amount: 'amount',
  currency: 'currency',
  closeDate: 'close_date',
  priority: 'priority',
  source: 'source',
  description: 'description',
  lostReason: 'lost_reason',
  dealType: 'deal_type',
  nextStep: 'next_step',
  wonReason: 'won_reason',
  ownerId: 'owner_id',
  amountOverride: 'amount_override',
  custom: 'custom',
};

export async function updateDeal(
  userId: string,
  id: string,
  data: DealInput,
  actorEmail = '',
): Promise<CrmDealRow | null> {
  const db = getDb();
  const existing = (await db
    .prepare('SELECT * FROM crm_deals WHERE id = ? AND user_id = ?')
    .get(id, userId)) as CrmDealRow | undefined;
  if (!existing) return null;
  await assertRefs(userId, { ownerId: data.ownerId, companyId: data.companyId }, db);
  for (const companyId of data.companyIds ?? []) await assertRefs(userId, { companyId }, db);
  await assertUniqueCustom(userId, 'deals', id, data.custom, parseCustom(existing.custom), db);
  const patch: Record<string, unknown> = { ...data };
  // Un deal siempre tiene prioridad: una vacía (de una automatización o un flujo) no la borra.
  if (typeof patch.priority === 'string' && !patch.priority.trim()) delete patch.priority;
  await assertOptionValues(userId, { dealType: data.dealType, priority: patch.priority as string | undefined, source: data.source }, existing, db);
  const setIds = data.contactIds ? await ownedContactIds(userId, data.contactIds, db) : undefined;
  const addIds = await ownedContactIds(userId, data.addContactIds ?? [], db);
  if (typeof patch.currency === 'string') patch.currency = patch.currency.toUpperCase();
  if (data.amountOverride !== undefined) patch.amountOverride = data.amountOverride ? 1 : 0;
  // Editar el amount a mano en un deal con line items lo fija (override).
  const lineCount = (
    (await db.prepare('SELECT COUNT(*) AS c FROM crm_line_items WHERE deal_id = ?').get(id)) as { c: number }
  ).c;
  if (data.amount !== undefined && data.amountOverride === undefined && lineCount > 0) patch.amountOverride = 1;
  const sets = toColumnValues(DEAL_COLS, patch);
  const setSql = sets.map(([c]) => `${c} = ?`).join(', ');
  await ensureMigrated();
  const tx = await getClient().transaction();
  const tdb = txDb(tx);
  try {
    await tdb
      .prepare(`UPDATE crm_deals SET ${setSql ? `${setSql}, ` : ''}updated_at = ? WHERE id = ?`)
      .run(...sets.map(([, v]) => v), now(), id);
    if (setIds) await setDealContacts(id, setIds, tdb);
    if (data.removeContactIds?.length) {
      const ph = data.removeContactIds.map(() => '?').join(',');
      await tdb
        .prepare(`DELETE FROM crm_deal_contacts WHERE deal_id = ? AND contact_id IN (${ph})`)
        .run(id, ...data.removeContactIds);
    }
    if (addIds.length) {
      const ins = tdb.prepare(
        'INSERT OR IGNORE INTO crm_deal_contacts (deal_id, contact_id) VALUES (?, ?)',
      );
      for (const contactId of addIds) await ins.run(id, contactId);
    }
    if (data.companyId) await associateDealCompany(userId, id, data.companyId, { primary: true }, tdb);
    for (const companyId of data.companyIds ?? []) await associateDealCompany(userId, id, companyId, {}, tdb);
    const linked = [...(setIds ?? []), ...addIds];
    if (linked.length) await autoAssociateContactCompanies(userId, id, linked, tdb);
    await tx.commit();
  } catch (e) {
    await tx.rollback();
    throw e;
  }
  await logPropertyEvents(userId, 'deal', id, existing as unknown as Record<string, unknown>, sets, actorEmail);
  // Volver a "calcular desde line items" (o cambiar la moneda) recalcula el amount.
  if (lineCount > 0 && (data.amountOverride === false || data.currency !== undefined)) {
    const { recalcDealAmount } = await import('./crm-products');
    await recalcDealAmount(userId, id);
  }
  const deal = (await db.prepare('SELECT * FROM crm_deals WHERE id = ?').get(id)) as CrmDealRow;
  await fireEvent(userId, { type: 'deal_updated', entity: 'deal', entityId: id, payload: { changed: changedFields(existing as unknown as Record<string, unknown>, sets) } });
  return deal;
}

/** Borra un deal: va a la papelera (lib/crm-trash.ts) con sus actividades propias. */
export async function deleteDeal(userId: string, id: string, actorEmail = ''): Promise<boolean> {
  return (await trashRecords(userId, 'deal', [id], actorEmail)) > 0;
}

export async function bulkDeleteDeals(userId: string, ids: string[], actorEmail = ''): Promise<number> {
  return trashRecords(userId, 'deal', ids, actorEmail);
}

export type MoveDealResult =
  | { ok: true; deal: CrmDealRow }
  | { ok: false; reason: 'not_found' | 'invalid_stage' }
  /** La etapa pide propiedades que el deal no tiene (claves de lib/crm-stage-rules.ts). */
  | { ok: false; reason: 'missing_required'; missing: string[] }
  /** La etapa pide aprobación (lib/crm-approvals.ts): `pendingId` si ya hay un pedido abierto. */
  | { ok: false; reason: 'approval_required'; approverIds: string[]; pendingId: string | null }
  /** El pipeline no deja saltear etapas o volver atrás (lib/crm-pipeline-rules.ts). */
  | { ok: false; reason: 'pipeline_rule'; violation: PipelineRuleViolation };

/**
 * ¿Se puede crear un deal en `stageId` de `pipelineId`? Mira "crear solo en
 * estas etapas". Solo para quien la cumple (personas sin rol de admin desde la
 * app); un pipeline o etapa desconocidos responden true y los valida createDeal.
 */
export async function dealCreateStageAllowed(userId: string, pipelineId: string, stageId: string, db: Db = getDb()): Promise<boolean> {
  const pipeline = (await db.prepare('SELECT create_rule FROM crm_pipelines WHERE id = ? AND user_id = ?').get(pipelineId, userId)) as
    | Pick<CrmPipelineRow, 'create_rule'>
    | undefined;
  const rule = createRuleOf(pipeline);
  if (rule.mode === 'off') return true;
  const stages = (await db.prepare('SELECT id FROM crm_stages WHERE pipeline_id = ?').all(pipelineId)) as Array<{ id: string }>;
  return canCreateInStage(stages, rule, stageId);
}

/**
 * "Limitar quién edita deals en estas etapas": ¿`personId` no puede tocar el
 * deal (está en una etapa cerrada para esa persona) o llevarlo a `toStageId`?
 * Solo para quien la cumple (personas sin rol de admin desde la app).
 */
export async function dealStageLocked(
  deal: Pick<CrmDealRow, 'pipeline_id' | 'stage_id'>,
  personId: string,
  toStageId?: string | null,
  db: Db = getDb(),
): Promise<boolean> {
  const pipeline = (await db.prepare('SELECT user_id, edit_rule FROM crm_pipelines WHERE id = ?').get(deal.pipeline_id)) as
    | Pick<CrmPipelineRow, 'user_id' | 'edit_rule'>
    | undefined;
  const rule = editRuleOf(pipeline);
  if (!rule || !pipeline) return false;
  // Los equipos de la persona solo hacen falta si la regla nombra equipos.
  const teams = editRuleNamesTeams(rule) ? await salesTeamIdsOf(pipeline.user_id, personId, db) : [];
  return (
    stageLockedFor(rule, deal.stage_id, personId, teams) ||
    (!!toStageId && toStageId !== deal.stage_id && stageLockedFor(rule, toStageId, personId, teams))
  );
}

/** Lo mismo por id de deal del workspace (false si no existe: lo resuelve quien llama). */
export async function dealIdStageLocked(userId: string, dealId: string, personId: string, toStageId?: string | null, db: Db = getDb()): Promise<boolean> {
  const deal = (await db.prepare('SELECT pipeline_id, stage_id FROM crm_deals WHERE id = ? AND user_id = ?').get(dealId, userId)) as
    | Pick<CrmDealRow, 'pipeline_id' | 'stage_id'>
    | undefined;
  return deal ? dealStageLocked(deal, personId, toStageId, db) : false;
}

/**
 * Qué regla del pipeline rompe mover `deal` a `stageId` (null si ninguna).
 * Solo para quien las cumple: la app y la edición en masa de personas sin rol de admin.
 */
export async function dealPipelineRuleViolation(
  deal: Pick<CrmDealRow, 'pipeline_id' | 'stage_id'>,
  stageId: string,
  db: Db = getDb(),
): Promise<PipelineRuleViolation | null> {
  if (!deal.stage_id || deal.stage_id === stageId) return null;
  const pipeline = (await db.prepare('SELECT skip_rule, back_rule FROM crm_pipelines WHERE id = ?').get(deal.pipeline_id)) as
    | Pick<CrmPipelineRow, 'skip_rule' | 'back_rule'>
    | undefined;
  const rules = pipelineRulesOf(pipeline);
  if (!hasPipelineRules(rules)) return null;
  const stages = (await db
    .prepare('SELECT id, is_won, is_lost FROM crm_stages WHERE pipeline_id = ? ORDER BY position ASC')
    .all(deal.pipeline_id)) as Array<Pick<CrmStageRow, 'id' | 'is_won' | 'is_lost'>>;
  return pipelineRuleViolation(stages, deal.stage_id, stageId, rules);
}

/**
 * Propiedades obligatorias de `stage` que le faltan al deal. Los custom
 * fields que ya no existen no se exigen (si no, ningún deal podría entrar).
 */
export async function dealMissingForStage(userId: string, deal: CrmDealRow, stage: CrmStageRow): Promise<string[]> {
  const required = parseRequiredFields(stage.required_fields);
  if (!required.length) return [];
  const db = getDb();
  const customNames = required.some((k) => k.startsWith('custom:'))
    ? new Set((await listCustomFields(userId, 'deals')).map((f) => `custom:${f.name}`))
    : new Set<string>();
  const effective = required.filter((k) => !k.startsWith('custom:') || customNames.has(k));
  const companies = effective.includes('company')
    ? ((await db.prepare('SELECT COUNT(*) AS c FROM crm_deal_companies WHERE deal_id = ?').get(deal.id)) as { c: number }).c
    : 1;
  const contacts = effective.includes('contacts')
    ? ((await db.prepare('SELECT COUNT(*) AS c FROM crm_deal_contacts WHERE deal_id = ?').get(deal.id)) as { c: number }).c
    : 1;
  return missingRequiredFields(effective, { ...deal, custom: parseCustom(deal.custom) }, { companies, contacts });
}

/**
 * Mueve un deal a otro stage del mismo pipeline.
 * - position: mediana entre vecinos; al final max+1024; al principio min/2.
 * - Semántica de cierre: stage is_won → closed_at=now y lost_reason='';
 *   stage is_lost → closed_at=now (lost_reason solo si vino lostReason);
 *   stage abierto → closed_at=NULL y lost_reason=''.
 */
export async function moveDeal(
  userId: string,
  id: string,
  stageId: string,
  beforeId?: string | null,
  lostReason?: string,
  actorEmail = '',
  /**
   * enforceRequired=false: import y presupuestos aceptados no exigen las
   * propiedades de la etapa ni la aprobación. actorId: quien mueve (los
   * aprobadores de la etapa no necesitan pedir). pipelineRules=true: el
   * movimiento cumple las reglas del pipeline (personas sin rol de admin desde
   * la app; workflows, API, import y admins no).
   */
  opts: {
    enforceRequired?: boolean;
    actorId?: string | null;
    pipelineRules?: boolean;
    /** Quien mueve escribió la fecha de cierre en este mismo movimiento: no se pisa con la de hoy. */
    keepCloseDate?: boolean;
    /** "Deshacer" del board: vuelve a la etapa de recién y borra del historial el paso equivocado (undoStageEntry). */
    undo?: boolean;
  } = {},
): Promise<MoveDealResult> {
  const db = getDb();
  const deal = (await db
    .prepare('SELECT * FROM crm_deals WHERE id = ? AND user_id = ?')
    .get(id, userId)) as CrmDealRow | undefined;
  if (!deal) return { ok: false, reason: 'not_found' };
  const stage = await stageInPipeline(stageId, deal.pipeline_id);
  if (!stage) return { ok: false, reason: 'invalid_stage' };
  if (opts.pipelineRules && deal.stage_id !== stageId) {
    const violation = await dealPipelineRuleViolation(deal, stageId, db);
    if (violation) return { ok: false, reason: 'pipeline_rule', violation };
  }
  let approvedId: string | undefined;
  if (opts.enforceRequired !== false && deal.stage_id !== stageId) {
    const { checkApproval } = await import('./crm-approvals');
    const approval = await checkApproval(userId, deal, stageId, opts.actorId ?? null, db);
    if (approval.needed) {
      return { ok: false, reason: 'approval_required', approverIds: approval.approverIds, pendingId: approval.pending?.id ?? null };
    }
    approvedId = approval.approvedId;
    const missing = await dealMissingForStage(userId, deal, stage);
    if (missing.length) return { ok: false, reason: 'missing_required', missing };
  }

  // Vecinos en el stage destino (sin el deal que se mueve), ordenados por position.
  const siblings = (await db
    .prepare(
      'SELECT id, position FROM crm_deals WHERE stage_id = ? AND id != ? ORDER BY position ASC',
    )
    .all(stageId, id)) as Array<{ id: string; position: number }>;

  let position: number;
  const beforeIdx = beforeId ? siblings.findIndex((s) => s.id === beforeId) : -1;
  if (beforeIdx > 0) {
    position = (siblings[beforeIdx - 1].position + siblings[beforeIdx].position) / 2;
  } else if (beforeIdx === 0) {
    position = siblings[0].position / 2;
  } else {
    // Al final (o beforeId inválido → se interpreta como append).
    position = siblings.length ? siblings[siblings.length - 1].position + 1024 : 1024;
  }

  const ts = now();
  let closedAt: string | null;
  let newLostReason: string;
  if (stage.is_won) {
    closedAt = ts;
    newLostReason = '';
  } else if (stage.is_lost) {
    closedAt = ts;
    newLostReason = lostReason !== undefined ? lostReason : deal.lost_reason;
  } else {
    closedAt = null;
    newLostReason = '';
  }

  const oldStage = deal.stage_id
    ? ((await db.prepare('SELECT name, is_won, is_lost FROM crm_stages WHERE id = ?').get(deal.stage_id)) as
        | { name: string; is_won: number; is_lost: number }
        | undefined)
    : undefined;
  const oldStageName = oldStage?.name ?? '';
  // Como HubSpot: al ganarse o perderse, la fecha de cierre pasa a hoy (salvo que el pipeline lo tenga apagado),
  // y al reabrirse se borra si el pipeline lo pide.
  let newCloseDate: string | null | undefined;
  if (deal.stage_id !== stageId && stageKind(stage) !== stageKind(oldStage)) {
    const pipelineRow = (await db.prepare('SELECT * FROM crm_pipelines WHERE id = ?').get(deal.pipeline_id)) as
      | { close_date_auto?: number | null; close_date_clear_on_reopen?: number | null }
      | undefined;
    newCloseDate = closeDateAfterMove({
      from: stageKind(oldStage),
      to: stageKind(stage),
      today: todayIn(await getUserTimeZone()),
      auto: closeDateAutoOf(pipelineRow),
      explicit: opts.keepCloseDate,
      clearOnReopen: closeDateClearOnReopenOf(pipelineRow),
    });
    if (newCloseDate !== undefined && (deal.close_date ?? '').slice(0, 10) === (newCloseDate ?? '')) newCloseDate = undefined;
  }
  await db
    .prepare(
      `UPDATE crm_deals
     SET stage_id = ?, position = ?, closed_at = ?, lost_reason = ?, updated_at = ?${newCloseDate !== undefined ? ', close_date = ?' : ''}
     WHERE id = ?`,
    )
    .run(stageId, position, closedAt, newLostReason, ts, ...(newCloseDate !== undefined ? [newCloseDate] : []), id);
  // El cambio de fecha queda en el historial de la propiedad, como cualquier edición.
  if (newCloseDate !== undefined) {
    await logPropertyEvents(userId, 'deal', id, deal as unknown as Record<string, unknown>, [['close_date', newCloseDate]], actorEmail, db);
  }
  if (approvedId) {
    const { consumeApproval } = await import('./crm-approvals');
    await consumeApproval(approvedId, db);
  }
  const oldStageId = deal.stage_id;
  // Historial completo de etapas (recorrido de deals, lib/crm-stage-history.ts).
  if (oldStageId !== stageId) {
    const entry = { userId, dealId: id, pipelineId: deal.pipeline_id, stageId, at: ts };
    await (opts.undo ? undoStageEntry(entry, db) : recordStageEntry(entry, db));
  }
  if (oldStageName !== stage.name) {
    await db
      .prepare(
        `INSERT INTO crm_property_events
         (id, user_id, entity, entity_id, field, old_value, new_value, actor_email)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(crypto.randomUUID(), userId, 'deal', id, 'stage', oldStageName, stage.name, actorEmail);
  }

  const movedDeal = (await db.prepare('SELECT * FROM crm_deals WHERE id = ?').get(id)) as CrmDealRow;

  if (oldStageId !== stageId) {
    await fireEvent(userId, {
      type: 'deal_stage_changed',
      entity: 'deal',
      entityId: id,
      payload: { oldStageId, newStageId: stageId },
    });
    if (stage.is_won) {
      await fireEvent(userId, { type: 'deal_won', entity: 'deal', entityId: id });
    }
    if (stage.is_lost) {
      await fireEvent(userId, { type: 'deal_lost', entity: 'deal', entityId: id });
    }
  }

  return { ok: true, deal: movedDeal };
}

// ============================================================
// ACTIVITIES
// ============================================================

export interface ActivityInput {
  type?: ActivityType;
  subject?: string;
  body?: string;
  dueAt?: string | null;
  direction?: string;
  outcome?: string;
  /** Llamadas: '' = teléfono, 'whatsapp'. Solo cuenta para type 'call'. */
  channel?: string;
  durationMin?: number | null;
  contactId?: string | null;
  companyId?: string | null;
  dealId?: string | null;
  /** Más contactos, empresas y deals además del principal (lib/crm-activity-links.ts); undefined no los cambia. */
  extraContactIds?: string[] | null;
  extraCompanyIds?: string[] | null;
  extraDealIds?: string[] | null;
  /** Lead (lib/crm-leads.ts) o registro de un objeto propio (lib/crm-objects.ts). */
  leadId?: string | null;
  /** Ticket del CRM (lib/crm-tickets.ts). */
  ticketId?: string | null;
  objectRecordId?: string | null;
  projectId?: string | null;
  ownerId?: string | null;
  /** Solo tareas: al completarla se crea la siguiente (lib/crm-task-repeat.ts). */
  repeat?: TaskRepeat;
  /** Solo tareas: '' = to-do, 'call' o 'email' (cuenta como contacto al completarse). */
  taskKind?: TaskKind;
  /** Solo tareas: '' (sin prioridad), 'low', 'medium' o 'high' (lib/tasks.ts). */
  priority?: TaskPriority;
  /**
   * Solo tareas: estado como en HubSpot (lib/tasks-shared.ts). 'completed' la completa (igual que `done: true`);
   * cualquier otro la deja abierta con ese estado.
   */
  status?: TaskStatus;
  /** Solo tareas: cola con nombre (lib/crm-task-queues.ts). La ruta comprueba que quien edita la ve. */
  queueId?: string | null;
  /** Solo tareas: recordatorio a quien la tiene, en UTC (lib/crm-task-reminders.ts). */
  reminderAt?: string | null;
  /** C1: 'md' = nota con formato (solo notas). */
  bodyFormat?: NoteFormat;
}

/** Cuerpo y formato a guardar: markdown saneado en una nota con formato (C1), texto plano tal cual en el resto. */
function bodyToStore(type: string, body: string, format: NoteFormat | undefined | null): { body: string; format: NoteFormat } {
  if (type === 'note' && format === 'md') return { body: sanitizeNoteMarkdown(body), format: 'md' };
  return { body, format: 'text' };
}

export type ActivityListRow = CrmActivityRow & {
  contact_name: string | null;
  company_name: string | null;
  deal_name: string | null;
  owner_name: string | null;
  project_name: string | null;
  project_color: string | null;
  /** Salió de un chat de Lines que quien lee no ve: el título es el marcador y no hay notas (lib/crm-chat-privacy.ts). */
  chat_private?: 1;
};

/**
 * Las filas como las ve `reader`: las tareas de chats de Lines que no ve, con el marcador en lugar del
 * título y sin notas. Sin lector, tal cual.
 */
async function forReader<T extends { id: string; subject: string; body: string }>(
  userId: string,
  rows: T[],
  reader: ChatReader | null | undefined,
): Promise<T[]> {
  if (!reader || !rows.length) return rows;
  const { redactChatTasks } = await import('./crm-chat-privacy');
  return redactChatTasks(userId, rows, reader);
}

const ACTIVITY_SELECT = `
  SELECT a.*,
    NULLIF(trim(c.first_name || ' ' || c.last_name), '') AS contact_name,
    co.name AS company_name,
    d.name AS deal_name,
    u.name AS owner_name,
    p.name AS project_name,
    p.color AS project_color
  FROM crm_activities a
  LEFT JOIN crm_contacts c ON c.id = a.contact_id
  LEFT JOIN crm_companies co ON co.id = a.company_id
  LEFT JOIN crm_deals d ON d.id = a.deal_id
  LEFT JOIN users u ON u.id = a.owner_id
  LEFT JOIN crm_task_projects p ON p.id = a.project_id
`;

async function assertActivityRefs(userId: string, data: ActivityInput, db: Db): Promise<void> {
  await assertRefs(
    userId,
    { contactId: data.contactId, companyId: data.companyId, dealId: data.dealId, ownerId: data.ownerId },
    db,
  );
  if (data.extraContactIds?.length || data.extraCompanyIds?.length || data.extraDealIds?.length) {
    const { assertExtraLinks } = await import('./crm-activity-links');
    await assertExtraLinks(userId, data, undefined, db);
  }
  if (data.leadId && !(await db.prepare('SELECT 1 FROM crm_leads WHERE id = ? AND user_id = ?').get(data.leadId, userId))) {
    throw new CrmRefError('invalid_lead');
  }
  if (data.ticketId && !(await db.prepare('SELECT 1 FROM crm_tickets WHERE id = ? AND user_id = ?').get(data.ticketId, userId))) {
    throw new CrmRefError('invalid_ticket');
  }
  if (
    data.objectRecordId &&
    !(await db.prepare('SELECT 1 FROM crm_object_records WHERE id = ? AND user_id = ?').get(data.objectRecordId, userId))
  ) {
    throw new CrmRefError('invalid_record');
  }
  if (
    data.projectId &&
    !(await db
      .prepare('SELECT 1 FROM crm_task_projects WHERE id = ? AND user_id = ?')
      .get(data.projectId, userId))
  ) {
    throw new CrmRefError('invalid_project');
  }
  if (data.queueId && !(await db.prepare('SELECT 1 FROM crm_task_queues WHERE id = ? AND user_id = ?').get(data.queueId, userId))) {
    throw new CrmRefError('invalid_queue');
  }
}

/**
 * Tareas cuyo vencimiento ya pasó y todavía no dispararon `task_due`.
 * La llama el cron (app/api/cron/tick); cada tarea dispara una sola vez por fecha.
 */
export async function fireDueTasks(limit = 200): Promise<number> {
  const db = getDb();
  const rows = (await db
    .prepare(
      `SELECT id, user_id FROM crm_activities
       WHERE type = 'task' AND done = 0 AND due_at IS NOT NULL AND due_at <= ? AND due_fired_at IS NULL
       ORDER BY due_at ASC LIMIT ?`,
    )
    .all(now(), limit)) as Array<{ id: string; user_id: string }>;
  for (const row of rows) {
    const claimed = await db
      .prepare('UPDATE crm_activities SET due_fired_at = ? WHERE id = ? AND due_fired_at IS NULL')
      .run(now(), row.id);
    if (!claimed.changes) continue;
    await fireEvent(row.user_id, { type: 'task_due', entity: 'task', entityId: row.id });
    const task = (await db.prepare('SELECT * FROM crm_activities WHERE id = ?').get(row.id)) as CrmActivityRow | undefined;
    if (task) {
      const { crmEventOptions } = await import('./crm-event-privacy');
      // Sin el texto de un chat que no ve quien tiene la tarea, y además con lo que ve quien creó cada flow.
      const data = taskEventPayload(await dueTaskForOwner(task));
      await emitEvent(row.user_id, 'task.due', data, await crmEventOptions(row.user_id, 'task.due', data));
    }
  }
  return rows.length;
}

/**
 * El aviso de vencimiento le llega a quien tiene la tarea (sin owner, al dueño del workspace): si la tarea
 * salió de un chat de Lines que esa persona no ve, va sin el texto, con el marcador en el idioma en que se creó.
 */
async function dueTaskForOwner(task: CrmActivityRow): Promise<CrmActivityRow> {
  const origin = (await getDb().prepare('SELECT locale FROM groups_tasks WHERE activity_id = ?').get(task.id)) as { locale: string | null } | undefined;
  if (!origin) return task;
  const { noChatReader, personChatReader } = await import('./crm-chat-privacy');
  // Si no se puede saber qué ve (falla la lectura), va sin el texto. null = ve todos los chats.
  const reader = await personChatReader(task.user_id, task.owner_id ?? task.user_id, origin.locale).catch(() => noChatReader(task.user_id, origin.locale));
  return (await forReader(task.user_id, [task], reader))[0];
}

/** Datos de una tarea para los disparadores de Flow (task.*). */
export function taskEventPayload(task: CrmActivityRow) {
  return {
    task: {
      id: task.id,
      subject: task.subject,
      body: task.body,
      dueAt: task.due_at,
      priority: task.priority ?? '',
      status: taskStatusOf(task),
      done: task.done === 1,
      doneAt: task.done_at ?? null,
      ownerId: task.owner_id,
      contactId: task.contact_id,
      companyId: task.company_id,
      dealId: task.deal_id,
    },
  };
}

export async function createActivity(
  userId: string,
  data: ActivityInput,
  opts: {
    /**
     * Corre después de guardar y antes de emitir task.created: para lo que
     * cambia quién puede leer la tarea (el vínculo con un chat de Lines), así
     * el evento ya sale con eso.
     */
    beforeEvent?: (row: CrmActivityRow) => Promise<void>;
  } = {},
): Promise<CrmActivityRow> {
  const db = getDb();
  await assertActivityRefs(userId, data, db);
  const stored = bodyToStore(data.type ?? 'note', data.body ?? '', data.bodyFormat);
  const id = crypto.randomUUID();
  const ts = now();
  // Estado de la tarea: una que nace hecha queda completada con la hora de alta.
  const status = (data.type ?? 'note') === 'task' && data.status ? storeTaskStatus(data.status) : { done: false, stored: '' as const };
  await db
    .prepare(
      `INSERT INTO crm_activities
       (id, user_id, owner_id, type, subject, body, body_format, due_at, direction, outcome, channel, duration_min,
        contact_id, company_id, deal_id, lead_id, ticket_id, object_record_id, project_id, repeat, task_kind, priority, queue_id, reminder_at,
        task_status, done, done_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      userId,
      data.ownerId ?? null,
      data.type ?? 'note',
      data.subject ?? '',
      stored.body,
      stored.format,
      data.dueAt ?? null,
      data.direction ?? '',
      data.outcome ?? '',
      (data.type ?? 'note') === 'call' ? (data.channel ?? '') : '',
      data.durationMin ?? null,
      data.contactId ?? null,
      data.companyId ?? null,
      data.dealId ?? null,
      data.leadId ?? null,
      data.ticketId ?? null,
      data.objectRecordId ?? null,
      data.projectId ?? null,
      (data.type ?? 'note') === 'task' ? (data.repeat ?? 'none') : 'none',
      (data.type ?? 'note') === 'task' ? (data.taskKind ?? '') : '',
      (data.type ?? 'note') === 'task' ? cleanPriority(data.priority) : '',
      (data.type ?? 'note') === 'task' ? (data.queueId ?? null) : null,
      (data.type ?? 'note') === 'task' ? (data.reminderAt ?? null) : null,
      status.stored,
      status.done ? 1 : 0,
      status.done ? ts : null,
      ts,
      ts,
    );
  // Lead scoring: reuniones, llamadas y notas cuentan como actividad del contacto.
  if (data.contactId) {
    const { recalcContactScoreSafe } = await import('./crm-scoring');
    await recalcContactScoreSafe(userId, data.contactId);
  }
  // Más contactos, empresas y deals que el principal de cada tipo.
  if (data.extraContactIds?.length || data.extraCompanyIds?.length || data.extraDealIds?.length) {
    const { setActivityLinks } = await import('./crm-activity-links');
    await setActivityLinks(userId, id, data, { db });
  }
  const created = (await db.prepare('SELECT * FROM crm_activities WHERE id = ?').get(id)) as CrmActivityRow;
  if (opts.beforeEvent) await opts.beforeEvent(created);
  if (created.type === 'task') {
    const { crmEventOptions } = await import('./crm-event-privacy');
    const data = taskEventPayload(created);
    await emitEvent(userId, 'task.created', data, await crmEventOptions(userId, 'task.created', data));
  }
  // Una tarea cuenta recién cuando se completa (como la "Última actividad").
  if (created.type !== 'task' || created.done === 1) await fireActivityLogged(userId, id);
  return created;
}

/**
 * Se registró una actividad (o se completó una tarea): los workflows por
 * criterios que miran la actividad de su contacto, empresa o deal los
 * revisan (como los criterios de actividad de HubSpot). Solo dispara si algún
 * workflow prendido tiene un criterio de actividad, así registrar notas no
 * cuesta nada en un workspace que no los usa. Nunca tira.
 */
async function fireActivityLogged(userId: string, activityId: string): Promise<void> {
  try {
    const db = getDb();
    const watched = await db
      .prepare(
        `SELECT 1 FROM crm_workflows w JOIN crm_workflow_triggers t ON t.workflow_id = w.id
         WHERE w.user_id = ? AND w.enabled = 1 AND t.type = 'criteria_met' AND instr(w.settings, '"@activity"') > 0 LIMIT 1`,
      )
      .get(userId);
    if (!watched) return;
    const row = (await db
      .prepare('SELECT contact_id, company_id, deal_id FROM crm_activities WHERE id = ? AND user_id = ?')
      .get(activityId, userId)) as { contact_id: string | null; company_id: string | null; deal_id: string | null } | undefined;
    if (!row) return;
    const links = (await db
      .prepare('SELECT kind, record_id FROM crm_activity_links WHERE activity_id = ? AND user_id = ?')
      .all(activityId, userId)) as Array<{ kind: 'contact' | 'company' | 'deal'; record_id: string }>;
    const records = new Map<string, { entity: 'contact' | 'company' | 'deal'; id: string }>();
    const add = (entity: 'contact' | 'company' | 'deal', id: string | null) => {
      if (id) records.set(`${entity}:${id}`, { entity, id });
    };
    add('contact', row.contact_id);
    add('company', row.company_id);
    add('deal', row.deal_id);
    for (const l of links) add(l.kind, l.record_id);
    for (const r of records.values()) {
      await fireEvent(userId, { type: 'criteria_met', entity: r.entity, entityId: r.id, payload: { changed: ['@activity'] } });
    }
  } catch {
    /* no debe bloquear la operación principal */
  }
}

export async function updateActivity(
  userId: string,
  id: string,
  input: ActivityInput & { done?: boolean; pinned?: boolean },
): Promise<CrmActivityRow | null> {
  const db = getDb();
  const existing = (await db
    .prepare('SELECT * FROM crm_activities WHERE id = ? AND user_id = ?')
    .get(id, userId)) as CrmActivityRow | undefined;
  if (!existing) return null;
  await assertActivityRefs(userId, input, db);
  const data = withTaskStatus(input, (input.type ?? existing.type) === 'task');

  const sets: Array<[string, string | number | null]> = [];
  if (data.type !== undefined) sets.push(['type', data.type]);
  if (data.subject !== undefined) sets.push(['subject', data.subject]);
  if (data.body !== undefined || data.bodyFormat !== undefined || (data.type !== undefined && data.type !== existing.type)) {
    // El formato sigue al tipo: una nota con formato que pasa a otro tipo vuelve a texto plano.
    const type = data.type ?? existing.type;
    const format: NoteFormat = type === 'note' && (data.bodyFormat ?? existing.body_format) === 'md' ? 'md' : 'text';
    // Sin cuerpo nuevo: se convierte el de antes para que se lea igual en el formato nuevo.
    const raw =
      data.body ??
      (format === 'text' && existing.body_format === 'md'
        ? activityBodyText(existing)
        : format === 'md' && existing.body_format !== 'md'
          ? plainToMarkdown(existing.body)
          : existing.body);
    const stored = bodyToStore(type, raw, format);
    sets.push(['body', stored.body]);
    sets.push(['body_format', stored.format]);
  }
  if (data.dueAt !== undefined) {
    sets.push(['due_at', data.dueAt]);
    // Nueva fecha → el aviso de vencimiento (task_due) vuelve a quedar pendiente.
    if (data.dueAt !== existing.due_at) sets.push(['due_fired_at', null]);
  }
  if (data.direction !== undefined) sets.push(['direction', data.direction]);
  if (data.outcome !== undefined) sets.push(['outcome', data.outcome]);
  if (data.durationMin !== undefined) sets.push(['duration_min', data.durationMin]);
  if (data.contactId !== undefined) sets.push(['contact_id', data.contactId]);
  if (data.companyId !== undefined) sets.push(['company_id', data.companyId]);
  if (data.dealId !== undefined) sets.push(['deal_id', data.dealId]);
  if (data.projectId !== undefined) sets.push(['project_id', data.projectId]);
  if (data.ownerId !== undefined) sets.push(['owner_id', data.ownerId]);
  if (data.done !== undefined) {
    sets.push(['done', data.done ? 1 : 0]);
    // done → done_at=now; undone → done_at NULL.
    sets.push(['done_at', data.done ? now() : null]);
  }
  // Hecha o reabierta con el check: el estado abierto vuelve a "no empezada" (como en HubSpot).
  if (data.taskStatus !== undefined) sets.push(['task_status', data.taskStatus]);
  else if (data.done === true || (data.done === false && existing.done === 1)) sets.push(['task_status', '']);
  if (data.pinned !== undefined) sets.push(['pinned', data.pinned ? 1 : 0]);
  if (data.repeat !== undefined) sets.push(['repeat', data.repeat]);
  if (data.taskKind !== undefined) sets.push(['task_kind', (data.type ?? existing.type) === 'task' ? data.taskKind : '']);
  if (data.priority !== undefined) sets.push(['priority', (data.type ?? existing.type) === 'task' ? cleanPriority(data.priority) : '']);
  if (data.queueId !== undefined) sets.push(['queue_id', (data.type ?? existing.type) === 'task' ? data.queueId : null]);
  if (data.reminderAt !== undefined) {
    sets.push(['reminder_at', (data.type ?? existing.type) === 'task' ? data.reminderAt : null]);
    // Otra hora → el recordatorio vuelve a quedar pendiente.
    if (data.reminderAt !== existing.reminder_at) sets.push(['reminder_sent_at', null]);
  } else if (data.dueAt !== undefined && data.dueAt !== existing.due_at && existing.reminder_at) {
    // Se movió el vencimiento (posponer, otra fecha): el recordatorio se corre lo mismo y vuelve a quedar pendiente.
    const shifted = shiftReminder(existing.reminder_at, existing.due_at, data.dueAt);
    if (shifted) {
      sets.push(['reminder_at', shifted]);
      sets.push(['reminder_sent_at', null]);
    }
  }
  sets.push(['updated_at', now()]);
  await db
    .prepare(`UPDATE crm_activities SET ${sets.map(([c]) => `${c} = ?`).join(', ')} WHERE id = ?`)
    .run(...sets.map(([, v]) => v), id);
  const updated = (await db.prepare('SELECT * FROM crm_activities WHERE id = ?').get(id)) as CrmActivityRow;
  if (data.done === true && existing.done === 0 && updated.type === 'task') {
    const { crmEventOptions } = await import('./crm-event-privacy');
    const data = taskEventPayload(updated);
    await emitEvent(userId, 'task.completed', data, await crmEventOptions(userId, 'task.completed', data));
  }
  // Una tarea completada cuenta como actividad desde ahora: los criterios de actividad la revisan.
  if (data.done === true && existing.done === 0 && updated.type === 'task') await fireActivityLogged(userId, id);
  if (data.done === true && existing.done === 0 && (await spawnNextRepeat(userId, updated, db))) {
    return (await db.prepare('SELECT * FROM crm_activities WHERE id = ?').get(id)) as CrmActivityRow;
  }
  return updated;
}

/**
 * El estado de la tarea (`status`) en lo que guarda la fila: 'completed' es
 * `done: true`; otro estado la deja abierta (`done: false`) con ese estado.
 * Si llegan los dos, manda el estado. Fuera de una tarea el estado no cuenta.
 */
export function withTaskStatus<T extends ActivityInput & { done?: boolean }>(
  data: T,
  isTask: boolean,
): Omit<T, 'status'> & { taskStatus?: '' | 'in_progress' | 'waiting' | 'deferred' } {
  const { status, ...rest } = data;
  if (!status || !isTask) return rest;
  const s = storeTaskStatus(status);
  return { ...rest, done: s.done, taskStatus: s.stored };
}

/**
 * Tarea con repetición recién completada → crea la siguiente de la serie (una
 * sola vez: repeat_next_id reclama la tarea, reabrir y volver a completar no
 * duplica). Copia asunto, cuerpo, owner, proyecto y registros asociados.
 */
async function spawnNextRepeat(userId: string, task: CrmActivityRow, db: Db): Promise<string | null> {
  const repeat = task.repeat ?? 'none';
  if (task.type !== 'task' || repeat === 'none' || task.repeat_next_id) return null;
  const nextId = crypto.randomUUID();
  const claimed = await db
    .prepare('UPDATE crm_activities SET repeat_next_id = ? WHERE id = ? AND repeat_next_id IS NULL')
    .run(nextId, task.id);
  if (!claimed.changes) return null;
  const ts = now();
  await db
    .prepare(
      `INSERT INTO crm_activities
       (id, user_id, owner_id, type, subject, body, due_at, contact_id, company_id, deal_id, project_id, repeat,
        task_kind, priority, queue_id, reminder_at, created_at, updated_at)
       VALUES (?, ?, ?, 'task', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      nextId,
      userId,
      task.owner_id,
      task.subject,
      task.body,
      nextRepeatDue(task.due_at, repeat),
      task.contact_id,
      task.company_id,
      task.deal_id,
      task.project_id,
      repeat,
      task.task_kind ?? '',
      task.priority ?? '',
      task.queue_id ?? null,
      // El recordatorio de la serie, a la misma distancia del nuevo vencimiento.
      shiftReminder(task.reminder_at, task.due_at, nextRepeatDue(task.due_at, repeat)),
      ts,
      ts,
    );
  // La siguiente de la serie conserva los vínculos (chat, página, etc.), menos el issue de Track.
  await db
    .prepare(
      `INSERT OR IGNORE INTO task_links (task_id, workspace_id, kind, ref_id, created_by, created_at)
       SELECT ?, workspace_id, kind, ref_id, created_by, ? FROM task_links WHERE task_id = ? AND kind != 'track_issue'`,
    )
    .run(nextId, ts, task.id);
  return nextId;
}

/** Borra una actividad: va a la papelera (lib/crm-trash.ts). */
export async function deleteActivity(userId: string, id: string, actorEmail = ''): Promise<boolean> {
  return (await trashRecords(userId, 'activity', [id], actorEmail)) > 0;
}

export async function getActivity(userId: string, id: string, reader?: ChatReader | null): Promise<ActivityListRow | null> {
  const row = ((await getDb()
    .prepare(
      `${ACTIVITY_SELECT}
       WHERE a.id = ? AND a.user_id = ?`,
    )
    .get(id, userId)) as ActivityListRow | undefined) ?? null;
  return row ? (await forReader(userId, [row], reader))[0] : null;
}

// ============================================================
// TASK PROJECTS
// ============================================================

export interface TaskProjectInput {
  name?: string;
  color?: string;
  archived?: boolean;
}

export async function listTaskProjects(userId: string, includeArchived = false): Promise<CrmTaskProjectRow[]> {
  const db = getDb();
  if (includeArchived) {
    return (await db
      .prepare(
        'SELECT * FROM crm_task_projects WHERE user_id = ? ORDER BY archived ASC, name ASC',
      )
      .all(userId)) as CrmTaskProjectRow[];
  }
  return (await db
    .prepare(
      'SELECT * FROM crm_task_projects WHERE user_id = ? AND archived = 0 ORDER BY name ASC',
    )
    .all(userId)) as CrmTaskProjectRow[];
}

export async function getTaskProject(userId: string, id: string): Promise<CrmTaskProjectRow | null> {
  return (
    ((await getDb()
      .prepare('SELECT * FROM crm_task_projects WHERE id = ? AND user_id = ?')
      .get(id, userId)) as CrmTaskProjectRow | undefined) ?? null
  );
}

export async function createTaskProject(userId: string, data: TaskProjectInput): Promise<CrmTaskProjectRow> {
  const db = getDb();
  const id = crypto.randomUUID();
  const ts = now();
  await db
    .prepare(
      `INSERT INTO crm_task_projects (id, user_id, name, color, archived, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      userId,
      data.name ?? 'Project',
      data.color ?? '#666666',
      data.archived ? 1 : 0,
      ts,
      ts,
    );
  return (await db.prepare('SELECT * FROM crm_task_projects WHERE id = ?').get(id)) as CrmTaskProjectRow;
}

export async function updateTaskProject(
  userId: string,
  id: string,
  data: TaskProjectInput,
): Promise<CrmTaskProjectRow | null> {
  const db = getDb();
  const existing = await getTaskProject(userId, id);
  if (!existing) return null;
  const sets: Array<[string, string | number]> = [];
  if (data.name !== undefined) sets.push(['name', data.name]);
  if (data.color !== undefined) sets.push(['color', data.color]);
  if (data.archived !== undefined) sets.push(['archived', data.archived ? 1 : 0]);
  if (sets.length) {
    sets.push(['updated_at', now()]);
    await db
      .prepare(
        `UPDATE crm_task_projects SET ${sets.map(([c]) => `${c} = ?`).join(', ')} WHERE id = ?`,
      )
      .run(...sets.map(([, v]) => v), id);
  }
  return (await db.prepare('SELECT * FROM crm_task_projects WHERE id = ?').get(id)) as CrmTaskProjectRow;
}

export async function deleteTaskProject(userId: string, id: string): Promise<boolean> {
  const db = getDb();
  const project = await getTaskProject(userId, id);
  if (!project) return false;
  await db.prepare('UPDATE crm_activities SET project_id = NULL, updated_at = ? WHERE project_id = ?').run(now(), id);
  return (await db.prepare('DELETE FROM crm_task_projects WHERE id = ? AND user_id = ?').run(id, userId)).changes > 0;
}

// ============================================================
// TASK FILES
// ============================================================

export async function listTaskFiles(activityId: string): Promise<CrmTaskFileRow[]> {
  return (await getDb()
    .prepare(
      'SELECT * FROM crm_task_files WHERE activity_id = ? ORDER BY created_at DESC',
    )
    .all(activityId)) as CrmTaskFileRow[];
}

export async function createTaskFile(
  activityId: string,
  data: { filename: string; contentType: string; size: number; url: string },
): Promise<CrmTaskFileRow> {
  const db = getDb();
  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO crm_task_files (id, activity_id, filename, content_type, size, url)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(id, activityId, data.filename, data.contentType, data.size, data.url);
  return (await db.prepare('SELECT * FROM crm_task_files WHERE id = ?').get(id)) as CrmTaskFileRow;
}

/** Borra el adjunto y su archivo del almacenamiento (en la papelera, en cambio, se conserva). */
export async function deleteTaskFile(activityId: string, fileId: string): Promise<boolean> {
  const db = getDb();
  const row = (await db
    .prepare('SELECT url FROM crm_task_files WHERE id = ? AND activity_id = ?')
    .get(fileId, activityId)) as { url: string } | undefined;
  if (!row) return false;
  await db.prepare('DELETE FROM crm_task_files WHERE id = ? AND activity_id = ?').run(fileId, activityId);
  await deleteUploads([row.url]);
  return true;
}

export interface TimelineFilter {
  contactId?: string;
  companyId?: string;
  dealId?: string;
  leadId?: string;
  ticketId?: string;
  objectRecordId?: string;
  type?: ActivityType;
  limit?: number;
  /** Visibilidad por owner: solo actividades de registros visibles. */
  ownerScope?: OwnerScope;
  /** Quien lee: las tareas de chats de Lines que no ve, sin su texto. */
  chatReader?: ChatReader | null;
}

/** Timeline de un registro (contacto, empresa o deal), más reciente primero. */
export async function listTimeline(
  userId: string,
  f: TimelineFilter,
): Promise<ActivityListRow[]> {
  const db = getDb();
  const where: string[] = ['a.user_id = ?'];
  const args: Array<string | number> = [userId];
  // El registro principal de su tipo o uno de los extra (lib/crm-activity-links.ts).
  const ofRecord = (kind: 'contact' | 'company' | 'deal', id: string) => {
    where.push(`(a.${kind}_id = ? OR a.id IN (SELECT al.activity_id FROM crm_activity_links al WHERE al.user_id = ? AND al.kind = '${kind}' AND al.record_id = ?))`);
    args.push(id, userId, id);
  };
  if (f.contactId) ofRecord('contact', f.contactId);
  if (f.companyId) ofRecord('company', f.companyId);
  if (f.dealId) ofRecord('deal', f.dealId);
  if (f.leadId) {
    where.push('a.lead_id = ?');
    args.push(f.leadId);
  }
  if (f.ticketId) {
    where.push('a.ticket_id = ?');
    args.push(f.ticketId);
  }
  if (f.objectRecordId) {
    where.push('a.object_record_id = ?');
    args.push(f.objectRecordId);
  }
  if (f.type) {
    where.push('a.type = ?');
    args.push(f.type);
  }
  const scope = activityScopeSql('a', f.ownerScope);
  if (scope.sql) {
    where.push(scope.sql);
    args.push(...scope.args);
  }
  const limit = Math.min(Math.max(f.limit ?? 200, 1), 500);
  const rows = (await db
    .prepare(
      `${ACTIVITY_SELECT}
       WHERE ${where.join(' AND ')}
       ORDER BY a.pinned DESC, COALESCE(a.due_at, a.created_at) DESC, a.created_at DESC
       LIMIT ?`,
    )
    .all(...args, limit)) as ActivityListRow[];
  return forReader(userId, rows, f.chatReader);
}

/** Próxima tarea abierta de un registro (la de vencimiento más cercano; sin fecha al final). */
export async function nextTaskFor(
  userId: string,
  f: { contactId?: string; companyId?: string; dealId?: string; chatReader?: ChatReader | null },
): Promise<ActivityListRow | null> {
  const where: string[] = ["a.user_id = ?", "a.type = 'task'", 'a.done = 0'];
  const args: Array<string | number> = [userId];
  if (f.contactId) {
    where.push('a.contact_id = ?');
    args.push(f.contactId);
  }
  if (f.companyId) {
    where.push('a.company_id = ?');
    args.push(f.companyId);
  }
  if (f.dealId) {
    where.push('a.deal_id = ?');
    args.push(f.dealId);
  }
  const row = (await getDb()
    .prepare(
      `${ACTIVITY_SELECT}
       WHERE ${where.join(' AND ')}
       ORDER BY a.due_at IS NULL, a.due_at ASC, a.created_at ASC
       LIMIT 1`,
    )
    .get(...args)) as ActivityListRow | undefined;
  return row ? (await forReader(userId, [row], f.chatReader))[0] : null;
}

export type TaskBucket = 'overdue' | 'today' | 'upcoming' | 'done';

export interface ListTasksFilter {
  bucket: TaskBucket;
  projectId?: string;
  ownerId?: string;
  ownerScope?: OwnerScope;
  /** Quien lee: las tareas de chats de Lines que no ve, sin su texto. */
  chatReader?: ChatReader | null;
}

export async function listTasks(userId: string, filter: TaskBucket | ListTasksFilter): Promise<ActivityListRow[]> {
  const db = getDb();
  const { start, end } = await todayRange();
  const f: ListTasksFilter = typeof filter === 'string' ? { bucket: filter } : filter;
  let cond: string;
  const args: Array<string | number> = [userId];
  switch (f.bucket) {
    case 'overdue':
      cond = 'a.done = 0 AND a.due_at IS NOT NULL AND a.due_at < ?';
      args.push(start);
      break;
    case 'today':
      cond = 'a.done = 0 AND a.due_at >= ? AND a.due_at <= ?';
      args.push(start, end);
      break;
    case 'upcoming':
      cond = 'a.done = 0 AND (a.due_at IS NULL OR a.due_at > ?)';
      args.push(end);
      break;
    case 'done':
      cond = 'a.done = 1';
      break;
  }
  if (f.projectId) {
    cond += ' AND a.project_id = ?';
    args.push(f.projectId);
  }
  if (f.ownerId) {
    cond += ' AND a.owner_id = ?';
    args.push(f.ownerId);
  }
  const scope = activityScopeSql('a', f.ownerScope);
  if (scope.sql) {
    cond += ` AND ${scope.sql}`;
    args.push(...scope.args);
  }
  const order =
    f.bucket === 'done'
      ? 'a.done_at DESC, a.updated_at DESC'
      : 'a.due_at IS NULL, a.due_at ASC, a.created_at DESC';
  const rows = (await db
    .prepare(
      `${ACTIVITY_SELECT}
       WHERE a.user_id = ? AND a.type = 'task' AND ${cond}
       ORDER BY ${order}`,
    )
    .all(...args)) as ActivityListRow[];
  return forReader(userId, rows, f.chatReader);
}

/**
 * Busca tareas por subject, body o entidad asociada. Con `reader`, el texto de una tarea de un chat de
 * Lines que no ve no cuenta para la búsqueda (sí el contacto, la empresa o el deal) y sale sin él.
 */
export async function searchTasks(userId: string, q: string, ownerScope?: OwnerScope, reader?: ChatReader | null): Promise<ActivityListRow[]> {
  const db = getDb();
  const like = `%${escapeLike(q)}%`;
  const scope = activityScopeSql('a', ownerScope);
  const hidden = reader ? (await import('./crm-chat-privacy')).chatHiddenSql('a', reader) : null;
  const rows = (await db
    .prepare(
      `${ACTIVITY_SELECT}
       WHERE a.user_id = ? AND a.type = 'task'
         AND (((a.subject LIKE ? ESCAPE '\\' OR a.body LIKE ? ESCAPE '\\')${hidden ? ` AND NOT ${hidden.sql}` : ''})
              OR c.first_name LIKE ? ESCAPE '\\' OR c.last_name LIKE ? ESCAPE '\\'
              OR co.name LIKE ? ESCAPE '\\' OR d.name LIKE ? ESCAPE '\\')${scope.sql ? ` AND ${scope.sql}` : ''}
       ORDER BY a.updated_at DESC
       LIMIT 10`,
    )
    .all(userId, like, like, ...(hidden?.args ?? []), like, like, like, like, ...scope.args)) as ActivityListRow[];
  return forReader(userId, rows, reader);
}

/**
 * Tareas abiertas vencidas o que vencen hoy (badge de la sidebar), con el
 * mismo alcance que el índice de Tareas: solo las que la persona puede abrir.
 */
export async function countDueTasks(userId: string, ownerScope: OwnerScope | undefined): Promise<number> {
  const { end } = await todayRange();
  const scope = activityScopeSql('a', ownerScope);
  const row = (await getDb()
    .prepare(
      `SELECT COUNT(*) AS c FROM crm_activities a
       WHERE a.user_id = ? AND a.type = 'task' AND a.done = 0 AND a.due_at IS NOT NULL AND a.due_at <= ?${scope.sql ? ` AND ${scope.sql}` : ''}`,
    )
    .get(userId, end, ...scope.args)) as { c: number };
  return row.c;
}

// ============================================================
// LISTS
// ============================================================

// El objeto de una lista (contactos, empresas o deals): lib/crm-list-shared.ts.
export {
  LIST_ENTITIES,
  isCoreListEntity,
  isObjectListKey,
  listEntityOf,
  listKeyOf,
  listObjectIdOf,
  type CoreListEntity,
  type ListEntity,
  type ListKey,
} from './crm-list-shared';

/** Tabla y alias SQL de los registros de cada objeto de lista. */
const LIST_RECORD_TABLE = {
  contacts: { table: 'crm_contacts', alias: 'c' },
  companies: { table: 'crm_companies', alias: 'co' },
  deals: { table: 'crm_deals', alias: 'd' },
  tickets: { table: 'crm_tickets', alias: 't' },
  leads: { table: 'crm_leads', alias: 'l' },
  records: { table: 'crm_object_records', alias: 'r' },
} as const satisfies Record<ListEntity, { table: string; alias: string }>;

/** Tabla de los registros de cada objeto de lista (para chequear visibilidad en las rutas). */
export const LIST_ENTITY_TABLE = {
  contacts: 'crm_contacts',
  companies: 'crm_companies',
  deals: 'crm_deals',
  tickets: 'crm_tickets',
  leads: 'crm_leads',
  records: 'crm_object_records',
} as const satisfies Record<ListEntity, string>;

/**
 * Propiedades que admite el filtro de una lista dinámica de tickets (alias t).
 * Las claves son las de ticketRuleFields (components/crm/listRuleFields.ts);
 * las propias van como `custom:<name>` y "Miembro de la lista" como `list`.
 */
export const TICKET_LIST_FIELDS: Record<string, AdvancedFieldDef> = {
  name: { expr: 't.name', type: 'text' },
  description: { expr: 't.description', type: 'text' },
  pipeline: { expr: '(SELECT xts.pipeline_id FROM crm_ticket_stages xts WHERE xts.id = t.stage_id)', type: 'select' },
  stage: { expr: 't.stage_id', type: 'select' },
  // Abierto o cerrado según la etapa (como el filtro de estado del índice de tickets).
  status: { expr: '(SELECT xts.kind FROM crm_ticket_stages xts WHERE xts.id = t.stage_id)', type: 'select' },
  priority: { expr: 't.priority', type: 'select' },
  source: { expr: 't.source', type: 'select' },
  owner: { expr: 't.owner_id', type: 'select', owner: true },
  created: { expr: 't.created_at', type: 'date', date: 'utc' },
  closedAt: { expr: 't.closed_at', type: 'date' },
};

/** Propiedades que admite el filtro de una lista dinámica de leads (alias l); ver leadRuleFields. */
export const LEAD_LIST_FIELDS: Record<string, AdvancedFieldDef> = {
  name: { expr: 'l.name', type: 'text' },
  stage: { expr: 'l.stage_id', type: 'select' },
  // Abierto, calificado o descalificado según la etapa (como el filtro de estado del índice de leads).
  status: { expr: '(SELECT xls.kind FROM crm_lead_stages xls WHERE xls.id = l.stage_id)', type: 'select' },
  source: { expr: 'l.source', type: 'select' },
  owner: { expr: 'l.owner_id', type: 'select', owner: true },
  created: { expr: 'l.created_at', type: 'date', date: 'utc' },
  convertedAt: { expr: 'l.converted_at', type: 'date' },
};

/** Propiedades que admite el filtro de una lista dinámica de un objeto propio (alias r); ver recordRuleFields. */
export const OBJECT_RECORD_LIST_FIELDS: Record<string, AdvancedFieldDef> = {
  name: { expr: 'r.name', type: 'text' },
  owner: { expr: 'r.owner_id', type: 'select', owner: true },
  created: { expr: 'r.created_at', type: 'date', date: 'utc' },
  updated: { expr: 'r.updated_at', type: 'date', date: 'utc' },
};

/**
 * Filtro JSON de una lista dinámica: los filtros rápidos de antes (q,
 * lifecycle, leadStatus, source, solo contactos) más reglas del filtro
 * avanzado (campos propios, actividad, tags, listas) combinadas con AND
 * (`match: 'all'`) u OR.
 */
export interface ListFilterJson {
  q?: string;
  lifecycle?: string;
  leadStatus?: string;
  source?: string;
  filters?: FilterRule[];
  match?: 'all' | 'any';
  /** Grupos anidados (lib/crm-filter-model.ts NestedFilter): cada uno un ítem más, con su Y u O. */
  groups?: Array<{ filters: FilterRule[]; match?: 'all' | 'any' }>;
}

/** Todas las reglas de una lista dinámica: las sueltas y las de sus grupos. Puro. */
export function listFilterRules(filter: ListFilterJson | undefined): FilterRule[] {
  return [...(filter?.filters ?? []), ...(filter?.groups ?? []).flatMap((g) => g.filters)];
}

/**
 * Lo que la lista le pasa al compilador de filtros: la lista plana de siempre
 * o, con grupos, el filtro anidado (lib/crm-filters.ts). Puro.
 */
export function listFilterInput(filter: ListFilterJson): FilterRule[] | NestedFilter | undefined {
  if (!filter.groups?.length) return filter.filters;
  return {
    nested: true,
    rules: filter.filters ?? [],
    match: filter.match ?? 'all',
    groups: filter.groups.map((g) => ({ rules: g.filters, match: g.match ?? 'all' })),
  };
}

export function parseListFilter(json: string): ListFilterJson {
  const raw = parseJsonObject(json);
  const out: ListFilterJson = {};
  if (typeof raw.q === 'string') out.q = raw.q;
  if (typeof raw.lifecycle === 'string') out.lifecycle = raw.lifecycle;
  if (typeof raw.leadStatus === 'string') out.leadStatus = raw.leadStatus;
  if (typeof raw.source === 'string') out.source = raw.source;
  if (Array.isArray(raw.filters)) {
    const rules = parseFilterRules(JSON.stringify(raw.filters));
    if (rules.length) out.filters = rules;
  }
  if (raw.match === 'any') out.match = 'any';
  if (Array.isArray(raw.groups)) {
    const groups: NonNullable<ListFilterJson['groups']> = [];
    for (const g of raw.groups.slice(0, MAX_LIST_GROUPS)) {
      if (!g || typeof g !== 'object' || !Array.isArray((g as { filters?: unknown }).filters)) continue;
      const rules = parseFilterRules(JSON.stringify((g as { filters: unknown[] }).filters));
      if (!rules.length) continue;
      groups.push((g as { match?: unknown }).match === 'any' ? { filters: rules, match: 'any' } : { filters: rules });
    }
    if (groups.length) out.groups = groups;
  }
  return out;
}

/**
 * WHERE de una lista dinámica sobre el alias de su objeto (c, co, d, t, l o
 * r), con los tipos de los campos propios de ese objeto y el alcance de quien
 * mira. `key` es crm_lists.entity: el objeto de fábrica o `obj:<id>`.
 * Con `scoreRules` (quien mira tiene campos ocultos), las reglas por score
 * comparan el total que esa persona ve.
 */
async function dynamicListWhere(
  userId: string,
  key: ListKey,
  filter: ListFilterJson,
  ownerScope?: OwnerScope,
  scoreRules?: VisibleScoreRules,
): Promise<{ where: string; args: Array<string | number> }> {
  const entity = listEntityOf({ entity: key });
  const customTypes = listFilterRules(filter).some((r) => r.f.startsWith('custom:'))
    ? Object.fromEntries((await listCustomFields(userId, key)).map((d) => [d.name, filterTypeFor(d.type)]))
    : undefined;
  if (entity === 'records') {
    // Registros de un objeto propio: los de ese objeto, búsqueda por nombre, sus propiedades y el alcance por owner.
    const where: string[] = ['r.user_id = ?', 'r.object_id = ?'];
    const args: Array<string | number> = [userId, listObjectIdOf({ entity: key }) ?? ''];
    if (filter.q) {
      where.push(`r.name LIKE ? ESCAPE '\\'`);
      args.push(`%${escapeLike(filter.q)}%`);
    }
    appendAdvancedFilters(where, args, 'r', OBJECT_RECORD_LIST_FIELDS, listFilterInput(filter), customTypes, filter.match ?? 'all');
    appendOwnerScope(where, args, 'r', ownerScope);
    return { where: where.join(' AND '), args };
  }
  if (entity === 'companies') {
    return buildCompanyWhere(userId, { q: filter.q, filters: listFilterInput(filter), filtersMatch: filter.match, customTypes, ownerScope });
  }
  if (entity === 'deals') {
    const where: string[] = ['d.user_id = ?'];
    const args: Array<string | number> = [userId];
    appendDealFilters(where, args, { q: filter.q, filters: listFilterInput(filter), filtersMatch: filter.match, customTypes, ownerScope });
    return { where: where.join(' AND '), args };
  }
  if (entity === 'tickets' || entity === 'leads') {
    // Tickets y leads: búsqueda por nombre, el filtro avanzado sobre sus propiedades y el alcance por owner.
    const alias = entity === 'tickets' ? 't' : 'l';
    const where: string[] = [`${alias}.user_id = ?`];
    const args: Array<string | number> = [userId];
    if (filter.q) {
      where.push(`${alias}.name LIKE ? ESCAPE '\\'`);
      args.push(`%${escapeLike(filter.q)}%`);
    }
    const fields = entity === 'tickets' ? TICKET_LIST_FIELDS : LEAD_LIST_FIELDS;
    appendAdvancedFilters(where, args, alias, fields, listFilterInput(filter), customTypes, filter.match ?? 'all');
    appendOwnerScope(where, args, alias, ownerScope);
    return { where: where.join(' AND '), args };
  }
  return buildContactWhere(userId, {
    q: filter.q,
    lifecycle: filter.lifecycle,
    leadStatus: filter.leadStatus,
    source: filter.source,
    filters: listFilterInput(filter),
    filtersMatch: filter.match,
    customTypes,
    ownerScope,
    scoreRules,
  });
}

async function countDynamicList(
  userId: string,
  key: ListKey,
  filter: ListFilterJson,
  ownerScope?: OwnerScope,
  scoreRules?: VisibleScoreRules,
): Promise<number> {
  const { where, args } = await dynamicListWhere(userId, key, filter, ownerScope, scoreRules);
  const { table, alias } = LIST_RECORD_TABLE[listEntityOf({ entity: key })];
  return ((await getDb().prepare(`SELECT COUNT(*) AS c FROM ${table} ${alias} WHERE ${where}`).get(...args)) as { c: number }).c;
}

/** Miembros de una lista estática: contactos en crm_list_members, los demás objetos (también los propios) en crm_list_records. */
function staticMembersFrom(entity: ListEntity): string {
  const { table, alias } = LIST_RECORD_TABLE[entity];
  return entity === 'contacts'
    ? `crm_list_members m JOIN ${table} ${alias} ON ${alias}.id = m.contact_id`
    : `crm_list_records m JOIN ${table} ${alias} ON ${alias}.id = m.record_id`;
}

export interface ListWithCount extends CrmListRow {
  memberCount: number;
}

/** Listas del workspace con lo que la persona ve de cada una; con `entity`, solo las de ese objeto. */
export async function listLists(
  userId: string,
  ownerScope?: OwnerScope,
  scoreRules?: VisibleScoreRules,
  entity?: ListEntity,
): Promise<ListWithCount[]> {
  const db = getDb();
  const lists = (
    (await db.prepare('SELECT * FROM crm_lists WHERE user_id = ? ORDER BY created_at ASC').all(userId)) as CrmListRow[]
  ).filter((l) => !entity || listEntityOf(l) === entity);
  return Promise.all(
    lists.map(async (list) => {
      const ent = listEntityOf(list);
      if (list.kind === 'dynamic') {
        // Las reglas por score solo existen en contactos.
        const rules = ent === 'contacts' ? scoreRules : undefined;
        return { ...list, memberCount: await countDynamicList(userId, listKeyOf(list), parseListFilter(list.filter), ownerScope, rules) };
      }
      // Estáticas: cuenta solo los registros que la persona ve (como la lista misma).
      const { alias } = LIST_RECORD_TABLE[ent];
      const sc = scopeAnd(alias, ownerScope);
      const row = (await db
        .prepare(`SELECT COUNT(*) AS c FROM ${staticMembersFrom(ent)} WHERE m.list_id = ? AND ${alias}.user_id = ?${sc.sql}`)
        .get(list.id, userId, ...sc.args)) as { c: number };
      return { ...list, memberCount: row.c };
    }),
  );
}

/** Deal de una lista: la fila del índice de deals, con su pipeline por nombre. */
export type ListDealRow = DealListRow & { pipeline_name: string | null };

export interface ListDetail {
  list: CrmListRow;
  /** Contactos (vacío en listas de empresas o deals). */
  members: ContactListRow[];
  /** Empresas de una lista de empresas (vacío en las demás). */
  companies: CompanyListRow[];
  /** Deals de una lista de deals (vacío en las demás). */
  deals: ListDealRow[];
  /** Tickets de una lista de tickets (vacío en las demás). */
  tickets: ListTicketRow[];
  /** Leads de una lista de leads (vacío en las demás). */
  leads: ListLeadRow[];
  /** Registros de una lista de un objeto propio (vacío en las demás). */
  records: ListObjectRecordRow[];
  memberCount: number;
}

/** Registro de un objeto propio en una lista: la fila con su owner por nombre. */
export type ListObjectRecordRow = CrmObjectRecordRow & { owner_name: string | null };

/**
 * Ticket o lead de una lista: la fila con su etapa (y el pipeline del ticket)
 * y su owner por nombre. El contacto, la empresa y el deal que la persona no
 * ve quedan en null con su marca, como en sus índices.
 */
export type ListTicketRow = CrmTicketRow & { stage_name: string | null; stage_kind: string | null; pipeline_name: string | null; owner_name: string | null } & PrivateRefFlags;
export type ListLeadRow = CrmLeadRow & { stage_name: string | null; stage_kind: string | null; owner_name: string | null } & PrivateRefFlags;

/** Asociados de un ticket o un lead de una lista: solo sus ids (la tabla no los muestra). */
const LIST_OWNED_REFS = [PRIVATE_REFS.contact([]), PRIVATE_REFS.company([]), PRIVATE_REFS.deal([])] as const;

/** Hasta cuántos miembros trae el detalle de una lista (el conteo es el real). */
const LIST_DETAIL_CAP = 500;

export async function getList(userId: string, id: string, ownerScope?: OwnerScope, scoreRules?: VisibleScoreRules): Promise<ListDetail | null> {
  const db = getDb();
  const list = (await db
    .prepare('SELECT * FROM crm_lists WHERE id = ? AND user_id = ?')
    .get(id, userId)) as CrmListRow | undefined;
  if (!list) return null;
  const entity = listEntityOf(list);
  const { table, alias } = LIST_RECORD_TABLE[entity];
  // Dinámica: evalúa el filtro con el mismo WHERE builder del índice del objeto.
  // Estática: los miembros que la persona ve.
  let from: string;
  let where: string;
  let args: Array<string | number>;
  if (list.kind === 'dynamic') {
    const rules = entity === 'contacts' ? scoreRules : undefined;
    const w = await dynamicListWhere(userId, listKeyOf(list), parseListFilter(list.filter), ownerScope, rules);
    from = `${table} ${alias}`;
    where = w.where;
    args = w.args;
  } else {
    const sc = scopeAnd(alias, ownerScope);
    from = staticMembersFrom(entity);
    where = `m.list_id = ? AND ${alias}.user_id = ?${sc.sql}`;
    args = [id, userId, ...sc.args];
  }
  const memberCount = ((await db.prepare(`SELECT COUNT(*) AS n FROM ${from} WHERE ${where}`).get(...args)) as { n: number }).n;
  const empty: ListDetail = { list, members: [], companies: [], deals: [], tickets: [], leads: [], records: [], memberCount };
  if (entity === 'records') {
    const rows = (await db
      .prepare(
        `SELECT r.*, u.name AS owner_name
         FROM ${from}
         LEFT JOIN users u ON u.id = r.owner_id
         WHERE ${where}
         ORDER BY r.created_at DESC, r.rowid DESC
         LIMIT ${LIST_DETAIL_CAP}`,
      )
      .all(...args)) as ListObjectRecordRow[];
    return { ...empty, records: rows };
  }
  if (entity === 'tickets') {
    const rows = (await db
      .prepare(
        `SELECT t.*, s.name AS stage_name, s.kind AS stage_kind, p.name AS pipeline_name, u.name AS owner_name
         FROM ${from}
         LEFT JOIN crm_ticket_stages s ON s.id = t.stage_id
         LEFT JOIN crm_ticket_pipelines p ON p.id = s.pipeline_id
         LEFT JOIN users u ON u.id = t.owner_id
         WHERE ${where}
         ORDER BY t.created_at DESC, t.rowid DESC
         LIMIT ${LIST_DETAIL_CAP}`,
      )
      .all(...args)) as ListTicketRow[];
    return { ...empty, tickets: await maskPrivateRefs(userId, rows, LIST_OWNED_REFS, ownerScope, db) };
  }
  if (entity === 'leads') {
    const rows = (await db
      .prepare(
        `SELECT l.*, s.name AS stage_name, s.kind AS stage_kind, u.name AS owner_name
         FROM ${from}
         LEFT JOIN crm_lead_stages s ON s.id = l.stage_id
         LEFT JOIN users u ON u.id = l.owner_id
         WHERE ${where}
         ORDER BY l.created_at DESC, l.rowid DESC
         LIMIT ${LIST_DETAIL_CAP}`,
      )
      .all(...args)) as ListLeadRow[];
    return { ...empty, leads: await maskPrivateRefs(userId, rows, LIST_OWNED_REFS, ownerScope, db) };
  }
  if (entity === 'companies') {
    // La cantidad de contactos cuenta solo los que la persona ve.
    const countScope = scopeAnd('xc', ownerScope);
    const rows = (await db
      .prepare(
        `SELECT co.*,
           (SELECT COUNT(*) FROM crm_contact_companies ct JOIN crm_contacts xc ON xc.id = ct.contact_id
            WHERE ct.company_id = co.id${countScope.sql}) AS contact_count
         FROM ${from}
         WHERE ${where}
         ORDER BY co.created_at DESC, co.rowid DESC
         LIMIT ${LIST_DETAIL_CAP}`,
      )
      .all(...countScope.args, ...args)) as CompanyListRow[];
    return { ...empty, companies: await maskPrivateRefs(userId, rows, [PRIVATE_REFS.parent()], ownerScope, db) };
  }
  if (entity === 'deals') {
    const rows = (await db
      .prepare(
        `SELECT d.*, s.name AS stage_name, p.name AS pipeline_name,
           (SELECT xco.name FROM crm_deal_companies pdc JOIN crm_companies xco ON xco.id = pdc.company_id
            WHERE pdc.deal_id = d.id AND pdc.is_primary = 1) AS company_name,
           (SELECT pdc.company_id FROM crm_deal_companies pdc WHERE pdc.deal_id = d.id AND pdc.is_primary = 1) AS company_id
         FROM ${from}
         LEFT JOIN crm_stages s ON s.id = d.stage_id
         LEFT JOIN crm_pipelines p ON p.id = d.pipeline_id
         WHERE ${where}
         ORDER BY d.created_at DESC, d.rowid DESC
         LIMIT ${LIST_DETAIL_CAP}`,
      )
      .all(...args)) as ListDealRow[];
    // La empresa primaria que la persona no ve sale como "Registro privado".
    return { ...empty, deals: await maskPrivateRefs(userId, rows, [PRIVATE_REFS.company(['company_name'])], ownerScope, db) };
  }
  const rows = (await db
    .prepare(
      `SELECT c.*, co.name AS company_name
       FROM ${from}
       LEFT JOIN crm_companies co ON co.id = c.company_id
       WHERE ${where}
       ORDER BY ${list.kind === 'dynamic' ? CONTACT_ORDER.newest : 'c.created_at DESC, c.rowid DESC'}
       LIMIT ${LIST_DETAIL_CAP}`,
    )
    .all(...args)) as ContactListRow[];
  return { ...empty, members: await maskPrivateRefs(userId, rows, CONTACT_LIST_REFS, ownerScope, db) };
}

export interface ListInput {
  name?: string;
  /** El objeto de fábrica o `obj:<id>` (un objeto propio del workspace, ya validado). */
  entity?: ListKey;
  kind?: 'static' | 'dynamic';
  filter?: ListFilterJson;
  /** Carpeta (ya validada contra el workspace); null = sin carpeta. */
  folderId?: string | null;
}

export async function createList(userId: string, data: ListInput): Promise<CrmListRow> {
  const db = getDb();
  const id = crypto.randomUUID();
  await db
    .prepare('INSERT INTO crm_lists (id, user_id, name, entity, kind, filter, folder_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(
      id,
      userId,
      data.name ?? '',
      data.entity ?? 'contacts',
      data.kind ?? 'static',
      JSON.stringify(data.filter ?? {}),
      data.folderId ?? null,
    );
  return (await db.prepare('SELECT * FROM crm_lists WHERE id = ?').get(id)) as CrmListRow;
}

/** Renombra, mueve o cambia el filtro de una lista. El objeto y el tipo no cambian después de crearla. */
export async function updateList(
  userId: string,
  id: string,
  data: Omit<ListInput, 'entity' | 'kind'>,
): Promise<CrmListRow | null> {
  const db = getDb();
  const existing = await db
    .prepare('SELECT id FROM crm_lists WHERE id = ? AND user_id = ?')
    .get(id, userId);
  if (!existing) return null;
  const sets: Array<[string, string | null]> = [];
  if (data.name !== undefined) sets.push(['name', data.name]);
  if (data.filter !== undefined) sets.push(['filter', JSON.stringify(data.filter)]);
  if (data.folderId !== undefined) sets.push(['folder_id', data.folderId]);
  if (sets.length) {
    await db
      .prepare(`UPDATE crm_lists SET ${sets.map(([c]) => `${c} = ?`).join(', ')} WHERE id = ?`)
      .run(...sets.map(([, v]) => v), id);
  }
  return (await db.prepare('SELECT * FROM crm_lists WHERE id = ?').get(id)) as CrmListRow;
}

export async function deleteList(userId: string, id: string): Promise<boolean> {
  return (
    (await getDb().prepare('DELETE FROM crm_lists WHERE id = ? AND user_id = ?').run(id, userId))
      .changes > 0
  );
}

/** Objeto de una lista estática del workspace (null si no existe o es dinámica). */
export async function staticListEntity(userId: string, listId: string, db: Db = getDb()): Promise<ListEntity | null> {
  const key = await staticListKey(userId, listId, db);
  return key ? listEntityOf({ entity: key }) : null;
}

/** Clave del objeto de una lista estática del workspace (`obj:<id>` en un objeto propio); null si no existe o es dinámica. */
async function staticListKey(userId: string, listId: string, db: Db): Promise<ListKey | null> {
  const row = (await db
    .prepare("SELECT entity FROM crm_lists WHERE id = ? AND user_id = ? AND kind = 'static'")
    .get(listId, userId)) as { entity: string } | undefined;
  return row ? listKeyOf(row) : null;
}

/** De estos ids, los registros del workspace del objeto de la lista (descarta el resto; en un objeto propio, los de otro objeto también). */
async function ownedRecordIds(userId: string, key: ListKey, ids: string[], db: Db): Promise<string[]> {
  const entity = listEntityOf({ entity: key });
  if (entity === 'contacts') return ownedContactIds(userId, ids, db);
  const unique = [...new Set(ids)];
  if (!unique.length) return [];
  const { table } = LIST_RECORD_TABLE[entity];
  const objectId = listObjectIdOf({ entity: key });
  const rows = (await db
    .prepare(`SELECT id FROM ${table} WHERE user_id = ?${objectId ? ' AND object_id = ?' : ''} AND id IN (${unique.map(() => '?').join(',')})`)
    .all(userId, ...(objectId ? [objectId] : []), ...unique)) as Array<{ id: string }>;
  const ok = new Set(rows.map((r) => r.id));
  return unique.filter((x) => ok.has(x));
}

/**
 * Agrega registros a una lista estática del workspace: contactos a una lista
 * de contactos, empresas a una de empresas, deals a una de deals. Ignora ids
 * ajenos o de otro objeto. Devuelve cuántos entraron (los que ya estaban no cuentan).
 */
export async function addListMembers(
  userId: string,
  listId: string,
  recordIds: string[],
): Promise<number> {
  const db = getDb();
  const key = await staticListKey(userId, listId, db);
  if (!key) return 0;
  const entity = listEntityOf({ entity: key });
  recordIds = await ownedRecordIds(userId, key, recordIds, db);
  if (!recordIds.length) return 0;
  await ensureMigrated();
  const tx = await getClient().transaction();
  const tdb = txDb(tx);
  const added: string[] = [];
  try {
    const insert = tdb.prepare(
      entity === 'contacts'
        ? 'INSERT OR IGNORE INTO crm_list_members (list_id, contact_id) VALUES (?, ?)'
        : 'INSERT OR IGNORE INTO crm_list_records (list_id, record_id) VALUES (?, ?)',
    );
    for (const recordId of recordIds) if ((await insert.run(listId, recordId)).changes > 0) added.push(recordId);
    await tx.commit();
  } catch (e) {
    await tx.rollback();
    throw e;
  }
  await fireListMembershipChanged(userId, listId, entity, added, true);
  return added.length;
}

/** Saca un registro de una lista estática del workspace (de cualquier objeto). */
export async function removeListMember(
  userId: string,
  listId: string,
  recordId: string,
): Promise<boolean> {
  const db = getDb();
  const entity = await staticListEntity(userId, listId, db);
  if (!entity) return false;
  const removed =
    (await db
      .prepare(
        entity === 'contacts'
          ? 'DELETE FROM crm_list_members WHERE list_id = ? AND contact_id = ?'
          : 'DELETE FROM crm_list_records WHERE list_id = ? AND record_id = ?',
      )
      .run(listId, recordId)).changes > 0;
  if (removed) await fireListMembershipChanged(userId, listId, entity, [recordId], false);
  return removed;
}

/**
 * ¿El registro está en la lista? Para los workflows (condición "es miembro
 * de la lista"): mira todo el workspace, sin el alcance de una persona. Una
 * lista ajena o de otro objeto da false. Las dinámicas se evalúan con el
 * mismo filtro que su tabla.
 */
export async function recordInList(userId: string, listId: string, entity: ListEntity, recordId: string): Promise<boolean> {
  if (!listId || !recordId) return false;
  const db = getDb();
  const list = (await db.prepare('SELECT kind, filter, entity FROM crm_lists WHERE id = ? AND user_id = ?').get(listId, userId)) as
    | { kind: string; filter: string; entity: string }
    | undefined;
  if (!list || listEntityOf(list) !== entity) return false;
  const { table, alias } = LIST_RECORD_TABLE[entity];
  if (list.kind === 'dynamic') {
    const w = await dynamicListWhere(userId, listKeyOf(list), parseListFilter(list.filter));
    return !!(await db.prepare(`SELECT 1 FROM ${table} ${alias} WHERE ${w.where} AND ${alias}.id = ? LIMIT 1`).get(...w.args, recordId));
  }
  return !!(await db.prepare(`SELECT 1 FROM ${staticMembersFrom(entity)} WHERE m.list_id = ? AND ${alias}.user_id = ? AND ${alias}.id = ? LIMIT 1`).get(listId, userId, recordId));
}

/**
 * Un registro entró o salió de una lista estática: los workflows por
 * criterios que miran esa lista lo revisan (como HubSpot cuando cambia la
 * pertenencia a una lista). Solo dispara si alguno la mira, así agregar mil
 * contactos a una lista que ningún workflow usa no cuesta nada. Al entrar,
 * despierta además las esperas "hasta que entre en una lista". Nunca tira.
 */
async function fireListMembershipChanged(userId: string, listId: string, entity: ListEntity, recordIds: string[], joined: boolean): Promise<void> {
  // Las listas de tickets y leads todavía no las mira ningún workflow.
  if (!recordIds.length || !isCoreListEntity(entity)) return;
  const ent = entity === 'companies' ? 'company' : entity === 'deals' ? 'deal' : 'contact';
  if (joined) {
    // Las inscripciones que esperan que el registro entre en una lista (la espera mira cuál).
    try {
      const { wakeListWaits } = await import('./crm-workflows');
      await wakeListWaits(userId, ent, recordIds);
    } catch {
      /* no debe bloquear la operación principal */
    }
  }
  try {
    const watched = await getDb()
      .prepare(
        `SELECT 1 FROM crm_workflows w JOIN crm_workflow_triggers t ON t.workflow_id = w.id
         WHERE w.user_id = ? AND w.enabled = 1 AND t.type = 'criteria_met' AND instr(w.settings, ?) > 0 LIMIT 1`,
      )
      .get(userId, listId);
    if (!watched) return;
    for (const id of recordIds) {
      await fireEvent(userId, { type: 'criteria_met', entity: ent, entityId: id, payload: { changed: ['@list'], listId } });
    }
  } catch {
    /* no debe bloquear la operación principal */
  }
}

// ============================================================
// SAVED VIEWS: lib/crm-views.ts (B2, con quién la ve y permisos)
// ============================================================

// ============================================================
// SAVED REPORTS
// ============================================================

export async function listSavedReports(userId: string): Promise<CrmSavedReportRow[]> {
  return (await getDb()
    .prepare(
      'SELECT * FROM crm_saved_reports WHERE user_id = ? ORDER BY created_at DESC',
    )
    .all(userId)) as CrmSavedReportRow[];
}

export async function createSavedReport(
  userId: string,
  data: { name: string; reportType: string; filters?: Record<string, unknown> },
): Promise<CrmSavedReportRow> {
  const db = getDb();
  const id = crypto.randomUUID();
  await db
    .prepare(
      'INSERT INTO crm_saved_reports (id, user_id, name, report_type, filters) VALUES (?, ?, ?, ?, ?)',
    )
    .run(id, userId, data.name, data.reportType, JSON.stringify(data.filters ?? {}));
  return (await db.prepare('SELECT * FROM crm_saved_reports WHERE id = ?').get(id)) as CrmSavedReportRow;
}

export async function deleteSavedReport(userId: string, id: string): Promise<boolean> {
  return (
    (await getDb()
      .prepare('DELETE FROM crm_saved_reports WHERE id = ? AND user_id = ?')
      .run(id, userId)).changes > 0
  );
}

// ============================================================
// CUSTOM FIELDS
// ============================================================

export async function listCustomFields(
  userId: string,
  entity?: string,
): Promise<CrmCustomFieldRow[]> {
  const db = getDb();
  if (entity) {
    return (await db
      .prepare(
        'SELECT * FROM crm_custom_fields WHERE user_id = ? AND entity = ? ORDER BY position ASC, label ASC',
      )
      .all(userId, entity)) as CrmCustomFieldRow[];
  }
  return (await db
    .prepare('SELECT * FROM crm_custom_fields WHERE user_id = ? ORDER BY entity ASC, position ASC')
    .all(userId)) as CrmCustomFieldRow[];
}

export interface CustomFieldInput {
  entity?: string;
  name?: string;
  label?: string;
  type?: CrmCustomFieldType;
  options?: string[];
  position?: number;
  /** Grupo de la propiedad ('' = sin grupo). */
  group?: string;
  /** Ayuda junto al campo. */
  description?: string;
  /** Valor único (lib/crm-unique.ts). La ruta exige admin. */
  isUnique?: boolean;
  /** Fórmula de cálculo o rollup ya validada (lib/crm-calc.ts prepareCalcField). '' = propiedad común. */
  calc?: string;
}

/**
 * Una propiedad calculada no comparte nombre con otra del objeto (las dos
 * leerían el mismo valor y el recálculo pisaría lo que se escribe a mano).
 */
async function assertCalcNameFree(userId: string, entity: string, name: string, calc: boolean, exceptId?: string): Promise<void> {
  const rows = (await getDb()
    .prepare('SELECT id, calc FROM crm_custom_fields WHERE user_id = ? AND entity = ? AND name = ?')
    .all(userId, entity, name)) as Array<{ id: string; calc: string | null }>;
  const others = rows.filter((r) => r.id !== exceptId);
  if (others.length && (calc || others.some((r) => !!r.calc))) throw new CrmRefError('name_taken');
}

/**
 * ¿Se puede pedir valor único para este campo? Solo contactos, empresas y
 * deals, y tipos que identifican (texto, número, url, teléfono).
 * Lanza CrmRefError('invalid_unique') si no; 'not_unique' si ya hay duplicados.
 */
async function assertCanBeUnique(
  userId: string,
  field: { entity: string; name: string; type: string },
  checkValues = true,
): Promise<void> {
  if (!isUniqueEntity(field.entity) || !UNIQUE_FIELD_TYPES.has(field.type)) throw new CrmRefError('invalid_unique');
  if (checkValues) {
    // Como HubSpot: hasta MAX_UNIQUE_PER_OBJECT propiedades de valor único por objeto (cada una es una búsqueda más en cada guardado).
    const count = ((await getDb()
      .prepare('SELECT COUNT(DISTINCT name) AS c FROM crm_custom_fields WHERE user_id = ? AND entity = ? AND is_unique = 1 AND name != ?')
      .get(userId, field.entity, field.name)) as { c: number }).c;
    if (count >= MAX_UNIQUE_PER_OBJECT) throw new CrmRefError('too_many_unique');
  }
  if (checkValues && (await hasDuplicateValues(userId, field.entity, field))) throw new CrmRefError('not_unique');
}

/** Propiedades de valor único por objeto (el mismo tope que HubSpot). */
export const MAX_UNIQUE_PER_OBJECT = 10;

export async function createCustomField(
  userId: string,
  data: CustomFieldInput,
): Promise<CrmCustomFieldRow> {
  const db = getDb();
  const id = crypto.randomUUID();
  const entity = data.entity ?? 'contacts';
  const type = data.type ?? 'text';
  const calc = data.calc ?? '';
  if (data.isUnique && calc) throw new CrmRefError('invalid_unique');
  if (data.isUnique) await assertCanBeUnique(userId, { entity, name: data.name ?? '', type });
  await assertCalcNameFree(userId, entity, data.name ?? '', !!calc);
  await db
    .prepare(
      `INSERT INTO crm_custom_fields (id, user_id, entity, name, label, type, options, position, group_name, description, is_unique, calc)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      userId,
      entity,
      data.name ?? '',
      data.label ?? '',
      type,
      JSON.stringify(data.options ?? []),
      data.position ?? 0,
      data.group ?? '',
      data.description ?? '',
      data.isUnique ? 1 : 0,
      calc,
    );
  // Propiedad calculada: el workspace queda marcado y la próxima lectura la llena.
  if (calc) await syncCalcState(userId, db);
  return (await db
    .prepare('SELECT * FROM crm_custom_fields WHERE id = ?')
    .get(id)) as CrmCustomFieldRow;
}

export async function updateCustomField(
  userId: string,
  id: string,
  data: CustomFieldInput,
): Promise<CrmCustomFieldRow | null> {
  const db = getDb();
  const existing = (await db
    .prepare('SELECT * FROM crm_custom_fields WHERE id = ? AND user_id = ?')
    .get(id, userId)) as CrmCustomFieldRow | undefined;
  if (!existing) return null;
  // Prender la regla valida el campo y que no haya duplicados (la ruta lo deja solo a admins).
  // Cambiar el tipo de un campo que ya la tiene solo valida el tipo.
  if (data.isUnique === true && (data.calc ?? existing.calc)) throw new CrmRefError('invalid_unique');
  if (data.calc !== undefined && data.calc !== '' && !existing.calc) await assertCalcNameFree(userId, existing.entity, existing.name, true, id);
  const turningOn = data.isUnique === true && !existing.is_unique;
  const typeChanges = data.type !== undefined && data.type !== existing.type;
  if (turningOn || (typeChanges && (data.isUnique ?? !!existing.is_unique))) {
    await assertCanBeUnique(userId, { entity: existing.entity, name: existing.name, type: data.type ?? existing.type }, turningOn);
  }
  const sets: Array<[string, string | number]> = [];
  if (data.entity !== undefined) sets.push(['entity', data.entity]);
  if (data.name !== undefined) sets.push(['name', data.name]);
  if (data.label !== undefined) sets.push(['label', data.label]);
  if (data.type !== undefined) sets.push(['type', data.type]);
  if (data.options !== undefined) sets.push(['options', JSON.stringify(data.options)]);
  if (data.position !== undefined) sets.push(['position', data.position]);
  if (data.group !== undefined) sets.push(['group_name', data.group]);
  if (data.description !== undefined) sets.push(['description', data.description]);
  if (data.isUnique !== undefined) sets.push(['is_unique', data.isUnique ? 1 : 0]);
  if (data.calc !== undefined) sets.push(['calc', data.calc]);
  if (sets.length) {
    await db
      .prepare(
        `UPDATE crm_custom_fields SET ${sets.map(([c]) => `${c} = ?`).join(', ')} WHERE id = ?`,
      )
      .run(...sets.map(([, v]) => v), id);
    // Cambiar una fórmula, o el tipo de algo que una fórmula lee: se recalcula.
    if (data.calc !== undefined || existing.calc || data.type !== undefined) await syncCalcState(userId, db);
  }
  return (await db
    .prepare('SELECT * FROM crm_custom_fields WHERE id = ?')
    .get(id)) as CrmCustomFieldRow;
}

export async function deleteCustomField(userId: string, id: string): Promise<boolean> {
  const db = getDb();
  const field = (await db.prepare('SELECT entity, name, calc FROM crm_custom_fields WHERE id = ? AND user_id = ?').get(id, userId)) as
    | { entity: string; name: string; calc: string | null }
    | undefined;
  const ok = (await db.prepare('DELETE FROM crm_custom_fields WHERE id = ? AND user_id = ?').run(id, userId)).changes > 0;
  if (!ok) return false;
  // Permisos por campo (lib/crm-field-perms.ts): se van con el campo, salvo que quede otra definición con
  // el mismo nombre (lee el mismo valor): pasan a esa, así borrar una no abre un campo oculto.
  const twin = field
    ? ((await db
        .prepare('SELECT id FROM crm_custom_fields WHERE user_id = ? AND entity = ? AND name = ? ORDER BY position ASC, rowid ASC LIMIT 1')
        .get(userId, field.entity, field.name)) as { id: string } | undefined)
    : undefined;
  if (twin) await db.prepare('UPDATE crm_field_permissions SET field_id = ? WHERE field_id = ? AND user_id = ?').run(twin.id, id, userId);
  else await db.prepare('DELETE FROM crm_field_permissions WHERE field_id = ? AND user_id = ?').run(id, userId);
  // Lógica condicional (lib/crm-property-conditions.ts): las reglas van por nombre; sin otra definición con ese nombre, se van.
  if (field && !twin) await deleteConditionsForField(userId, field.entity, field.name, db);
  // Una propiedad calculada se lleva sus valores (nadie los escribió a mano).
  const calcTables: Record<string, string> = { contacts: 'crm_contacts', companies: 'crm_companies', deals: 'crm_deals' };
  if (field?.calc && !twin && calcTables[field.entity] && /^[A-Za-z0-9_-]{1,100}$/.test(field.name)) {
    const path = `'$."${field.name}"'`;
    await db
      .prepare(`UPDATE ${calcTables[field.entity]} SET custom = json_remove(custom, ${path}) WHERE user_id = ? AND json_valid(custom) AND json_type(custom, ${path}) IS NOT NULL`)
      .run(userId);
  }
  // Propiedades calculadas: la que se borró, o una fórmula que la leía, se recalcula (o el workspace deja de tenerlas).
  await syncCalcState(userId, db);
  return ok;
}

// ============================================================
// IMPORT / EXPORT
// ============================================================

// La lógica de import vive en lib/crm-import.ts (owner por email, custom
// fields, asociaciones, deals, presets). Se re-exporta por compatibilidad.
export {
  importCompanies,
  importContacts,
  importDeals,
  type ImportMode,
  type ImportResult,
  type MappedCompanyRow,
  type MappedContactRow,
  type MappedDealRow,
} from './crm-import';

export type ExportEntity = 'contacts' | 'companies' | 'deals' | 'activities';

/** Filtro avanzado de un export: el mismo modelo que el listado (lib/crm-filters.ts). */
export interface ExportFilter {
  model: FilterModel;
  customTypes?: Record<string, FilterFieldType>;
  env?: FilterEnv & { strictCustom?: boolean };
}

/**
 * Las filas del workspace para export (sin auth extra: lo maneja la ruta). Con
 * `filter`, solo las que cumplen el filtro avanzado (contactos, empresas y
 * deals), siempre dentro de la visibilidad de quien exporta.
 */
export async function exportRows(
  userId: string,
  entity: ExportEntity,
  ownerScope?: OwnerScope,
  filter?: ExportFilter,
  /** Actividades: las tareas de chats de Lines que quien exporta no ve, sin su texto. */
  reader?: ChatReader | null,
  /** Solo estos registros (exportar la selección del listado). Ids de otro workspace no salen. */
  ids?: readonly string[],
): Promise<Array<CrmContactRow | CrmCompanyRow | CrmDealRow | CrmActivityRow>> {
  const db = getDb();
  if (entity !== 'activities') await ensureCalcFresh(userId, db);
  const table =
    entity === 'contacts'
      ? 'crm_contacts'
      : entity === 'companies'
        ? 'crm_companies'
        : entity === 'deals'
          ? 'crm_deals'
          : 'crm_activities';
  // El alias es el de los mapas de propiedades del objeto (c, co, d).
  const alias = entity === 'activities' ? 'x' : CRM_FILTER_FIELDS[entity].alias;
  const scope = entity === 'activities' ? activityScopeSql(alias, ownerScope) : ownerScopeSql(alias, ownerScope);
  const where: string[] = [`${alias}.user_id = ?`];
  const args: Array<string | number> = [userId];
  if (filter && entity !== 'activities') {
    const cond = compileFilterModel(
      // Con el alcance de quien exporta, como los listados (hoy el export es de owner y admins).
      { alias, fields: scopedFilterFields(CRM_FILTER_FIELDS[entity].fields, ownerScope), customTypes: filter.customTypes, ...filter.env },
      filter.model,
    );
    if (cond) {
      where.push(cond.sql);
      args.push(...cond.args);
    }
  }
  if (ids) {
    if (!ids.length) return [];
    where.push(`${alias}.id IN (${ids.map(() => '?').join(', ')})`);
    args.push(...ids);
  }
  if (scope.sql) {
    where.push(scope.sql);
    args.push(...scope.args);
  }
  const rows = (await db
    .prepare(
      `SELECT ${alias}.*, u.email AS owner_email FROM ${table} ${alias}
       LEFT JOIN users u ON u.id = ${alias}.owner_id
       WHERE ${where.join(' AND ')} ORDER BY ${alias}.created_at DESC`,
    )
    .all(...args)) as Array<CrmContactRow | CrmCompanyRow | CrmDealRow | CrmActivityRow>;
  return entity === 'activities' ? forReader(userId, rows as CrmActivityRow[], reader) : rows;
}

// ============================================================
// OVERVIEW / REPORTS
// ============================================================

export interface FunnelStage {
  id: string;
  name: string;
  probability: number;
  is_won: 0 | 1;
  is_lost: 0 | 1;
  count: number;
  amount: number;
}

export interface WonLostMonth {
  month: string; // 'YYYY-MM'
  won: number;
  lost: number;
}

export interface ClosingDealRow {
  id: string;
  name: string;
  amount: number;
  currency: string;
  close_date: string | null;
  stage_name: string | null;
}

export interface CrmOverview {
  totalContacts: number;
  openDealsCount: number;
  openDealsAmount: number;
  forecastWeighted: number;
  wonThisMonth: { count: number; amount: number };
  tasksDueToday: number;
  funnel: FunnelStage[];
  wonLostByMonth: WonLostMonth[];
  recentActivities: ActivityListRow[];
  upcomingTasks: ActivityListRow[];
  closingThisMonth: ClosingDealRow[];
}

/** Primer pipeline que quien mira ve (los limitados a otras personas no cuentan). */
async function defaultPipelineId(userId: string, scope?: OwnerScope): Promise<string | null> {
  const rows = (await getDb()
    .prepare('SELECT id FROM crm_pipelines WHERE user_id = ? ORDER BY position ASC')
    .all(userId)) as Array<{ id: string }>;
  return rows.find((r) => canSeePipeline(scope, r.id))?.id ?? null;
}

/** ' AND <cond>' de visibilidad por owner para el alias (o '' si no restringe). */
function scopeAnd(alias: string, scope: OwnerScope | undefined): { sql: string; args: string[] } {
  const c = ownerScopeSql(alias, scope);
  return c.sql ? { sql: ` AND ${c.sql}`, args: c.args } : { sql: '', args: [] };
}

function activityScopeAnd(alias: string, scope: OwnerScope | undefined): { sql: string; args: string[] } {
  const c = activityScopeSql(alias, scope);
  return c.sql ? { sql: ` AND ${c.sql}`, args: c.args } : { sql: '', args: [] };
}

async function funnelForPipeline(
  userId: string,
  pipelineId: string | null,
  ownerScope?: OwnerScope,
): Promise<FunnelStage[]> {
  if (!pipelineId) return [];
  const sc = scopeAnd('d', ownerScope);
  return (await getDb()
    .prepare(
      `SELECT s.id, s.name, s.probability, s.is_won, s.is_lost,
         COUNT(d.id) AS count, COALESCE(SUM(${baseAmountSql('d')}), 0) AS amount
       FROM crm_stages s
       LEFT JOIN crm_deals d ON d.stage_id = s.id AND d.user_id = ?${sc.sql}
       WHERE s.pipeline_id = ?
       GROUP BY s.id
       ORDER BY s.position ASC`,
    )
    .all(userId, ...sc.args, pipelineId)) as FunnelStage[];
}

/** Últimos 6 meses (incluido el actual) con conteo de deals won/lost por closed_at. */
export async function wonLostByMonth(userId: string, ownerScope?: OwnerScope): Promise<WonLostMonth[]> {
  const db = getDb();
  const months: string[] = [];
  const d = new Date();
  for (let i = 5; i >= 0; i--) {
    const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    months.push(
      `${m.getUTCFullYear()}-${String(m.getUTCMonth() + 1).padStart(2, '0')}`,
    );
  }
  const sc = scopeAnd('d', ownerScope);
  const rows = (await db
    .prepare(
      `SELECT substr(d.closed_at, 1, 7) AS month,
         SUM(CASE WHEN s.is_won = 1 THEN 1 ELSE 0 END) AS won,
         SUM(CASE WHEN s.is_lost = 1 THEN 1 ELSE 0 END) AS lost
       FROM crm_deals d
       JOIN crm_stages s ON s.id = d.stage_id
       WHERE d.user_id = ? AND d.closed_at IS NOT NULL AND substr(d.closed_at, 1, 7) >= ?${sc.sql}
       GROUP BY month`,
    )
    .all(userId, months[0], ...sc.args)) as Array<{ month: string; won: number; lost: number }>;
  const map = new Map(rows.map((r) => [r.month, r]));
  return months.map((month) => ({
    month,
    won: map.get(month)?.won ?? 0,
    lost: map.get(month)?.lost ?? 0,
  }));
}

export async function getCrmOverview(userId: string, ownerScope?: OwnerScope, reader?: ChatReader | null): Promise<CrmOverview> {
  const db = getDb();
  const { start, end } = await todayRange();
  const month = start.slice(0, 7);
  const cs = scopeAnd('c', ownerScope);
  const ds = scopeAnd('d', ownerScope);
  const as = activityScopeAnd('a', ownerScope);

  // Todas las lecturas son independientes: van juntas (en Turso cada query es una ida y vuelta).
  const totalContactsP = db.prepare(`SELECT COUNT(*) AS c FROM crm_contacts c WHERE c.user_id = ?${cs.sql}`).get(userId, ...cs.args) as Promise<{
    c: number;
  }>;

  const openP = db
    .prepare(
      `SELECT COUNT(*) AS c, COALESCE(SUM(${baseAmountSql('d')}), 0) AS a FROM crm_deals d WHERE d.user_id = ? AND d.closed_at IS NULL${ds.sql}`,
    )
    .get(userId, ...ds.args) as Promise<{ c: number; a: number }>;

  const forecastWeightedP = db
    .prepare(
      `SELECT COALESCE(SUM(${baseAmountSql('d')} * s.probability / 100.0), 0) AS f
       FROM crm_deals d
       JOIN crm_stages s ON s.id = d.stage_id
       WHERE d.user_id = ? AND d.closed_at IS NULL${ds.sql}`,
    )
    .get(userId, ...ds.args) as Promise<{ f: number }>;

  const wonThisMonthP = db
    .prepare(
      `SELECT COUNT(*) AS c, COALESCE(SUM(${baseAmountSql('d')}), 0) AS a
       FROM crm_deals d
       JOIN crm_stages s ON s.id = d.stage_id
       WHERE d.user_id = ? AND s.is_won = 1 AND substr(d.closed_at, 1, 7) = ?${ds.sql}`,
    )
    .get(userId, month, ...ds.args) as Promise<{ c: number; a: number }>;

  const tasksDueTodayP = db
    .prepare(
      `SELECT COUNT(*) AS c FROM crm_activities a
       WHERE a.user_id = ? AND a.type = 'task' AND a.done = 0 AND a.due_at >= ? AND a.due_at <= ?${as.sql}`,
    )
    .get(userId, start, end, ...as.args) as Promise<{ c: number }>;

  const recentActivitiesP = db
    .prepare(`${ACTIVITY_SELECT} WHERE a.user_id = ?${as.sql} ORDER BY a.created_at DESC LIMIT 8`)
    .all(userId, ...as.args) as Promise<ActivityListRow[]>;

  const upcomingTasksP = db
    .prepare(
      `${ACTIVITY_SELECT}
       WHERE a.user_id = ? AND a.type = 'task' AND a.done = 0 AND (a.due_at IS NULL OR a.due_at >= ?)${as.sql}
       ORDER BY a.due_at IS NULL, a.due_at ASC, a.created_at DESC
       LIMIT 6`,
    )
    .all(userId, start, ...as.args) as Promise<ActivityListRow[]>;

  const closingThisMonthP = db
    .prepare(
      `SELECT d.id, d.name, d.amount, d.currency, d.close_date, s.name AS stage_name
       FROM crm_deals d
       LEFT JOIN crm_stages s ON s.id = d.stage_id
       WHERE d.user_id = ? AND d.closed_at IS NULL AND substr(d.close_date, 1, 7) = ?${ds.sql}
       ORDER BY d.close_date ASC
       LIMIT 8`,
    )
    .all(userId, month, ...ds.args) as Promise<ClosingDealRow[]>;

  const [totalContacts, open, forecastWeighted, wonThisMonth, tasksDueToday, recentActivities, upcomingTasks, closingThisMonth, funnel, wonLost] =
    await Promise.all([
      totalContactsP.then((r) => r.c),
      openP,
      forecastWeightedP.then((r) => r.f),
      wonThisMonthP,
      tasksDueTodayP.then((r) => r.c),
      recentActivitiesP,
      upcomingTasksP,
      closingThisMonthP,
      defaultPipelineId(userId, ownerScope).then((id) => funnelForPipeline(userId, id, ownerScope)),
      wonLostByMonth(userId, ownerScope),
    ]);

  return {
    totalContacts,
    openDealsCount: open.c,
    openDealsAmount: open.a,
    forecastWeighted,
    wonThisMonth: { count: wonThisMonth.c, amount: wonThisMonth.a },
    tasksDueToday,
    closingThisMonth,
    funnel,
    wonLostByMonth: wonLost,
    recentActivities: await forReader(userId, recentActivities, reader),
    upcomingTasks: await forReader(userId, upcomingTasks, reader),
  };
}

export interface CrmReports {
  funnel: FunnelStage[];
  forecastByStage: Array<{
    id: string;
    name: string;
    probability: number;
    count: number;
    amount: number;
    forecast: number;
  }>;
  wonLostByMonth: WonLostMonth[];
  dealsBySource: Array<{ source: string; count: number; amount: number }>;
  contactsByLifecycle: Array<{ lifecycle: string; count: number }>;
  activitiesByType: Array<{ type: string; count: number }>;
  dealsByPriority: Array<{ priority: string; count: number; amount: number }>;
  lostReasons: Array<{ reason: string; count: number }>;
  avgDaysToClose: number | null;
  tasksByStatus: Array<{ status: 'done' | 'pending'; count: number }>;
}

export async function getCrmReports(userId: string, ownerScope?: OwnerScope): Promise<CrmReports> {
  const db = getDb();
  const pipelineId = await defaultPipelineId(userId, ownerScope);
  const ds = scopeAnd('d', ownerScope);
  const cs = scopeAnd('c', ownerScope);
  const as = activityScopeAnd('a', ownerScope);

  const forecastByStage = pipelineId
    ? ((await db
        .prepare(
          `SELECT s.id, s.name, s.probability,
             COUNT(d.id) AS count,
             COALESCE(SUM(${baseAmountSql('d')}), 0) AS amount,
             COALESCE(SUM(${baseAmountSql('d')} * s.probability / 100.0), 0) AS forecast
           FROM crm_stages s
           LEFT JOIN crm_deals d ON d.stage_id = s.id AND d.user_id = ? AND d.closed_at IS NULL${ds.sql}
           WHERE s.pipeline_id = ?
           GROUP BY s.id
           ORDER BY s.position ASC`,
        )
        .all(userId, ...ds.args, pipelineId)) as CrmReports['forecastByStage'])
    : [];

  const dealsBySource = (await db
    .prepare(
      `SELECT COALESCE(NULLIF(d.source, ''), 'other') AS source,
         COUNT(*) AS count, COALESCE(SUM(${baseAmountSql('d')}), 0) AS amount
       FROM crm_deals d
       WHERE d.user_id = ?${ds.sql}
       GROUP BY 1
       ORDER BY amount DESC`,
    )
    .all(userId, ...ds.args)) as CrmReports['dealsBySource'];

  const contactsByLifecycle = (await db
    .prepare(
      `SELECT c.lifecycle_stage AS lifecycle, COUNT(*) AS count
       FROM crm_contacts c
       WHERE c.user_id = ?${cs.sql}
       GROUP BY c.lifecycle_stage
       ORDER BY count DESC`,
    )
    .all(userId, ...cs.args)) as CrmReports['contactsByLifecycle'];

  const activitiesByType = (await db
    .prepare(
      `SELECT a.type, COUNT(*) AS count
       FROM crm_activities a
       WHERE a.user_id = ?${as.sql}
       GROUP BY a.type
       ORDER BY count DESC`,
    )
    .all(userId, ...as.args)) as CrmReports['activitiesByType'];

  const avg = (await db
    .prepare(
      `SELECT AVG(julianday(d.closed_at) - julianday(d.created_at)) AS days
       FROM crm_deals d
       JOIN crm_stages s ON s.id = d.stage_id
       WHERE d.user_id = ? AND s.is_won = 1 AND d.closed_at IS NOT NULL${ds.sql}`,
    )
    .get(userId, ...ds.args)) as { days: number | null };

  const dealsByPriority = (await db
    .prepare(
      `SELECT d.priority AS priority, COUNT(*) AS count, COALESCE(SUM(${baseAmountSql('d')}), 0) AS amount
       FROM crm_deals d
       WHERE d.user_id = ?${ds.sql}
       GROUP BY d.priority
       ORDER BY CASE priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 WHEN 'low' THEN 2 ELSE 3 END`,
    )
    .all(userId, ...ds.args)) as CrmReports['dealsByPriority'];

  const lostReasons = (await db
    .prepare(
      `SELECT COALESCE(NULLIF(d.lost_reason, ''), 'other') AS reason, COUNT(*) AS count
       FROM crm_deals d
       JOIN crm_stages s ON s.id = d.stage_id
       WHERE d.user_id = ? AND s.is_lost = 1${ds.sql}
       GROUP BY 1
       ORDER BY count DESC`,
    )
    .all(userId, ...ds.args)) as CrmReports['lostReasons'];

  const tasksByStatus = (await db
    .prepare(
      `SELECT CASE WHEN a.done = 1 THEN 'done' ELSE 'pending' END AS status,
         COUNT(*) AS count
       FROM crm_activities a
       WHERE a.user_id = ? AND a.type = 'task'${as.sql}
       GROUP BY status`,
    )
    .all(userId, ...as.args)) as CrmReports['tasksByStatus'];

  return {
    funnel: await funnelForPipeline(userId, pipelineId, ownerScope),
    forecastByStage,
    wonLostByMonth: await wonLostByMonth(userId, ownerScope),
    dealsBySource,
    contactsByLifecycle,
    activitiesByType,
    dealsByPriority,
    lostReasons,
    avgDaysToClose: avg.days === null ? null : Math.round(avg.days * 10) / 10,
    tasksByStatus,
  };
}

// ============================================================
// SEARCH
// ============================================================

export interface SearchResults {
  contacts: CrmContactRow[];
  companies: CrmCompanyRow[];
  deals: CrmDealRow[];
}

/** Búsqueda global: top 5 por entidad (respeta la visibilidad por owner). */
export async function searchAll(userId: string, q: string, ownerScope?: OwnerScope): Promise<SearchResults> {
  const db = getDb();
  const like = `%${escapeLike(q)}%`;
  const cs = scopeAnd('c', ownerScope);
  const cos = scopeAnd('co', ownerScope);
  const ds = scopeAnd('d', ownerScope);
  const contacts = (await db
    .prepare(
      `SELECT c.* FROM crm_contacts c
       WHERE c.user_id = ? AND (${CONTACT_FULL_NAME} LIKE ? ESCAPE '\\' OR c.email LIKE ? ESCAPE '\\' OR ${additionalEmailLikeSql('c')})${cs.sql}
       ORDER BY c.created_at DESC
       LIMIT 5`,
    )
    .all(userId, like, like, like, ...cs.args)) as CrmContactRow[];
  const companies = (await db
    .prepare(
      `SELECT co.* FROM crm_companies co
       WHERE co.user_id = ? AND (co.name LIKE ? ESCAPE '\\' OR co.domain LIKE ? ESCAPE '\\')${cos.sql}
       ORDER BY co.created_at DESC
       LIMIT 5`,
    )
    .all(userId, like, like, ...cos.args)) as CrmCompanyRow[];
  const deals = (await db
    .prepare(
      `SELECT d.* FROM crm_deals d
       WHERE d.user_id = ? AND d.name LIKE ? ESCAPE '\\'${ds.sql}
       ORDER BY d.created_at DESC
       LIMIT 5`,
    )
    .all(userId, like, ...ds.args)) as CrmDealRow[];
  // La empresa de un contacto o la madre de una empresa que la persona no ve no salen ni por id.
  return {
    contacts: await maskPrivateRefs(userId, contacts, [PRIVATE_REFS.company([])], ownerScope, db),
    companies: await maskPrivateRefs(userId, companies, [PRIVATE_REFS.parent()], ownerScope, db),
    deals,
  };
}
