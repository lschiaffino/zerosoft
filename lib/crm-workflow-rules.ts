/**
 * Reglas puras de los workflows del CRM (bloque W1): ajustes de inscripción
 * (reinscripción y filtros), "propiedad cambiada", esperas, topes contra
 * loops, rotación de owner, el cuerpo firmado de los webhooks y lo que ve un
 * miembro de la config. Sin DB: lo usan lib/crm-workflows.ts, lib/crm.ts y
 * el editor, y se testea solo.
 */

export const BRANCH_OPS = ['equals', 'not_equals', 'contains', 'gt', 'lt', 'is_set', 'is_not_set'] as const;
export type BranchOp = (typeof BRANCH_OPS)[number];

/**
 * Entidades de una condición. 'ticket' y 'lead' solo valen en los workflows de
 * tickets y de leads (el registro inscripto): sin ese registro en el evento, la
 * condición no se cumple. También tienen el disparador por criterios y la
 * pertenencia a sus listas.
 */
export const CONDITION_ENTITIES = ['contact', 'company', 'deal', 'ticket', 'lead'] as const;
export type ConditionEntity = (typeof CONDITION_ENTITIES)[number];

/** Entidades con el disparador "cumple los criterios" (como "When filter criteria is met" de HubSpot, también en tickets y leads). */
export const CRITERIA_ENTITIES = ['contact', 'company', 'deal', 'ticket', 'lead'] as const;
export type CriteriaEntity = (typeof CRITERIA_ENTITIES)[number];

/** Disparadores de los workflows de tickets (como los "Ticket-based workflows" de HubSpot). */
export const TICKET_TRIGGERS = ['ticket_created', 'ticket_updated', 'ticket_stage_changed', 'ticket_closed'] as const;

export function isTicketTrigger(type: string): boolean {
  return (TICKET_TRIGGERS as readonly string[]).includes(type);
}

/**
 * Disparadores de los workflows de leads (como los "Lead-based workflows" de
 * HubSpot): creado, propiedad cambiada, etapa cambiada, calificado y descalificado.
 */
export const LEAD_TRIGGERS = ['lead_created', 'lead_updated', 'lead_stage_changed', 'lead_qualified', 'lead_disqualified'] as const;

export function isLeadTrigger(type: string): boolean {
  return (LEAD_TRIGGERS as readonly string[]).includes(type);
}

/**
 * El objeto propio de un disparador: 'ticket' o 'lead' si es de tickets o de leads, también el
 * disparador por criterios sobre tickets o leads; null para contactos, empresas, deals y los demás.
 */
export function triggerObject(trigger: { type: string; config?: Record<string, unknown> | null }): 'ticket' | 'lead' | null {
  if (isTicketTrigger(trigger.type)) return 'ticket';
  if (isLeadTrigger(trigger.type)) return 'lead';
  if (trigger.type === 'criteria_met') {
    const e = trigger.config?.entity;
    if (e === 'ticket' || e === 'lead') return e;
  }
  return null;
}

/** Una condición sobre una propiedad del registro (filtro de inscripción o si/si no). */
export interface EnrollCondition {
  entity: ConditionEntity;
  field: string;
  op: BranchOp;
  value?: string;
  /**
   * Grupo de la condición (filtros de inscripción), como los grupos de HubSpot:
   * dentro de un grupo se cumplen todas (AND) y alcanza con un grupo (OR).
   * Sin grupo es el 0, así los workflows de antes son un solo grupo.
   */
  group?: number;
}

export interface WorkflowSettings {
  /** Un registro puede volver a entrar cuando se cumple de nuevo el disparador. */
  reenroll: boolean;
  /** Todas las de un grupo se tienen que cumplir para inscribir (AND); alcanza con un grupo (OR). */
  filters: EnrollCondition[];
}

// ---------- Topes contra loops ----------

/** Acciones que corre una inscripción como máximo (las esperas cuentan). */
export const MAX_RUN_STEPS = 25;
/** Inscripciones de un mismo registro en un workflow en 24 horas, con reinscripción. */
export const MAX_ENROLLMENTS_PER_DAY = 10;
/** Una corrida 'running' más vieja que esto se considera colgada y no bloquea. */
export const STUCK_RUN_MINUTES = 60;
/** Espera por tiempo más larga: un año (una espera hasta una fecha llega a dos, MAX_DATE_WAIT_DAYS). */
export const MAX_DELAY_DAYS = 365;
export const MAX_DELAY_MINUTES = 60 * 24 * MAX_DELAY_DAYS;
export const MAX_FILTERS = 10;
/** Grupos de filtros unidos por O. */
export const MAX_FILTER_GROUPS = 5;

export const DELAY_UNITS = ['minutes', 'hours', 'days'] as const;
export type DelayUnit = (typeof DELAY_UNITS)[number];

const UNIT_MINUTES: Record<DelayUnit, number> = { minutes: 1, hours: 60, days: 60 * 24 };

function str(v: unknown): string {
  return v === null || v === undefined ? '' : String(v);
}

function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

// ---------- Pertenencia a una lista ----------

/**
 * Campo de una condición de pertenencia a lista (como "List membership" de
 * HubSpot): `value` es el id de la lista, `equals` es "es miembro" y
 * `not_equals` "no es miembro". La @ no puede ser nombre de propiedad, así
 * que nunca choca con una columna ni con un campo propio.
 */
export const LIST_FIELD = '@list';
/** Lo que se pone en `changed` cuando un registro entra o sale de una lista estática. */
export const LIST_CHANGED = LIST_FIELD;

export function isListCondition(c: Pick<EnrollCondition, 'field'>): boolean {
  return c.field.trim() === LIST_FIELD;
}

/** Objeto de las listas que puede mirar una condición sobre esa entidad. */
export function listEntityFor(entity: ConditionEntity): 'contacts' | 'companies' | 'deals' | 'tickets' | 'leads' {
  return entity === 'company' ? 'companies' : entity === 'deal' ? 'deals' : entity === 'ticket' ? 'tickets' : entity === 'lead' ? 'leads' : 'contacts';
}

// ---------- Actividad reciente ----------

/**
 * Campo de una condición de actividad (como los criterios de actividad de
 * HubSpot: "tuvo una llamada en los últimos 30 días"). `value` es
 * `<tipo>:<días>` (ACTIVITY_CRITERIA_TYPES, de 1 a MAX_ACTIVITY_DAYS);
 * `equals` es "tuvo al menos una" y `not_equals` "no tuvo ninguna" en esa
 * ventana. Cuenta la fecha de la actividad como "Última actividad" del
 * registro: la de alta, y la de completada en las tareas.
 */
export const ACTIVITY_FIELD = '@activity';
/** Lo que se pone en `changed` cuando se registra una actividad del registro. */
export const ACTIVITY_CHANGED = ACTIVITY_FIELD;
export const ACTIVITY_CRITERIA_TYPES = ['any', 'call', 'meeting', 'email', 'note', 'task'] as const;
export type ActivityCriteriaType = (typeof ACTIVITY_CRITERIA_TYPES)[number];
export const MAX_ACTIVITY_DAYS = 365;
export const DEFAULT_ACTIVITY_VALUE = 'any:30';

export function isActivityCondition(c: Pick<EnrollCondition, 'field'>): boolean {
  return c.field.trim() === ACTIVITY_FIELD;
}

/** `<tipo>:<días>` → tipo y días, o null si no es válido. Puro. */
export function parseActivityValue(raw: unknown): { type: ActivityCriteriaType; days: number } | null {
  const m = /^([a-z]+):(\d{1,3})$/.exec(str(raw).trim());
  if (!m || !(ACTIVITY_CRITERIA_TYPES as readonly string[]).includes(m[1])) return null;
  const days = Number(m[2]);
  if (!Number.isInteger(days) || days < 1 || days > MAX_ACTIVITY_DAYS) return null;
  return { type: m[1] as ActivityCriteriaType, days };
}

export function activityValue(type: ActivityCriteriaType, days: number): string {
  return `${type}:${days}`;
}

/** ¿Algún filtro mira la actividad de un registro de `entity`? Puro. */
export function filtersWatchActivity(filters: readonly EnrollCondition[], entity: ConditionEntity): boolean {
  return filters.some((f) => f.entity === entity && isActivityCondition(f));
}

export function parseCondition(v: unknown): EnrollCondition | null {
  if (!isObject(v)) return null;
  const entity = (CONDITION_ENTITIES as readonly string[]).includes(str(v.entity)) ? (str(v.entity) as ConditionEntity) : 'contact';
  const field = str(v.field).trim().slice(0, 100);
  if (!field) return null;
  if (field === ACTIVITY_FIELD) {
    // "Tuvo" o "no tuvo", siempre con un tipo y una ventana válidos.
    const parsed = parseActivityValue(v.value);
    if (!parsed) return null;
    const out: EnrollCondition = { entity, field, op: str(v.op) === 'not_equals' ? 'not_equals' : 'equals', value: activityValue(parsed.type, parsed.days) };
    const g = Number(v.group);
    if (Number.isInteger(g) && g > 0 && g < MAX_FILTER_GROUPS) out.group = g;
    return out;
  }
  if (field === LIST_FIELD) {
    // Solo "es miembro" o "no es miembro", y siempre con una lista (de tickets o leads también, en sus workflows).
    const listId = str(v.value).trim().slice(0, 100);
    if (!listId) return null;
    const out: EnrollCondition = { entity, field, op: str(v.op) === 'not_equals' ? 'not_equals' : 'equals', value: listId };
    const g = Number(v.group);
    if (Number.isInteger(g) && g > 0 && g < MAX_FILTER_GROUPS) out.group = g;
    return out;
  }
  const op = (BRANCH_OPS as readonly string[]).includes(str(v.op)) ? (str(v.op) as BranchOp) : 'equals';
  const value = str(v.value).slice(0, 500);
  const base: EnrollCondition = op === 'is_set' || op === 'is_not_set' ? { entity, field, op } : { entity, field, op, value };
  const group = Number(v.group);
  if (Number.isInteger(group) && group > 0 && group < MAX_FILTER_GROUPS) base.group = group;
  return base;
}

/** Grupo de una condición (0 si no tiene). */
export function conditionGroup(c: Pick<EnrollCondition, 'group'>): number {
  const g = Number(c.group ?? 0);
  return Number.isInteger(g) && g > 0 && g < MAX_FILTER_GROUPS ? g : 0;
}

/**
 * Las condiciones partidas en sus grupos, en el orden del primer uso de cada
 * grupo. Sin condiciones, ningún grupo.
 */
export function filterGroups<T extends Pick<EnrollCondition, 'group'>>(filters: readonly T[]): T[][] {
  const byGroup = new Map<number, T[]>();
  for (const f of filters) {
    const g = conditionGroup(f);
    const list = byGroup.get(g);
    if (list) list.push(f);
    else byGroup.set(g, [f]);
  }
  return [...byGroup.values()];
}

/**
 * ¿Se cumplen los filtros? Alcanza con que se cumplan todas las condiciones
 * de un grupo. Sin filtros, sí. `test` evalúa una condición.
 */
export async function matchesFilterGroups<T extends Pick<EnrollCondition, 'group'>>(
  filters: readonly T[],
  test: (c: T) => boolean | Promise<boolean>,
): Promise<boolean> {
  const groups = filterGroups(filters);
  if (!groups.length) return true;
  for (const g of groups) {
    let all = true;
    for (const c of g) {
      if (!(await test(c))) {
        all = false;
        break;
      }
    }
    if (all) return true;
  }
  return false;
}

/**
 * Grupos renumerados 0, 1, 2… por orden de aparición (al borrar el último
 * filtro de un grupo quedan huecos), y el grupo 0 sin la clave. Para guardar.
 */
export function normalizeFilterGroups<T extends EnrollCondition>(filters: readonly T[]): T[] {
  const ids = new Map<number, number>();
  for (const f of filters) if (!ids.has(conditionGroup(f))) ids.set(conditionGroup(f), ids.size);
  return filters.map((f) => {
    const out = { ...f };
    const g = ids.get(conditionGroup(f)) ?? 0;
    if (g) out.group = g;
    else delete out.group;
    return out;
  });
}

/** Igual que matchesFilterGroups, sin promesas (lo que se evalúa en memoria). */
export function matchesFilterGroupsSync<T extends Pick<EnrollCondition, 'group'>>(filters: readonly T[], test: (c: T) => boolean): boolean {
  const groups = filterGroups(filters);
  return !groups.length || groups.some((g) => g.every(test));
}

/**
 * Ajustes guardados en crm_workflows.settings. Sin `reenroll` (workflows de
 * antes de W1) queda en true: corrían en cada evento y siguen igual.
 */
export function parseWorkflowSettings(raw: unknown): WorkflowSettings {
  let v: unknown = raw;
  if (typeof raw === 'string') {
    try {
      v = JSON.parse(raw || '{}');
    } catch {
      v = {};
    }
  }
  const o = isObject(v) ? v : {};
  const filters = Array.isArray(o.filters)
    ? o.filters.map(parseCondition).filter((c): c is EnrollCondition => !!c).slice(0, MAX_FILTERS)
    : [];
  return { reenroll: typeof o.reenroll === 'boolean' ? o.reenroll : true, filters };
}

/** Minutos de una acción de espera, o null si la config no sirve. */
export function delayMinutes(cfg: Record<string, unknown>): number | null {
  const amount = Number(cfg.amount);
  const unit = (DELAY_UNITS as readonly string[]).includes(str(cfg.unit)) ? (str(cfg.unit) as DelayUnit) : 'days';
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const minutes = Math.ceil(amount * UNIT_MINUTES[unit]);
  return Math.min(Math.max(minutes, 1), MAX_DELAY_MINUTES);
}

/** La cantidad más grande que acepta una espera en esa unidad (365 días, 8.760 horas…). */
export function delayUnitMax(unit: unknown): number {
  const u = (DELAY_UNITS as readonly string[]).includes(str(unit)) ? (str(unit) as DelayUnit) : 'days';
  return Math.floor(MAX_DELAY_MINUTES / UNIT_MINUTES[u]);
}

/** ¿La espera pide más que el tope? Se guarda igual y espera el tope; el editor lo avisa. */
export function delayTooLong(amount: unknown, unit: unknown): boolean {
  const n = Number(amount);
  return Number.isFinite(n) && n > delayUnitMax(unit);
}

/** Fecha de la DB (UTC, 'YYYY-MM-DD HH:MM:SS'). */
export function dbTime(d: Date): string {
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

export function addMinutes(from: Date, minutes: number): Date {
  return new Date(from.getTime() + minutes * 60_000);
}

// ---------- "Propiedad cambiada" ----------

/** Nombre de propiedad de la UI ('lifecycleStage', 'lifecycle_stage', 'custom.x') a columna o 'custom.<key>'. */
export function fieldColumn(field: string): string {
  const f = field.trim();
  if (f.startsWith('custom.')) return f;
  return f.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`).toLowerCase();
}

function normValue(v: unknown): string | null {
  if (v === undefined || v === null || v === '') return null;
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}

function parseObj(v: unknown): Record<string, unknown> {
  if (isObject(v)) return v;
  if (typeof v !== 'string') return {};
  try {
    const p: unknown = JSON.parse(v || '{}');
    return isObject(p) ? p : {};
  } catch {
    return {};
  }
}

/**
 * Propiedades que de verdad cambian con un UPDATE: columnas y 'custom.<key>'.
 * `sets` son los pares [columna, valor] que arma lib/crm.ts.
 */
export function changedFields(existing: Record<string, unknown>, sets: ReadonlyArray<readonly [string, unknown]>): string[] {
  const out: string[] = [];
  for (const [col, value] of sets) {
    if (col === 'custom') {
      const before = parseObj(existing.custom);
      const after = parseObj(value);
      for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
        if (normValue(before[k]) !== normValue(after[k])) out.push(`custom.${k}`);
      }
      continue;
    }
    if (normValue(existing[col]) !== normValue(value)) out.push(col);
  }
  return [...new Set(out)];
}

/**
 * Disparador "registro actualizado" con una propiedad elegida: solo cuando
 * esa propiedad está entre las que cambiaron. Sin propiedad, cualquier cambio.
 */
export function propertyChangeMatches(cfg: Record<string, unknown>, payload: Record<string, unknown> | undefined): boolean {
  const field = str(cfg.field).trim();
  if (!field) return true;
  const changed = Array.isArray(payload?.changed) ? (payload!.changed as unknown[]).map(str) : [];
  return changed.includes(fieldColumn(field));
}

/** Condición "y el valor nuevo es" de un disparador de propiedad, o null si no tiene. */
export function triggerValueCondition(entity: string, cfg: Record<string, unknown>): EnrollCondition | null {
  const field = str(cfg.field).trim();
  const value = str(cfg.value).trim();
  if (!field || !value || !(CONDITION_ENTITIES as readonly string[]).includes(entity)) return null;
  return { entity: entity as ConditionEntity, field, op: 'equals', value };
}

// ---------- Rotar owner ----------

/**
 * Próxima persona del pool desde el cursor, salteando las no disponibles
 * (fuera de oficina). null si no queda nadie. `next` es el cursor nuevo.
 */
export function pickRotation(pool: readonly string[], cursor: number, away: ReadonlySet<string>): { owner: string; next: number } | null {
  const n = pool.length;
  if (!n) return null;
  const start = ((Math.trunc(cursor) % n) + n) % n;
  for (let i = 0; i < n; i++) {
    const idx = (start + i) % n;
    if (!away.has(pool[idx])) return { owner: pool[idx], next: (idx + 1) % n };
  }
  return null;
}

// ---------- Webhook ----------

/** Claves del payload de un evento que pueden salir en un webhook (nada de respuestas de formularios). */
const WEBHOOK_PAYLOAD_KEYS = ['oldStageId', 'newStageId', 'formId', 'scoreId', 'oldScore', 'newScore', 'changed'] as const;

/** Propiedades estándar de cada registro que salen en el webhook. */
const WEBHOOK_RECORD_KEYS: Record<ConditionEntity, readonly string[]> = {
  contact: ['id', 'first_name', 'last_name', 'email', 'company_id', 'owner_id'],
  company: ['id', 'name', 'domain', 'owner_id'],
  deal: ['id', 'name', 'amount', 'currency', 'stage_id', 'pipeline_id', 'owner_id'],
  ticket: ['id', 'name', 'stage_id', 'priority', 'source', 'owner_id', 'contact_id', 'company_id', 'deal_id', 'closed_at'],
  lead: ['id', 'name', 'stage_id', 'source', 'owner_id', 'contact_id', 'company_id', 'deal_id', 'converted_at'],
};

export type HiddenByEntity = Partial<Record<ConditionEntity, ReadonlySet<string>>>;

function webhookRecord(entity: ConditionEntity, row: Record<string, unknown> | null | undefined, hidden: ReadonlySet<string>) {
  if (!row) return null;
  const out: Record<string, unknown> = {};
  for (const k of WEBHOOK_RECORD_KEYS[entity]) if (row[k] !== undefined) out[k] = row[k];
  const custom = parseObj(row.custom);
  const visible: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(custom)) if (!hidden.has(k)) visible[k] = v;
  out.custom = visible;
  return out;
}

/**
 * Cuerpo JSON de la acción webhook. Lleva el evento (con un payload acotado)
 * y el contacto, la empresa y el deal del evento, sin los campos propios que
 * tienen una regla "oculto" para alguien del workspace: esos datos nunca
 * salen del CRM por un webhook. Puro.
 */
export function webhookBody(input: {
  workflowId: string;
  runId: string;
  event: { type: string; entity: string; entityId: string; payload?: Record<string, unknown> };
  records: Partial<Record<ConditionEntity, Record<string, unknown> | null>>;
  hidden: HiddenByEntity;
  sentAt?: Date;
}): string {
  const payload: Record<string, unknown> = {};
  const all = new Set<string>();
  for (const e of CONDITION_ENTITIES) for (const k of input.hidden[e] ?? []) all.add(k);
  for (const k of WEBHOOK_PAYLOAD_KEYS) {
    const v = input.event.payload?.[k];
    if (v === undefined) continue;
    payload[k] = k === 'changed' && Array.isArray(v) ? v.map(str).filter((f) => !(f.startsWith('custom.') && all.has(f.slice(7)))) : v;
  }
  const empty = new Set<string>();
  return JSON.stringify({
    workflowId: input.workflowId,
    runId: input.runId,
    sentAt: (input.sentAt ?? new Date()).toISOString(),
    event: { type: input.event.type, entity: input.event.entity, entityId: input.event.entityId, payload },
    contact: webhookRecord('contact', input.records.contact, input.hidden.contact ?? empty),
    company: webhookRecord('company', input.records.company, input.hidden.company ?? empty),
    deal: webhookRecord('deal', input.records.deal, input.hidden.deal ?? empty),
    // Solo en los workflows de tickets: el ticket inscripto.
    ...(input.records.ticket ? { ticket: webhookRecord('ticket', input.records.ticket, input.hidden.ticket ?? empty) } : {}),
    // Solo en los workflows de leads: el lead inscripto.
    ...(input.records.lead ? { lead: webhookRecord('lead', input.records.lead, input.hidden.lead ?? empty) } : {}),
  });
}

/** Cabeceras que el workflow nunca deja pisar (la firma la pone el motor). */
export function safeWebhookHeaders(raw: unknown): Record<string, string> {
  const out: Record<string, string> = { 'content-type': 'application/json' };
  if (!isObject(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    const key = k.toLowerCase().trim();
    if (!key || key === 'zerosoft-signature' || key === 'host' || key === 'content-length') continue;
    if (!/^[a-z0-9-]{1,64}$/.test(key)) continue;
    out[key] = str(v).slice(0, 2000);
  }
  return out;
}

// ---------- Lo que ve un miembro ----------

/** Solo el origen de una URL (sin path ni query, que pueden llevar tokens). */
export function urlOrigin(url: unknown): string {
  try {
    return new URL(str(url)).origin;
  } catch {
    return '';
  }
}

/**
 * Config de las acciones para quien no administra workflows: el webhook va
 * sin cabeceras y con solo el origen de la URL (pueden llevar tokens). Puro.
 */
export function redactActionsForMember<A extends { type: string; config: Record<string, unknown> }>(actions: A[]): A[] {
  return actions.map((a) => {
    if (a.type !== 'webhook') return a;
    return { ...a, config: { method: str(a.config.method) || 'POST', url: urlOrigin(a.config.url), when: a.config.when } };
  });
}

/**
 * ¿La config del workflow (disparadores, filtros de inscripción, acciones,
 * plantillas) nombra un campo propio que la persona tiene oculto? Busca
 * `custom.<nombre>` en cualquier parte, de cualquier entidad: ante la duda,
 * el workflow no se le muestra (como una lista que filtra por un campo
 * oculto). Puro.
 */
export function workflowUsesHiddenField(
  workflow: { triggers: Array<{ config: unknown }>; actions: Array<{ config: unknown }>; settings?: unknown },
  hidden: ReadonlySet<string>,
): boolean {
  if (!hidden.size) return false;
  const text = JSON.stringify([workflow.triggers.map((t) => t.config), workflow.actions.map((a) => a.config), workflow.settings ?? null]);
  for (const m of text.matchAll(/custom\.([A-Za-z0-9_-]+)/g)) if (hidden.has(m[1])) return true;
  return false;
}

// ---------- W3: inscripción por criterios ----------

/**
 * Disparador "el registro cumple los criterios" (como "When filter criteria
 * is met" de HubSpot): los criterios son los filtros de inscripción y se
 * revisan cuando el registro se crea o cambia.
 */
export const CRITERIA_TRIGGER = 'criteria_met';

/** Registros que revisa "inscribir los que ya cumplen" como máximo. */
export const MAX_BACKFILL_SCAN = 2000;
/** Registros que inscribe como máximo una pasada de "inscribir los que ya cumplen". */
export const MAX_BACKFILL_ENROLL = 500;
/** Inscripciones que entran a la cola del cron por minuto en esa pasada (las de una pasada esperan su turno). */
export const BACKFILL_BATCH = 50;

export function criteriaEntity(cfg: Record<string, unknown> | undefined): CriteriaEntity {
  const e = str(cfg?.entity);
  return (CRITERIA_ENTITIES as readonly string[]).includes(e) ? (e as CriteriaEntity) : 'contact';
}

/** Eventos en los que se revisan los criterios de un registro de esa entidad. */
export function criteriaEventTypes(entity: ConditionEntity): string[] {
  // CRITERIA_TRIGGER como evento: "revisá los criterios" (el registro entró o salió de una lista estática).
  // Deals, tickets y leads también cambian de etapa (el tablero no manda un "actualizado").
  return entity === 'deal' || entity === 'ticket' || entity === 'lead'
    ? [`${entity}_created`, `${entity}_updated`, `${entity}_stage_changed`, CRITERIA_TRIGGER]
    : [`${entity}_created`, `${entity}_updated`, CRITERIA_TRIGGER];
}

/** Propiedades que cambiaron en un evento (la etapa, para un cambio de etapa). */
export function eventChangedFields(eventType: string, payload: Record<string, unknown> | undefined): string[] {
  if (eventType === 'deal_stage_changed' || eventType === 'ticket_stage_changed' || eventType === 'lead_stage_changed') return ['stage_id'];
  return Array.isArray(payload?.changed) ? (payload!.changed as unknown[]).map(str) : [];
}

/**
 * Con reinscripción, un registro que ya estuvo inscripto vuelve a entrar
 * solo si cambió una propiedad que usan los criterios (de su misma entidad) y
 * los vuelve a cumplir: editar otra cosa no lo reinscribe.
 */
export function criteriaChanged(filters: readonly EnrollCondition[], entity: ConditionEntity, changed: readonly string[]): boolean {
  if (!changed.length) return false;
  const set = new Set(changed);
  // Una condición de lista cuenta cuando el registro entró o salió de una lista (LIST_CHANGED);
  // una de actividad, cuando se registró una actividad suya (ACTIVITY_CHANGED).
  return filters.some(
    (f) => f.entity === entity && set.has(isListCondition(f) ? LIST_CHANGED : isActivityCondition(f) ? ACTIVITY_CHANGED : fieldColumn(f.field)),
  );
}

/**
 * Registros cuyos criterios miran a otro: un contacto mira su empresa; una
 * empresa, su primer contacto; un deal, un ticket y un lead, su contacto y su
 * empresa (los mismos que resuelven las condiciones). Clave: la entidad que cambió; valor: las
 * entidades de criterios que hay que revisar.
 */
export const RELATED_RECHECK: Partial<Record<ConditionEntity, readonly CriteriaEntity[]>> = {
  company: ['contact', 'deal', 'ticket', 'lead'],
  contact: ['company', 'deal', 'ticket', 'lead'],
};

/** Registros asociados que revisa como máximo un cambio (los primeros por fecha de alta). */
export const MAX_RELATED_RECHECK = 200;

/**
 * ¿Un cambio en un registro de `changedEntity` obliga a revisar los criterios
 * de un workflow sobre `criteriaEntity`? Solo si es otra entidad, la revisa
 * (RELATED_RECHECK) y alguno de los criterios mira una propiedad que cambió
 * (o la lista de la que entró o salió). Puro.
 */
export function relatedCriteriaChanged(
  filters: readonly EnrollCondition[],
  criteriaEntity: ConditionEntity,
  changedEntity: ConditionEntity,
  changed: readonly string[],
): boolean {
  if (criteriaEntity === changedEntity) return false;
  if (!(RELATED_RECHECK[changedEntity] as readonly string[] | undefined)?.includes(criteriaEntity)) return false;
  return criteriaChanged(filters, changedEntity, changed);
}

/**
 * ¿Cambió con quién está asociado el registro, de un modo que importa a los
 * criterios? Un contacto que pasa a otra empresa (company_id) cuando los
 * criterios miran propiedades de la empresa. Puro.
 */
export function associationChanged(filters: readonly EnrollCondition[], entity: ConditionEntity, changed: readonly string[]): boolean {
  if (entity === 'ticket' || entity === 'lead') {
    // Un ticket o lead con otro contacto o empresa principal.
    return (changed.includes('contact_id') && filters.some((f) => f.entity === 'contact')) || (changed.includes('company_id') && filters.some((f) => f.entity === 'company'));
  }
  return entity === 'contact' && changed.includes('company_id') && filters.some((f) => f.entity === 'company');
}

/**
 * ¿Hay que revisar los criterios del workflow cuando un registro de `entity`
 * entra o sale de la lista `listId`? Solo si algún filtro mira esa lista
 * desde esa entidad. Puro.
 */
export function filtersWatchList(filters: readonly EnrollCondition[], entity: ConditionEntity, listId: string): boolean {
  return filters.some((f) => f.entity === entity && isListCondition(f) && str(f.value) === listId);
}

/**
 * Listas en las que los filtros piden que el registro de `entity` sea
 * miembro ("es miembro", desde esa misma entidad). Para reinscribir cuando
 * vuelve a entrar a una lista activa. Puro.
 */
export function memberListIds(filters: readonly EnrollCondition[], entity: ConditionEntity): string[] {
  const out = new Set<string>();
  for (const f of filters) if (f.entity === entity && isListCondition(f) && f.op === 'equals' && str(f.value)) out.add(str(f.value));
  return [...out];
}

/** Valor de una propiedad en una fila de contacto, empresa o deal ('custom.<key>' en el JSON custom). */
export function rowValue(row: Record<string, unknown>, field: string): unknown {
  const f = field.trim();
  if (f.startsWith('custom.')) return parseObj(row.custom)[f.slice(7)];
  const col = fieldColumn(f);
  return /^[a-z_]+$/.test(col) ? row[col] : undefined;
}

/** Compara un valor con una condición (las mismas reglas para filtros, criterios y si/si no). Puro. */
export function compareCondition(actualRaw: unknown, op: string, expectedRaw: unknown): boolean {
  const actual = actualRaw === undefined || actualRaw === null ? '' : String(actualRaw).trim().toLowerCase();
  const expected = str(expectedRaw).trim().toLowerCase();
  switch (op) {
    case 'not_equals':
      return actual !== expected;
    case 'contains':
      return expected !== '' && actual.includes(expected);
    case 'gt':
    case 'lt': {
      const a = Number(actual);
      const b = Number(expected);
      if (actual === '' || Number.isNaN(a) || Number.isNaN(b)) return false;
      return op === 'gt' ? a > b : a < b;
    }
    case 'is_set':
      return actual !== '';
    case 'is_not_set':
      return actual === '';
    default:
      return actual === expected;
  }
}

// ---------- Crear un registro ----------

/**
 * Objetos que crea la acción "Crear un registro" (create_record): contactos,
 * empresas, leads y registros de un objeto propio (config.objectId). Los deals
 * y los tickets tienen su propia acción.
 */
export const CREATE_RECORD_OBJECTS = ['contact', 'company', 'lead', 'custom'] as const;
export type CreateRecordObject = (typeof CREATE_RECORD_OBJECTS)[number];

/** Campos obligatorios vacíos de "Crear un registro" según el objeto. Puro. */
export function createRecordMissing(config: Record<string, unknown>): string[] {
  const empty = (k: string) => typeof config[k] !== 'string' || !(config[k] as string).trim();
  switch (config.object) {
    case 'contact':
      return empty('email') ? ['email'] : [];
    case 'company':
      return empty('name') ? ['name'] : [];
    case 'lead':
      // Sin nombre, el lead toma el del contacto o la empresa del registro.
      return [];
    case 'custom':
      return ['objectId', 'name'].filter(empty);
    default:
      return ['object'];
  }
}

// ---------- Ramas con varios caminos ----------

/**
 * Una acción `branch` tiene dos modos: si/si no (el de siempre: una condición,
 * ramas Sí y No) o varios caminos sobre una misma propiedad, como la rama
 * "según el valor de una propiedad" de HubSpot: cada camino tiene su
 * condición, se revisan en orden, gana el primero que se cumple y, si ninguno,
 * sigue por "Ninguno se cumplió". Las acciones de abajo dicen en qué camino
 * corren con config.when = 'path:<id>' o 'none'.
 *
 * El modo 'criteria' es la rama "filtro Y/O" de HubSpot: igual que 'paths'
 * (caminos en orden, el primero que se cumple, "ninguno"), pero cada camino
 * mira su propia propiedad, del registro o de su contacto, empresa o deal.
 * Un camino puede sumar más condiciones (`more`, cada una con su entidad y
 * propiedad) unidas con Y (todas) u O (alguna) según `join`, como los grupos
 * de filtros de cada rama de HubSpot.
 */
export const BRANCH_MODES = ['if', 'paths', 'criteria'] as const;
export type BranchMode = (typeof BRANCH_MODES)[number];
/** Caminos de una rama como máximo (más el de "ninguno"). */
export const MAX_BRANCH_PATHS = 20;
/** Rama tomada cuando no se cumple ningún camino. */
export const NO_PATH = 'none';
/** Condiciones de un camino 'criteria' como máximo (la primera más `more`). */
export const MAX_PATH_CONDITIONS = 10;
export const PATH_JOINS = ['and', 'or'] as const;
export type PathJoin = (typeof PATH_JOINS)[number];

/** Una condición de un camino 'criteria': entidad, propiedad, operador y valor. */
export interface PathCondition {
  entity: ConditionEntity;
  field?: string;
  op: BranchOp;
  value?: string;
}

export interface BranchPath {
  id: string;
  op: BranchOp;
  value?: string;
  /** Solo en modo 'criteria': la entidad y la propiedad que mira este camino. */
  entity?: ConditionEntity;
  field?: string;
  /** Solo en modo 'criteria': condiciones extra y cómo se unen con la primera (Y por defecto). */
  more?: PathCondition[];
  join?: PathJoin;
}

/** Condición limpia (operador conocido, valor recortado, entidad válida o contacto). Puro. */
function pathCondition(p: Record<string, unknown>): PathCondition {
  const op = (BRANCH_OPS as readonly string[]).includes(str(p.op)) ? (str(p.op) as BranchOp) : 'equals';
  const entity = (CONDITION_ENTITIES as readonly string[]).includes(str(p.entity)) ? (str(p.entity) as ConditionEntity) : 'contact';
  const out: PathCondition = op === 'is_set' || op === 'is_not_set' ? { entity, op } : { entity, op, value: str(p.value).slice(0, 500) };
  // Una columna o 'custom.<key>' (rowValue solo lee columnas conocidas o el JSON custom).
  const field = str(p.field).trim().slice(0, 200);
  if (field) out.field = field;
  return out;
}

/** Condiciones de un camino 'criteria': la primera y las de `more`, con cómo se unen. Puro. */
export function pathConditions(p: BranchPath): { join: PathJoin; conditions: PathCondition[] } {
  const first: PathCondition = { entity: p.entity ?? 'contact', op: p.op, ...(p.field ? { field: p.field } : {}), ...(p.value !== undefined ? { value: p.value } : {}) };
  return { join: p.join ?? 'and', conditions: [first, ...(p.more ?? [])] };
}

const PATH_ID_RE = /^[a-z0-9]{1,16}$/;

export function branchMode(config: Record<string, unknown>): BranchMode {
  return config.mode === 'paths' || config.mode === 'criteria' ? config.mode : 'if';
}

/** ¿La rama tiene caminos (por valor de una propiedad o cada uno con su propiedad)? Puro. */
export function isPathsBranch(config: Record<string, unknown>): boolean {
  return branchMode(config) !== 'if';
}


/** Caminos válidos de una rama (ids únicos, operador conocido, hasta MAX_BRANCH_PATHS). Puro. */
export function branchPaths(config: Record<string, unknown>): BranchPath[] {
  if (!Array.isArray(config.paths)) return [];
  const perPath = branchMode(config) === 'criteria';
  const out: BranchPath[] = [];
  const seen = new Set<string>();
  for (const p of config.paths) {
    if (out.length >= MAX_BRANCH_PATHS) break;
    if (!isObject(p)) continue;
    const id = str(p.id);
    if (!PATH_ID_RE.test(id) || seen.has(id)) continue;
    seen.add(id);
    const op = (BRANCH_OPS as readonly string[]).includes(str(p.op)) ? (str(p.op) as BranchOp) : 'equals';
    const path: BranchPath = op === 'is_set' || op === 'is_not_set' ? { id, op } : { id, op, value: str(p.value).slice(0, 500) };
    if (perPath) {
      const first = pathCondition(p);
      path.entity = first.entity;
      if (first.field) path.field = first.field;
      if (Array.isArray(p.more)) {
        const more = p.more.filter(isObject).slice(0, MAX_PATH_CONDITIONS - 1).map(pathCondition);
        if (more.length) {
          path.more = more;
          path.join = p.join === 'or' ? 'or' : 'and';
        }
      }
    }
    out.push(path);
  }
  return out;
}

/**
 * Camino que toma un registro cuando cada camino mira su propiedad: el `when`
 * del primero que se cumple, o NO_PATH. Un camino se cumple si se cumplen
 * todas sus condiciones (Y) o alguna (O). `valueOf` da el valor de la
 * propiedad de una condición (undefined si no hay registro: esa condición no
 * se cumple). Un camino con una condición sin propiedad no se cumple. Puro.
 */
export function pickCriteriaPath(paths: readonly BranchPath[], valueOf: (c: PathCondition) => unknown): string {
  const holds = (c: PathCondition) => {
    const v = valueOf(c);
    return v !== undefined && compareCondition(v, c.op, c.value);
  };
  for (const p of paths) {
    const { join, conditions } = pathConditions(p);
    if (conditions.some((c) => !c.field)) continue;
    if (join === 'or' ? conditions.some(holds) : conditions.every(holds)) return pathWhen(p.id);
  }
  return NO_PATH;
}

/** Valor de `when` del camino (lo que guardan las acciones de abajo). */
export function pathWhen(id: string): string {
  return `path:${id}`;
}

/** Camino que toma un valor: el `when` del primero que se cumple, o NO_PATH. Puro. */
export function pickBranchPath(paths: readonly BranchPath[], actual: unknown): string {
  for (const p of paths) if (compareCondition(actual, p.op, p.value)) return pathWhen(p.id);
  return NO_PATH;
}

/** Rama elegida en una inscripción: Sí/No (boolean), un camino ('path:<id>' o 'none'), o ninguna todavía. */
export type BranchTaken = boolean | string | null;

/** Lee la rama guardada en el estado de una espera (solo valores conocidos). Puro. */
export function parseBranchTaken(v: unknown): BranchTaken {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string' && (v === NO_PATH || /^path:[a-z0-9]{1,16}$/.test(v))) return v;
  return null;
}

/**
 * ¿Corre una acción con este `when` según la rama tomada? Sin `when`, o sin
 * rama todavía, siempre (como antes). 'yes'/'no' solo después de un si/si no
 * (o una espera por evento); un camino, solo si fue ese. Puro.
 */
export function whenAllows(when: string, branch: BranchTaken): boolean {
  if (!when || branch === null) return true;
  if (when === 'yes' || when === 'no') return typeof branch === 'boolean' && (when === 'yes') === branch;
  if (when === NO_PATH || when.startsWith('path:')) return branch === when;
  return true;
}

/**
 * Índice de la acción que decide la rama de la acción `i`: la más cercana
 * arriba que es una rama o una espera por evento que corre siempre (la que
 * abre Sí/No). -1 si no hay. Puro.
 */
export function branchSplitterIndex(actions: ReadonlyArray<{ type: string; config?: Record<string, unknown> }>, i: number): number {
  for (let j = i - 1; j >= 0; j--) {
    const a = actions[j];
    const cfg = a.config ?? {};
    if (a.type === 'branch') return j;
    if (a.type === 'delay' && delayMode(cfg) === 'event' && !str(cfg.when)) return j;
  }
  return -1;
}

/**
 * Limpia el `when` de las acciones que apuntan a una rama que ya no existe
 * (un camino borrado, una rama que pasó de varios caminos a si/si no o al
 * revés): vuelven a "Siempre", que es lo que muestra el editor. Puro.
 */
export function pruneBranchWhens<A extends { type: string; config?: Record<string, unknown> }>(actions: A[]): A[] {
  return actions.map((a, i) => {
    const when = str(a.config?.when);
    if (!when) return a;
    const isPath = when === NO_PATH || when.startsWith('path:');
    const isYesNo = when === 'yes' || when === 'no';
    if (!isPath && !isYesNo) return a;
    const s = branchSplitterIndex(actions, i);
    const splitter = s >= 0 ? actions[s] : null;
    const paths = splitter && splitter.type === 'branch' && isPathsBranch(splitter.config ?? {}) ? branchPaths(splitter.config ?? {}) : null;
    let keep: boolean;
    if (isPath) keep = !!paths && (when === NO_PATH || paths.some((p) => pathWhen(p.id) === when));
    else keep = !paths;
    return keep ? a : { ...a, config: { ...(a.config ?? {}), when: '' } };
  });
}

/**
 * ¿Faltan datos en una rama de varios caminos? Al menos un camino, y los que
 * comparan necesitan un valor (vacío solo con "está vacía"). Puro.
 */
export function branchPathsMissing(config: Record<string, unknown>): string[] {
  const mode = branchMode(config);
  if (mode === 'if') return [];
  const raw = Array.isArray(config.paths) ? config.paths : [];
  if (!raw.length || raw.length > MAX_BRANCH_PATHS) return ['paths'];
  const paths = branchPaths(config);
  if (paths.length !== raw.length) return ['paths'];
  const needsValue = (c: { op: BranchOp; value?: string }) => c.op !== 'is_set' && c.op !== 'is_not_set' && !str(c.value).trim();
  if (mode === 'criteria') {
    const conds = paths.flatMap((p) => pathConditions(p).conditions);
    return conds.some((c) => !c.field || needsValue(c)) ? ['paths'] : [];
  }
  return paths.some(needsValue) ? ['paths'] : [];
}

/**
 * ¿Alguna condición del workflow (filtros, si/si no, valor del disparador)
 * mira una entidad distinta de `entity`? Entonces que un registro esté
 * inscripto dice algo de otro registro (su deal, su empresa), que la persona
 * puede no ver: a quien no ve todo no se le muestra esa inscripción. Puro.
 */
export function conditionsReachOtherEntity(
  workflow: { settings?: { filters?: readonly EnrollCondition[] }; actions: Array<{ type: string; config: Record<string, unknown> }> },
  entity: string,
): boolean {
  for (const f of workflow.settings?.filters ?? []) if (f.entity !== entity) return true;
  for (const a of workflow.actions) {
    // W2: una espera por un evento que pasa en otro registro (el email del contacto de un deal).
    if (a.type === 'delay' && delayMode(a.config) === 'event') {
      const on = delayEventEntity(a.config);
      if (on && on !== entity) return true;
      continue;
    }
    if (a.type !== 'branch') continue;
    if (branchMode(a.config) === 'criteria') {
      // Cada camino mira su entidad (sin entidad válida, branchPaths la deja en contacto).
      if (branchPaths(a.config).some((p) => pathConditions(p).conditions.some((c) => c.entity !== entity))) return true;
      continue;
    }
    const e = str(a.config.entity) || 'contact';
    if (e !== entity) return true;
  }
  return false;
}

// ---------- W3: registro por acción ----------

/** Un paso de una inscripción como lo ven owner y admins: qué acción, cómo salió y cuándo. Sin valores. */
export interface ActionLogEntry {
  type: string;
  outcome: 'ok' | 'skipped' | 'failed' | 'waited';
  /** Código de error corto (nunca texto libre: puede traer datos). */
  error?: string;
  /** Rama que tomó un si/si no, o 'path' (un camino, el número en `path`) / 'none' en una rama de varios caminos. */
  branch?: 'yes' | 'no' | 'path' | 'none';
  /** Número (desde 1) del camino que tomó una rama de varios caminos. */
  path?: number;
  /** Minutos de una espera. */
  minutes?: number;
  /** W2: qué esperó (sin la fecha: puede venir de una propiedad). */
  wait?: 'date' | 'weekday' | 'event';
  /** W2: la fecha ya había pasado o el registro no tenía la propiedad: siguió sin esperar. */
  passed?: boolean;
  /** W2: espera por evento: pasó (true) o se venció el tope (false). Sin dato mientras espera. */
  met?: boolean;
  at?: string;
}

const ERROR_CODE_RE = /^[a-z0-9_]{1,40}$/;

/**
 * Registro por acción a partir de los resultados guardados de la corrida.
 * Solo tipo, resultado, código de error, rama y hora: nada de lo que la
 * acción escribió o devolvió (valores, textos de IA, respuestas). Puro.
 */
export function actionLog(results: unknown): ActionLogEntry[] {
  if (!Array.isArray(results)) return [];
  const out: ActionLogEntry[] = [];
  for (const r of results.slice(0, 60)) {
    if (!isObject(r)) continue;
    const type = str(r.type).slice(0, 40);
    if (!/^[a-z_]+$/.test(type)) continue;
    const result = isObject(r.result) ? r.result : {};
    const entry: ActionLogEntry = { type, outcome: 'ok' };
    if (r.ok !== true) {
      entry.outcome = 'failed';
      const code = str(r.error);
      entry.error = ERROR_CODE_RE.test(code) ? code : 'action_error';
    } else if (result.skipped === true) entry.outcome = 'skipped';
    else if (type === 'delay') {
      entry.outcome = 'waited';
      const m = Number(result.minutes);
      if (Number.isFinite(m) && m > 0) entry.minutes = m;
      if (result.wait === 'date' || result.wait === 'weekday' || result.wait === 'event') entry.wait = result.wait;
      if (result.passed === true) entry.passed = true;
      if (typeof result.met === 'boolean') entry.met = result.met;
    }
    if (type === 'branch' && (result.branch === 'yes' || result.branch === 'no' || result.branch === 'none')) entry.branch = result.branch;
    if (type === 'branch' && result.branch === 'path') {
      const n = Number(result.path);
      if (Number.isInteger(n) && n >= 1 && n <= MAX_BRANCH_PATHS) {
        entry.branch = 'path';
        entry.path = n;
      }
    }
    const at = str(r.at);
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(at)) entry.at = at;
    out.push(entry);
  }
  return out;
}

// ---------- W2: esperar hasta una fecha, un día y hora, o un evento ----------

/**
 * Modos de la acción de espera (como los "Delay" de HubSpot):
 * - duration: minutos, horas o días (lo de W1; sin `mode` es este);
 * - date: hasta una fecha (una propiedad de fecha del registro inscripto o
 *   una fecha del calendario), con días antes o después y una hora;
 * - weekday: hasta el próximo de los días de la semana elegidos, a una hora;
 * - event: hasta que pasa un evento en el registro, con un tope de tiempo.
 *   Después, la rama Sí corre si pasó y la rama No si se venció el tope.
 */
export const DELAY_MODES = ['duration', 'date', 'weekday', 'event'] as const;
export type DelayMode = (typeof DELAY_MODES)[number];

/** Una espera hasta una fecha no puede ir más lejos que esto (2 años). */
export const MAX_DATE_WAIT_DAYS = 730;
/** Días antes o después de la fecha, como máximo. */
export const MAX_DATE_OFFSET_DAYS = 365;
/** Tope por defecto de una espera por evento. */
export const DEFAULT_EVENT_TIMEOUT = { amount: 3, unit: 'days' as DelayUnit };

/**
 * Eventos que se pueden esperar y la entidad del registro en el que pasan.
 * Los de email, formulario y reunión pasan en el contacto.
 */
export const WAIT_EVENTS = {
  email_opened: 'contact',
  email_clicked: 'contact',
  email_received: 'contact',
  form_submitted: 'contact',
  meeting_booked: 'contact',
  contact_updated: 'contact',
  company_updated: 'company',
  deal_updated: 'deal',
  deal_stage_changed: 'deal',
  deal_won: 'deal',
  deal_lost: 'deal',
  quote_accepted: 'deal',
} as const satisfies Record<string, ConditionEntity>;
export type WaitEvent = keyof typeof WAIT_EVENTS;

export function isWaitEvent(v: unknown): v is WaitEvent {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(WAIT_EVENTS, v);
}

/**
 * Esperar a que el registro entre en una lista (como "List membership" de las
 * esperas por evento de HubSpot). No está en WAIT_EVENTS porque su entidad la
 * da la lista elegida (config.listId, config.eventEntity), no el evento.
 */
export const LIST_WAIT_EVENT = 'list_joined';
export type DelayEvent = WaitEvent | typeof LIST_WAIT_EVENT;

/** ¿Se puede esperar este evento? Los de WAIT_EVENTS y entrar en una lista. */
export function isDelayEvent(v: unknown): v is DelayEvent {
  return v === LIST_WAIT_EVENT || isWaitEvent(v);
}

/** Entidad del registro de la lista que espera la acción (la de la lista elegida; contacto si falta). */
export type ListWaitEntity = 'contact' | 'company' | 'deal';
export function listWaitEntity(cfg: Record<string, unknown>): ListWaitEntity {
  const e = str(cfg.eventEntity);
  return e === 'company' || e === 'deal' ? e : 'contact';
}

/** Entidad del registro en el que tiene que pasar el evento que espera la acción. */
export function delayEventEntity(cfg: Record<string, unknown>): ConditionEntity | null {
  if (cfg.event === LIST_WAIT_EVENT) return listWaitEntity(cfg);
  return isWaitEvent(cfg.event) ? WAIT_EVENTS[cfg.event] : null;
}

/** Eventos "registro actualizado" que aceptan una propiedad elegida. */
export function waitEventTakesField(event: string): boolean {
  return event === 'contact_updated' || event === 'company_updated' || event === 'deal_updated';
}

export function delayMode(cfg: Record<string, unknown>): DelayMode {
  const m = str(cfg.mode);
  return (DELAY_MODES as readonly string[]).includes(m) ? (m as DelayMode) : 'duration';
}

const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})/;

/** 'HH:MM' válida o la hora por defecto (9:00). */
export function waitTime(v: unknown): string {
  const s = str(v).trim();
  return HHMM_RE.test(s) ? s : '09:00';
}

/** Zona IANA válida o UTC. */
export function waitTimeZone(v: unknown): string {
  const tz = str(v).trim();
  if (!tz || tz.length > 64) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

/** Desfase (minutos) de una zona respecto de UTC en ese instante. */
function tzOffset(timeZone: string, at: Date): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(at);
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? '0');
    const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
    return Math.round((asUtc - at.getTime()) / 60_000);
  } catch {
    return 0;
  }
}

/** Instante de un día (y, m, d en el calendario) a la hora `hhmm` en la zona `tz`. */
export function zonedInstant(y: number, m: number, d: number, hhmm: string, tz: string): Date {
  const [h, mi] = waitTime(hhmm).split(':').map(Number);
  const wall = Date.UTC(y, m - 1, d, h, mi, 0);
  const first = tzOffset(tz, new Date(wall));
  return new Date(wall - tzOffset(tz, new Date(wall - first * 60_000)) * 60_000);
}

/** Día del calendario de un valor de fecha ('YYYY-MM-DD…'), o null. */
export function calendarDay(v: unknown): { y: number; m: number; d: number } | null {
  const match = YMD_RE.exec(str(v).trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return { y, m, d };
}

/** Días de la semana elegidos (1 = lunes … 7 = domingo), sin repetir. */
export function waitWeekdays(v: unknown): number[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 7))].sort();
}

/** Próximo de los días elegidos a la hora `hhmm` en `tz`, estrictamente después de `after`. */
export function nextWeekdayAt(after: Date, days: readonly number[], hhmm: string, tz: string): Date | null {
  if (!days.length) return null;
  const offset = tzOffset(tz, after);
  const local = new Date(after.getTime() + offset * 60_000);
  for (let add = 0; add <= 7; add++) {
    const day = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + add));
    const dow = ((day.getUTCDay() + 6) % 7) + 1;
    if (!days.includes(dow)) continue;
    const at = zonedInstant(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), hhmm, tz);
    if (at.getTime() > after.getTime()) return at;
  }
  return null;
}

/** Qué hace una espera en este momento. */
export type WaitPlan =
  /** Espera hasta `at`. */
  | { kind: 'until'; mode: 'duration' | 'date' | 'weekday'; at: Date; minutes?: number }
  /** Espera el evento hasta `at` (el tope). */
  | { kind: 'event'; at: Date; event: DelayEvent; field: string; list?: { id: string; entity: ListWaitEntity } }
  /** No espera: la fecha ya pasó o el registro no tiene la propiedad (sigue, como en HubSpot). */
  | { kind: 'pass'; reason: 'past' | 'missing' }
  /** Config que no sirve: la acción falla con este código. */
  | { kind: 'invalid'; error: 'invalid_delay' | 'date_too_far' };

function offsetDays(cfg: Record<string, unknown>): number {
  const n = Math.trunc(Number(cfg.offsetDays) || 0);
  const clamped = Math.min(Math.max(Math.abs(n), 0), MAX_DATE_OFFSET_DAYS);
  return str(cfg.offsetDir) === 'before' ? -clamped : clamped;
}

/**
 * Plan de una espera. `record` es la fila del registro inscripto (para una
 * fecha de una de sus propiedades); nunca se mira otro registro. Puro.
 */
export function planWait(cfg: Record<string, unknown>, now: Date, record?: Record<string, unknown> | null): WaitPlan {
  const mode = delayMode(cfg);
  if (mode === 'duration') {
    const minutes = delayMinutes(cfg);
    return minutes === null ? { kind: 'invalid', error: 'invalid_delay' } : { kind: 'until', mode, at: addMinutes(now, minutes), minutes };
  }
  if (mode === 'event') {
    if (!isDelayEvent(cfg.event)) return { kind: 'invalid', error: 'invalid_delay' };
    const minutes = delayMinutes({ amount: cfg.timeoutAmount ?? DEFAULT_EVENT_TIMEOUT.amount, unit: cfg.timeoutUnit ?? DEFAULT_EVENT_TIMEOUT.unit });
    if (minutes === null) return { kind: 'invalid', error: 'invalid_delay' };
    if (cfg.event === LIST_WAIT_EVENT) {
      const id = str(cfg.listId).trim().slice(0, 100);
      if (!id) return { kind: 'invalid', error: 'invalid_delay' };
      return { kind: 'event', at: addMinutes(now, minutes), event: LIST_WAIT_EVENT, field: '', list: { id, entity: listWaitEntity(cfg) } };
    }
    const field = waitEventTakesField(cfg.event) ? str(cfg.eventField).trim().slice(0, 100) : '';
    return { kind: 'event', at: addMinutes(now, minutes), event: cfg.event, field };
  }
  const tz = waitTimeZone(cfg.tz);
  const time = waitTime(cfg.time);
  let at: Date | null;
  if (mode === 'weekday') {
    at = nextWeekdayAt(now, waitWeekdays(cfg.days), time, tz);
    if (!at) return { kind: 'invalid', error: 'invalid_delay' };
  } else {
    const fromProperty = str(cfg.dateSource) !== 'calendar';
    const field = str(cfg.field).trim();
    if (fromProperty && !field) return { kind: 'invalid', error: 'invalid_delay' };
    const day = calendarDay(fromProperty ? (record ? rowValue(record, field) : undefined) : cfg.date);
    if (!day) return fromProperty ? { kind: 'pass', reason: 'missing' } : { kind: 'invalid', error: 'invalid_delay' };
    const shifted = new Date(Date.UTC(day.y, day.m - 1, day.d + offsetDays(cfg)));
    at = zonedInstant(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate(), time, tz);
  }
  if (at.getTime() <= now.getTime()) return { kind: 'pass', reason: 'past' };
  if (at.getTime() - now.getTime() > MAX_DATE_WAIT_DAYS * 24 * 60 * 60_000) return { kind: 'invalid', error: 'date_too_far' };
  return { kind: 'until', mode, at };
}

/** ¿La config de la espera está completa? Lista de claves que faltan (para el editor y el servidor). */
export function delayMissing(cfg: Record<string, unknown>): string[] {
  const mode = delayMode(cfg);
  if (mode === 'duration') return delayMinutes(cfg) === null ? ['amount'] : [];
  if (mode === 'event') {
    const out: string[] = [];
    if (!isDelayEvent(cfg.event)) out.push('event');
    else if (cfg.event === LIST_WAIT_EVENT && !str(cfg.listId).trim()) out.push('listId');
    if (delayMinutes({ amount: cfg.timeoutAmount ?? DEFAULT_EVENT_TIMEOUT.amount, unit: cfg.timeoutUnit ?? DEFAULT_EVENT_TIMEOUT.unit }) === null) out.push('timeoutAmount');
    return out;
  }
  if (mode === 'weekday') return waitWeekdays(cfg.days).length ? [] : ['days'];
  if (str(cfg.dateSource) === 'calendar') return calendarDay(cfg.date) ? [] : ['date'];
  return str(cfg.field).trim() ? [] : ['field'];
}

/** Clave de la espera por evento (columna wait_key): evento + registro en el que tiene que pasar. */
export function waitKey(event: string, entity: string, id: string): string {
  return `${event}:${entity}:${id}`;
}

/**
 * ¿El evento cumple la espera? Mismo tipo y, para "registro actualizado" con
 * una propiedad, que esa propiedad esté entre las que cambiaron. Sin
 * propiedad, cuenta cualquier cambio menos los de campos ocultos para alguien
 * del workspace (`hiddenCustom`): un miembro no puede deducir por el
 * historial que cambió un campo que no ve. Puro.
 */
export function waitEventMatches(
  wait: { event: string; field?: string },
  event: { type: string; payload?: Record<string, unknown> },
  hiddenCustom: ReadonlySet<string> = new Set(),
): boolean {
  if (wait.event !== event.type) return false;
  if (!waitEventTakesField(wait.event)) return true;
  if (wait.field) return propertyChangeMatches({ field: wait.field }, event.payload);
  const changed = Array.isArray(event.payload?.changed) ? (event.payload!.changed as unknown[]).map(str) : [];
  return changed.some((f) => !(f.startsWith('custom.') && hiddenCustom.has(f.slice(7))));
}
