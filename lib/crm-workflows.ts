/**
 * CRM Workflows — motor de automatizaciones con triggers y acciones.
 * Server-only.
 */
import { localized } from './notification-copy';
import { updateLead, LEAD_SOURCES, type LeadInput } from './crm-leads';
import { createTicket, updateTicket, CRM_TICKET_PRIORITIES, CRM_TICKET_SOURCES, type CrmTicketPriority, type CrmTicketSource, type TicketInput } from './crm-tickets';
import { CrmRefError } from './crm-refs';
import { createRecordFromWorkflow } from './crm-workflow-create-record';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createNotification } from './notifications';
import { safeFetch } from './safe-fetch';
import { sendEmail } from './email';
import { crossesThreshold } from './crm-scoring-schema';
import { randomBytes } from 'node:crypto';
import { open, seal } from './secret-box';
import { signPayload } from './webhooks';
import { normalizeRole, roleAtLeast, type TeamRole } from './teams';
import { ownerScopeFor, canSeeEntity, canSeeOwnedRow, canSeeOwner, type OwnerScope } from './crm-visibility';
import { hiddenFieldSets, hiddenFieldsFor, isUnrestricted, redactCustomJson, type FieldViewer } from './crm-field-perms';
import { visibleRecordIds } from './crm-record-scope';
import { editedProperties, logWorkflowEdit, recordBeforeEdit } from './crm-audit';
import {
  BACKFILL_BATCH,
  BRANCH_OPS,
  NO_PATH,
  CRITERIA_ENTITIES,
  CRITERIA_TRIGGER,
  MAX_BACKFILL_ENROLL,
  MAX_BACKFILL_SCAN,
  MAX_ENROLLMENTS_PER_DAY,
  MAX_RUN_STEPS,
  STUCK_RUN_MINUTES,
  actionLog,
  addMinutes,
  branchMode,
  branchPaths,
  isPathsBranch,
  pickCriteriaPath,
  pathConditions,
  parseBranchTaken,
  pickBranchPath,
  whenAllows,
  type BranchTaken,
  compareCondition,
  conditionsReachOtherEntity,
  associationChanged,
  criteriaChanged,
  criteriaEntity,
  relatedCriteriaChanged,
  MAX_RELATED_RECHECK,
  RELATED_RECHECK,
  matchesFilterGroups,
  matchesFilterGroupsSync,
  criteriaEventTypes,
  dbTime,
  eventChangedFields,
  fieldColumn,
  planWait,
  waitEventMatches,
  waitKey,
  WAIT_EVENTS,
  LIST_WAIT_EVENT,
  type DelayEvent,
  type WaitEvent,
  parseWorkflowSettings,
  pickRotation,
  propertyChangeMatches,
  rowValue,
  safeWebhookHeaders,
  triggerValueCondition,
  webhookBody,
  workflowUsesHiddenField,
  CONDITION_ENTITIES,
  LIST_CHANGED,
  LIST_FIELD,
  ACTIVITY_FIELD,
  isActivityCondition,
  parseActivityValue,
  type ActivityCriteriaType,
  isListCondition,
  listEntityFor,
  memberListIds,
  type ActionLogEntry,
  type ConditionEntity,
  type CriteriaEntity,
  type EnrollCondition,
  type WorkflowSettings,
} from './crm-workflow-rules';
import {
  createActivity,
  createDeal,
  addListMembers,
  recordInList,
  staticListEntity,
  removeListMember,
  updateContact,
  updateCompany,
  updateDeal,
  type ActivityType,
} from './crm';
import {
  ensureMigrated,
  getClient,
  getDb,
  txDb,
  type CrmWorkflowRow,
  type CrmWorkflowTriggerRow,
  type CrmWorkflowActionRow,
  type CrmWorkflowRunRow as BaseWorkflowRunRow,
  type CrmEmailRow,
  type Db,
} from './db';

// ---------- Tipos públicos ----------

/** Una inscripción (fila de crm_workflow_runs), con lo que suma W3: sacada a mano y por quién. */
export type CrmWorkflowRunRow = Omit<BaseWorkflowRunRow, 'status'> & {
  status: BaseWorkflowRunRow['status'] | 'unenrolled';
  unenrolled_by?: string | null;
  /**
   * W2: al inscribirse, ¿los criterios, las ramas o las esperas del workflow
   * miraban otro registro? Se guarda en ese momento: si después cambian los
   * criterios, las inscripciones viejas siguen ocultas para quien no ve todo.
   * NULL (inscripciones de antes de W2): se trata como 1.
   */
  reaches_other?: number | null;
  /** W2: espera por evento: evento y registro (waitKey). NULL si no espera un evento. */
  wait_key?: string | null;
};

export const TRIGGER_TYPES = [
  'contact_created',
  'contact_updated',
  'company_created',
  'company_updated',
  'deal_created',
  'deal_updated',
  'deal_stage_changed',
  'deal_won',
  'deal_lost',
  'task_due',
  'email_received',
  'email_opened',
  'email_clicked',
  'meeting_booked',
  'quote_accepted',
  'form_submitted',
  'score_changed',
  'manual',
  // W3: el registro cumple los criterios (los filtros de inscripción), revisados al crearse o cambiar.
  'criteria_met',
  // Workflows de tickets: creado, propiedad cambiada, etapa cambiada y cerrado.
  'ticket_created',
  'ticket_updated',
  'ticket_stage_changed',
  'ticket_closed',
  // Workflows de leads: creado, propiedad cambiada, etapa cambiada, calificado y descalificado.
  'lead_created',
  'lead_updated',
  'lead_stage_changed',
  'lead_qualified',
  'lead_disqualified',
] as const;
export type TriggerType = (typeof TRIGGER_TYPES)[number];

export const ACTION_TYPES = [
  'send_email',
  'create_task',
  'create_activity',
  'update_field',
  'add_to_list',
  'webhook',
  'notify_user',
  'enroll_in_sequence',
  'run_flow',
  'branch',
  'ai_step',
  'delay',
  'rotate_owner',
  'create_deal',
  'remove_from_list',
  'copy_property',
  'create_ticket',
  'create_record',
] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

/** Disparadores "registro actualizado": aceptan una propiedad (y un valor) en la config. */
export const PROPERTY_TRIGGERS: readonly TriggerType[] = ['contact_updated', 'company_updated', 'deal_updated', 'ticket_updated', 'lead_updated'];

export interface WorkflowTriggerInput {
  id?: string;
  type: TriggerType;
  config?: Record<string, unknown>;
  position?: number;
}

export interface WorkflowActionInput {
  id?: string;
  type: ActionType;
  config?: Record<string, unknown>;
  position?: number;
}

export interface WorkflowInput {
  name: string;
  enabled?: boolean;
  triggers: WorkflowTriggerInput[];
  actions: WorkflowActionInput[];
  settings?: Partial<WorkflowSettings>;
}

export interface WorkflowTrigger {
  id: string;
  type: TriggerType;
  config: Record<string, unknown>;
  position: number;
}

export interface WorkflowAction {
  id: string;
  type: ActionType;
  config: Record<string, unknown>;
  position: number;
}

export interface Workflow {
  id: string;
  user_id: string;
  name: string;
  enabled: boolean;
  created_at: string;
  updated_at: string;
  settings: WorkflowSettings;
  triggers: WorkflowTrigger[];
  actions: WorkflowAction[];
}

export interface WorkflowEvent {
  type: TriggerType;
  entity: 'contact' | 'company' | 'deal' | 'task' | 'email' | OwnedEntity;
  entityId: string;
  payload?: Record<string, unknown>;
}

/**
 * Objetos con workflows propios fuera de contactos, empresas y deals: el
 * ticket y el lead inscriptos. Se ven por su owner (canSeeOwnedRow).
 */
export type OwnedEntity = 'ticket' | 'lead';
const OWNED_TABLE: Record<OwnedEntity, 'crm_tickets' | 'crm_leads'> = { ticket: 'crm_tickets', lead: 'crm_leads' };
const OWNED_HREF: Record<OwnedEntity, string> = { ticket: 'tickets', lead: 'leads' };
function isOwnedEntity(e: string): e is OwnedEntity {
  return e === 'ticket' || e === 'lead';
}

// ---------- Helpers ----------

function now(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

function parseJsonObject(json: string | null): Record<string, unknown> {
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

function safeString(v: unknown): string {
  if (v === null || v === undefined) return '';
  return String(v);
}

function isObjectRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function toDbBool(v: boolean): 0 | 1 {
  return v ? 1 : 0;
}

/**
 * Fila → Workflow con las columnas una por una: el secreto del webhook y el
 * cursor de rotación nunca salen (antes se copiaba la fila entera).
 */
function rowToWorkflow(row: CrmWorkflowRow): Workflow {
  return {
    id: row.id,
    user_id: row.user_id,
    name: row.name,
    enabled: row.enabled === 1,
    created_at: row.created_at,
    updated_at: row.updated_at,
    settings: parseWorkflowSettings(row.settings ?? '{}'),
    triggers: [],
    actions: [],
  };
}

/** Ajustes a guardar: lo que vino encima de lo que había (o de los de un workflow nuevo). */
function settingsJson(base: WorkflowSettings, patch: Partial<WorkflowSettings> | undefined): string {
  const merged = parseWorkflowSettings({ ...base, ...(patch ?? {}) });
  return JSON.stringify(merged);
}

/** Posiciones 0..n-1 en el orden pedido: la espera reanuda por posición y no puede haber repetidas. */
function ordered<T extends { position?: number }>(items: T[]): T[] {
  return items
    .map((x, i) => ({ x, k: x.position ?? i, i }))
    .sort((a, b) => a.k - b.k || a.i - b.i)
    .map(({ x }) => x);
}

// ---------- Data layer ----------

export async function listWorkflows(userId: string): Promise<Workflow[]> {
  const db = getDb();
  const rows = (await db
    .prepare('SELECT * FROM crm_workflows WHERE user_id = ? ORDER BY updated_at DESC')
    .all(userId)) as CrmWorkflowRow[];

  const triggerRows = (await db
    .prepare(
      `SELECT * FROM crm_workflow_triggers
       WHERE workflow_id IN (SELECT id FROM crm_workflows WHERE user_id = ?)
       ORDER BY workflow_id, position ASC`,
    )
    .all(userId)) as CrmWorkflowTriggerRow[];

  const actionRows = (await db
    .prepare(
      `SELECT * FROM crm_workflow_actions
       WHERE workflow_id IN (SELECT id FROM crm_workflows WHERE user_id = ?)
       ORDER BY workflow_id, position ASC`,
    )
    .all(userId)) as CrmWorkflowActionRow[];

  const triggersByWorkflow = new Map<string, WorkflowTrigger[]>();
  const actionsByWorkflow = new Map<string, WorkflowAction[]>();

  for (const t of triggerRows) {
    const list = triggersByWorkflow.get(t.workflow_id) ?? [];
    list.push({ id: t.id, type: t.type as TriggerType, config: parseJsonObject(t.config), position: t.position });
    triggersByWorkflow.set(t.workflow_id, list);
  }
  for (const a of actionRows) {
    const list = actionsByWorkflow.get(a.workflow_id) ?? [];
    list.push({ id: a.id, type: a.type as ActionType, config: parseJsonObject(a.config), position: a.position });
    actionsByWorkflow.set(a.workflow_id, list);
  }

  return rows.map((row) => ({
    ...rowToWorkflow(row),
    triggers: triggersByWorkflow.get(row.id) ?? [],
    actions: actionsByWorkflow.get(row.id) ?? [],
  }));
}

export async function getWorkflow(userId: string, id: string): Promise<Workflow | null> {
  const db = getDb();
  const row = (await db
    .prepare('SELECT * FROM crm_workflows WHERE id = ? AND user_id = ?')
    .get(id, userId)) as CrmWorkflowRow | undefined;
  if (!row) return null;

  const triggerRows = (await db
    .prepare('SELECT * FROM crm_workflow_triggers WHERE workflow_id = ? ORDER BY position ASC')
    .all(id)) as CrmWorkflowTriggerRow[];
  const actionRows = (await db
    .prepare('SELECT * FROM crm_workflow_actions WHERE workflow_id = ? ORDER BY position ASC')
    .all(id)) as CrmWorkflowActionRow[];

  return {
    ...rowToWorkflow(row),
    triggers: triggerRows.map((t) => ({
      id: t.id,
      type: t.type as TriggerType,
      config: parseJsonObject(t.config),
      position: t.position,
    })),
    actions: actionRows.map((a) => ({
      id: a.id,
      type: a.type as ActionType,
      config: parseJsonObject(a.config),
      position: a.position,
    })),
  };
}

export async function createWorkflow(userId: string, data: WorkflowInput, actorId?: string): Promise<Workflow> {
  const db = getDb();
  const id = crypto.randomUUID();
  const ts = now();
  await ensureMigrated();
  const tx = await getClient().transaction();
  const tdb = txDb(tx);
  try {
    await tdb
      .prepare(
        'INSERT INTO crm_workflows (id, user_id, name, enabled, settings, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(id, userId, data.name, toDbBool(data.enabled ?? true), settingsJson(parseWorkflowSettings({}), data.settings), ts, ts);

    const insTrigger = tdb.prepare(
      'INSERT INTO crm_workflow_triggers (id, workflow_id, type, config, position) VALUES (?, ?, ?, ?, ?)',
    );
    for (const [i, t] of ordered(data.triggers).entries()) {
      await insTrigger.run(
        crypto.randomUUID(),
        id,
        t.type,
        JSON.stringify(t.config ?? {}),
        i,
      );
    }

    const insAction = tdb.prepare(
      'INSERT INTO crm_workflow_actions (id, workflow_id, type, config, position) VALUES (?, ?, ?, ?, ?)',
    );
    for (const [i, a] of ordered(data.actions).entries()) {
      await insAction.run(
        crypto.randomUUID(),
        id,
        a.type,
        JSON.stringify(a.config ?? {}),
        i,
      );
    }
    await tx.commit();
  } catch (e) {
    await tx.rollback();
    throw e;
  }
  if (actorId) {
    // Autores (130): sirven para pausar sus workflows con webhooks si sale del workspace.
    await getDb().prepare('UPDATE crm_workflows SET created_by = ?, updated_by = ? WHERE id = ?').run(actorId, actorId, id).catch(() => undefined);
  }
  return (await getWorkflow(userId, id))!;
}

export async function updateWorkflow(
  userId: string,
  id: string,
  data: Partial<WorkflowInput>,
  actorId?: string,
): Promise<Workflow | null> {
  const db = getDb();
  const existing = (await db
    .prepare('SELECT id, settings FROM crm_workflows WHERE id = ? AND user_id = ?')
    .get(id, userId)) as { id: string; settings: string | null } | undefined;
  if (!existing) return null;

  await ensureMigrated();
  const tx = await getClient().transaction();
  const tdb = txDb(tx);
  try {
    if (data.name !== undefined || data.enabled !== undefined || data.settings !== undefined) {
      const sets: Array<[string, string | number]> = [];
      if (data.name !== undefined) sets.push(['name', data.name]);
      if (data.enabled !== undefined) sets.push(['enabled', toDbBool(data.enabled)]);
      if (data.settings !== undefined) sets.push(['settings', settingsJson(parseWorkflowSettings(existing.settings ?? '{}'), data.settings)]);
      sets.push(['updated_at', now()]);
      await tdb
        .prepare(`UPDATE crm_workflows SET ${sets.map(([c]) => `${c} = ?`).join(', ')} WHERE id = ?`)
        .run(...sets.map(([, v]) => v), id);
    }

    if (data.triggers) {
      await tdb.prepare('DELETE FROM crm_workflow_triggers WHERE workflow_id = ?').run(id);
      const insTrigger = tdb.prepare(
        'INSERT INTO crm_workflow_triggers (id, workflow_id, type, config, position) VALUES (?, ?, ?, ?, ?)',
      );
      for (const [i, t] of ordered(data.triggers).entries()) {
        await insTrigger.run(
          crypto.randomUUID(),
          id,
          t.type,
          JSON.stringify(t.config ?? {}),
          i,
        );
      }
    }

    if (data.actions) {
      // Las esperas retoman por posición: si la lista de acciones cambia, las
      // inscripciones que esperan seguirían en otra acción (o en otra rama).
      // Se cierran; guardar sin cambios (el editor manda todo) no las toca.
      const before = (await tdb
        .prepare('SELECT type, config FROM crm_workflow_actions WHERE workflow_id = ? ORDER BY position ASC')
        .all(id)) as Array<{ type: string; config: string }>;
      const sig = (list: Array<{ type: string; config: unknown }>) =>
        JSON.stringify(list.map((a) => [a.type, typeof a.config === 'string' ? parseJsonObject(a.config) : a.config ?? {}]));
      if (sig(before) !== sig(ordered(data.actions).map((a) => ({ type: a.type, config: a.config ?? {} })))) {
        await tdb
          .prepare(
            `UPDATE crm_workflow_runs SET status = 'failed', finished_at = ?, resume_at = NULL, next_position = NULL, state = '{}'
             WHERE workflow_id = ? AND status = 'waiting'`,
          )
          .run(now(), id);
      }
      await tdb.prepare('DELETE FROM crm_workflow_actions WHERE workflow_id = ?').run(id);
      const insAction = tdb.prepare(
        'INSERT INTO crm_workflow_actions (id, workflow_id, type, config, position) VALUES (?, ?, ?, ?, ?)',
      );
      for (const [i, a] of ordered(data.actions).entries()) {
        await insAction.run(
          crypto.randomUUID(),
          id,
          a.type,
          JSON.stringify(a.config ?? {}),
          i,
        );
      }
    }
    await tx.commit();
  } catch (e) {
    await tx.rollback();
    throw e;
  }
  if (actorId) {
    // Autores (130): sirven para pausar sus workflows con webhooks si sale del workspace.
    await getDb().prepare('UPDATE crm_workflows SET updated_by = ?, created_by = COALESCE(created_by, ?) WHERE id = ?').run(actorId, actorId, id).catch(() => undefined);
  }
  return getWorkflow(userId, id);
}

export async function deleteWorkflow(userId: string, id: string): Promise<boolean> {
  return (
    (await getDb().prepare('DELETE FROM crm_workflows WHERE id = ? AND user_id = ?').run(id, userId))
      .changes > 0
  );
}

export async function toggleWorkflow(
  userId: string,
  id: string,
  enabled: boolean,
): Promise<Workflow | null> {
  const db = getDb();
  const existing = (await db
    .prepare('SELECT id FROM crm_workflows WHERE id = ? AND user_id = ?')
    .get(id, userId)) as { id: string } | undefined;
  if (!existing) return null;
  await db
    .prepare('UPDATE crm_workflows SET enabled = ?, updated_at = ? WHERE id = ?')
    .run(toDbBool(enabled), now(), id);
  return getWorkflow(userId, id);
}

export async function listWorkflowRuns(
  userId: string,
  workflowId?: string,
  limit = 50,
): Promise<CrmWorkflowRunRow[]> {
  const db = getDb();
  const where = workflowId ? 'WHERE r.user_id = ? AND r.workflow_id = ?' : 'WHERE r.user_id = ?';
  const args: Array<string | number> = workflowId ? [userId, workflowId] : [userId];
  return (await db
    .prepare(
      `SELECT r.* FROM crm_workflow_runs r
       ${where}
       ORDER BY r.started_at DESC, r.rowid DESC
       LIMIT ?`,
    )
    .all(...args, Math.min(Math.max(limit, 1), 200))) as CrmWorkflowRunRow[];
}

// ---------- Historial de inscripciones (lo que ve cada persona) ----------

type RecordEntity = 'contact' | 'company' | 'deal';
const RECORD_TABLE: Record<RecordEntity, 'crm_contacts' | 'crm_companies' | 'crm_deals'> = {
  contact: 'crm_contacts',
  company: 'crm_companies',
  deal: 'crm_deals',
};

function isRecordEntity(v: string): v is RecordEntity {
  return v === 'contact' || v === 'company' || v === 'deal';
}

/** Una inscripción como la ve la UI: sin la salida de las acciones (valores, textos de IA, respuestas). */
export interface WorkflowRunView {
  id: string;
  status: CrmWorkflowRunRow['status'];
  started_at: string;
  finished_at: string | null;
  resume_at: string | null;
  ok: number;
  total: number;
  record: { entity: RecordEntity | OwnedEntity; id: string; label: string } | null;
  /** Registro por acción: solo para owner y admins (W3). Sin valores ni salida. */
  log?: ActionLogEntry[];
  /** Quién la sacó a mano (solo owner y admins). */
  unenrolledBy?: string | null;
}

function runCounts(output: string | null): { ok: number; total: number } {
  try {
    const parsed = JSON.parse(output || '{}') as { results?: Array<{ ok?: boolean }> };
    const results = Array.isArray(parsed.results) ? parsed.results : [];
    return { ok: results.filter((r) => r.ok).length, total: results.length };
  } catch {
    return { ok: 0, total: 0 };
  }
}

async function recordLabels(workspaceId: string, entity: RecordEntity, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const ph = ids.map(() => '?').join(',');
  const sql =
    entity === 'contact'
      ? `SELECT id, COALESCE(NULLIF(trim(first_name || ' ' || last_name), ''), email) AS label FROM crm_contacts WHERE user_id = ? AND id IN (${ph})`
      : `SELECT id, name AS label FROM ${RECORD_TABLE[entity]} WHERE user_id = ? AND id IN (${ph})`;
  const rows = (await getDb().prepare(sql).all(workspaceId, ...ids)) as Array<{ id: string; label: string | null }>;
  for (const r of rows) out.set(r.id, r.label ?? '');
  return out;
}

/**
 * Inscripciones de un workflow para la página del workflow. Con `scope`
 * (un miembro que no ve todo) solo salen las de registros que esa persona
 * ve, más las corridas manuales sin registro: nada de tareas o emails de
 * otros. Nunca sale la salida de las acciones.
 */
export async function listWorkflowRunViews(
  workspaceId: string,
  workflowId: string,
  scope: OwnerScope | undefined,
  limit = 20,
  /** Con el registro por acción (owner y admins: quien llama lo comprueba). */
  opts: { log?: boolean } = {},
): Promise<WorkflowRunView[]> {
  const rows = await listWorkflowRuns(workspaceId, workflowId, scope ? 200 : limit);
  // Criterios o ramas sobre otro registro: a quien no ve todo no se le muestra la inscripción (W3).
  const wf = scope ? await getWorkflow(workspaceId, workflowId) : null;
  const log = !!opts.log && !scope;
  const people = log ? await personLabels(rows.map((r) => r.unenrolled_by ?? '').filter(Boolean)) : new Map<string, string>();
  const byEntity: Record<RecordEntity, string[]> = { contact: [], company: [], deal: [] };
  for (const r of rows) if (isRecordEntity(r.trigger_entity) && r.trigger_entity_id) byEntity[r.trigger_entity].push(r.trigger_entity_id);
  const visible: Record<RecordEntity, Set<string>> = { contact: new Set(), company: new Set(), deal: new Set() };
  const labels: Record<RecordEntity, Map<string, string>> = { contact: new Map(), company: new Map(), deal: new Map() };
  for (const e of ['contact', 'company', 'deal'] as const) {
    visible[e] = await visibleRecordIds(workspaceId, RECORD_TABLE[e], byEntity[e], scope);
    labels[e] = await recordLabels(workspaceId, e, [...visible[e]]);
  }
  // Workflows de tickets y de leads: el registro inscripto, si la persona lo ve (por su owner, como su lista).
  const owned: Record<OwnedEntity, Map<string, string>> = { ticket: new Map(), lead: new Map() };
  for (const e of ['ticket', 'lead'] as const) {
    owned[e] = await visibleOwnedLabels(
      workspaceId,
      e,
      rows.filter((r) => r.trigger_entity === e && r.trigger_entity_id).map((r) => r.trigger_entity_id),
      scope,
    );
  }
  const out: WorkflowRunView[] = [];
  for (const r of rows) {
    const entity = r.trigger_entity;
    const ownedEntity = isOwnedEntity(entity) && !!r.trigger_entity_id ? entity : null;
    const hasRecord = (isRecordEntity(entity) || !!ownedEntity) && !!r.trigger_entity_id;
    const seen = ownedEntity ? owned[ownedEntity].has(r.trigger_entity_id) : hasRecord && visible[entity as RecordEntity].has(r.trigger_entity_id);
    // Sin registro visible: un miembro con alcance no ve la corrida (salvo una manual, que no tiene registro).
    if (scope && !seen && r.trigger_entity_id) continue;
    // Con el flag guardado al inscribirse (W2): cambiar los criterios después no destapa inscripciones viejas.
    if (scope && r.trigger_entity_id && (!wf || r.reaches_other !== 0 || conditionsReachOtherEntity(wf, entity))) continue;
    const view: WorkflowRunView = {
      id: r.id,
      status: r.status,
      started_at: r.started_at,
      finished_at: r.finished_at,
      // Una espera hasta una fecha de un campo propio: la hora la revela, solo para owner y admins (W2).
      resume_at: r.status === 'waiting' && (log || !waitsOnField(r.state)) ? r.resume_at ?? null : null,
      ...runCounts(r.output),
      record: seen
        ? {
            entity: ownedEntity ?? (entity as RecordEntity),
            id: r.trigger_entity_id,
            label: (ownedEntity ? owned[ownedEntity].get(r.trigger_entity_id) : labels[entity as RecordEntity].get(r.trigger_entity_id)) ?? '',
          }
        : null,
    };
    if (log) {
      view.log = actionLog(parseJsonObject(r.output).results);
      view.unenrolledBy = r.unenrolled_by ? people.get(r.unenrolled_by) ?? '' : null;
    }
    out.push(view);
    if (out.length >= limit) break;
  }
  return out;
}

/** Nombre de los tickets o leads que la persona ve (por su owner; sin alcance, todos los del workspace). */
async function visibleOwnedLabels(workspaceId: string, entity: OwnedEntity, ids: string[], scope: OwnerScope | undefined): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = [...new Set(ids)];
  if (!unique.length) return out;
  const rows = (await getDb()
    .prepare(`SELECT id, name, owner_id FROM ${OWNED_TABLE[entity]} WHERE user_id = ? AND id IN (${unique.map(() => '?').join(',')})`)
    .all(workspaceId, ...unique)) as Array<{ id: string; name: string; owner_id: string | null }>;
  for (const r of rows) if (canSeeOwner(scope, r.owner_id, workspaceId)) out.set(r.id, r.name);
  return out;
}

/** ¿La inscripción espera hasta una fecha que sale de un campo propio del registro? (W2) */
function waitsOnField(state: string | null | undefined): boolean {
  return parseJsonObject(state ?? null).waitFromField === true;
}

/** Nombre (o email) de personas, para "la sacó X" en el registro por acción. */
async function personLabels(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = [...new Set(ids)];
  if (!unique.length) return out;
  const rows = (await getDb()
    .prepare(`SELECT id, COALESCE(NULLIF(trim(name), ''), email) AS label FROM users WHERE id IN (${unique.map(() => '?').join(',')})`)
    .all(...unique)) as Array<{ id: string; label: string | null }>;
  for (const r of rows) out.set(r.id, r.label ?? '');
  return out;
}

/**
 * Saca a mano un registro de un workflow (como "Unenroll" de HubSpot): la
 * inscripción que espera o corre termina como 'unenrolled' y no corre nada
 * más (el runner lo revisa antes de cada acción). Compare-and-set: si ya
 * terminó, no cambia nada. Quien llama comprueba que es owner o admin. Sin
 * reinscripción, el registro no vuelve a entrar.
 */
export async function unenrollRun(workspaceId: string, workflowId: string, runId: string, actorId: string): Promise<boolean> {
  const res = await getDb()
    .prepare(
      `UPDATE crm_workflow_runs SET status = 'unenrolled', finished_at = ?, resume_at = NULL, next_position = NULL, state = '{}', unenrolled_by = ?
       WHERE id = ? AND workflow_id = ? AND user_id = ? AND status IN ('waiting', 'running', 'pending')`,
    )
    .run(now(), actorId, runId, workflowId, workspaceId);
  return res.changes > 0;
}

/** Tabla de los registros de una entidad con criterios (contactos, empresas, deals, tickets y leads). */
function criteriaTable(entity: CriteriaEntity): string {
  return isOwnedEntity(entity) ? OWNED_TABLE[entity] : RECORD_TABLE[entity];
}

/** Entidades de los disparadores "cumple los criterios" del workflow (en orden). */
export function criteriaTriggerEntities(workflow: Pick<Workflow, 'triggers'>): CriteriaEntity[] {
  return [...new Set(workflow.triggers.filter((x) => x.type === CRITERIA_TRIGGER).map((x) => criteriaEntity(x.config)))];
}

/** Por dónde sigue una pasada que se cortó en un tope: entidad y el último registro revisado. */
export interface BackfillCursor {
  entity: CriteriaEntity;
  createdAt: string;
  id: string;
}

export interface BackfillResult {
  /** Registros revisados. */
  checked: number;
  /** Inscriptos ahora (entran por el cron de cada minuto, de a tandas). */
  enrolled: number;
  /** Se cortó en un tope (revisados o inscriptos): quedan registros sin revisar. */
  capped: boolean;
  /** Para seguir con los registros siguientes (solo si `capped`). */
  next?: BackfillCursor;
  /** El workspace ya tiene MAX_BACKFILL_ENROLL inscripciones de estas pasadas esperando turno: no se agregan más. */
  busy?: boolean;
}

/**
 * "Inscribir los registros que ya cumplen los criterios" (como la pregunta de
 * HubSpot al prender un workflow). Revisa hasta MAX_BACKFILL_SCAN registros
 * (de cada entidad de sus disparadores por criterios, desde `after`),
 * inscribe hasta MAX_BACKFILL_ENROLL y los deja esperando para que el cron
 * de cada minuto los corra de a BACKFILL_BATCH (la pasada no corre acciones).
 * Si se corta en un tope devuelve `next` para seguir con los siguientes.
 * Nunca inscribe un registro que ya estuvo en el workflow, aunque tenga
 * reinscripción: repetir la pasada no duplica nada. Un workspace nunca tiene
 * más de MAX_BACKFILL_ENROLL de estas inscripciones esperando su primer
 * turno, así no tapa la cola del cron para los demás. Quien llama comprueba
 * que es owner o admin.
 */
export async function enrollExistingRecords(
  workspaceId: string,
  workflowId: string,
  after?: BackfillCursor,
): Promise<BackfillResult | null> {
  const workflow = await getWorkflow(workspaceId, workflowId);
  if (!workflow) return null;
  let entities = criteriaTriggerEntities(workflow);
  const filters = workflow.settings.filters;
  if (!entities.length || !filters.length || !workflow.enabled) return { checked: 0, enrolled: 0, capped: false };
  const db = getDb();
  // Inscripciones de pasadas anteriores que todavía no arrancaron, en todo el workspace.
  const queued = (await db
    .prepare(
      `SELECT COUNT(*) AS n FROM crm_workflow_runs WHERE user_id = ? AND status = 'waiting' AND trigger_type = ? AND steps = 0`,
    )
    .get(workspaceId, CRITERIA_TRIGGER)) as { n: number };
  const room = MAX_BACKFILL_ENROLL - Number(queued?.n ?? 0);
  if (room <= 0) return { checked: 0, enrolled: 0, capped: true, busy: true, ...(after ? { next: after } : {}) };
  if (after) {
    const at = entities.indexOf(after.entity);
    if (at < 0) return { checked: 0, enrolled: 0, capped: false };
    entities = entities.slice(at);
  }
  const start = new Date();
  let enrolled = 0;
  let checked = 0;
  let lastCursor: BackfillCursor | null = null;
  for (const [n, entity] of entities.entries()) {
    const cursor = n === 0 && after ? after : null;
    const rows = (await db
      .prepare(
        `SELECT * FROM ${criteriaTable(entity)} t WHERE t.user_id = ?
           ${cursor ? 'AND (t.created_at < ? OR (t.created_at = ? AND t.id > ?))' : ''}
           AND NOT EXISTS (SELECT 1 FROM crm_workflow_runs r WHERE r.workflow_id = ? AND r.trigger_entity = ? AND r.trigger_entity_id = t.id)
         ORDER BY t.created_at DESC, t.id ASC LIMIT ?`,
      )
      .all(
        workspaceId,
        ...(cursor ? [cursor.createdAt, cursor.createdAt, cursor.id] : []),
        workflowId,
        entity,
        MAX_BACKFILL_SCAN - checked + 1,
      )) as Array<Record<string, unknown> & { id: string; created_at: string }>;
    // Las de otra entidad, las de pertenencia a lista y las de actividad se revisan con la base, después del filtro en memoria.
    const other = filters.some((f) => f.entity !== entity || isListCondition(f) || isActivityCondition(f));
    for (const row of rows) {
      if (checked >= MAX_BACKFILL_SCAN || enrolled >= Math.min(MAX_BACKFILL_ENROLL, room)) {
        // Sigue desde el registro anterior (este todavía no se revisó).
        return { checked, enrolled, capped: true, next: lastCursor ?? { entity, createdAt: row.created_at, id: '' } };
      }
      checked++;
      lastCursor = { entity, createdAt: row.created_at, id: row.id };
      // Las condiciones de la propia entidad, en memoria (alcanza con un grupo); las de otra (la empresa
      // del contacto), con el contexto.
      if (
        !matchesFilterGroupsSync(
          filters,
          (f) => f.entity !== entity || isListCondition(f) || isActivityCondition(f) || compareCondition(rowValue(row, f.field), f.op, f.value),
        )
      ) {
        continue;
      }
      const event: WorkflowEvent = { type: CRITERIA_TRIGGER, entity, entityId: row.id, payload: { existing: true } };
      if (other && !(await meetsConditions(workspaceId, filters, event, await loadContext(workspaceId, event)))) continue;
      const state: RunState = { event, branch: null, results: [], chain: { depth: 1, seen: [workflowId] } };
      // De a BACKFILL_BATCH por minuto, así una pasada grande no llena el cron de una vez.
      const resumeAt = dbTime(addMinutes(start, Math.floor(enrolled / BACKFILL_BATCH)));
      const res = await db
        .prepare(
          `INSERT INTO crm_workflow_runs
           (id, workflow_id, user_id, trigger_entity, trigger_entity_id, trigger_type, status, output, started_at, resume_at, next_position, state, steps, reaches_other)
           SELECT ?, ?, ?, ?, ?, ?, 'waiting', '{}', ?, ?, 0, ?, 0, ?
           WHERE NOT EXISTS (SELECT 1 FROM crm_workflow_runs WHERE workflow_id = ? AND trigger_entity = ? AND trigger_entity_id = ?)`,
        )
        .run(
          crypto.randomUUID(),
          workflowId,
          workspaceId,
          entity,
          row.id,
          CRITERIA_TRIGGER,
          dbTime(start),
          resumeAt,
          JSON.stringify(state),
          reachesOther(workflow, entity),
          workflowId,
          entity,
          row.id,
        );
      if (res.changes > 0) enrolled++;
    }
  }
  return { checked, enrolled, capped: false };
}

/** Una pasada de criterios de actividad por workflow como mucho cada tanto (el cron corre cada hora). */
export const ACTIVITY_SCAN_EVERY_MINUTES = 55;

function parseBackfillCursor(raw: string | null | undefined): BackfillCursor | undefined {
  if (!raw) return undefined;
  try {
    const v = JSON.parse(raw) as Partial<BackfillCursor>;
    if ((CRITERIA_ENTITIES as readonly string[]).includes(String(v.entity)) && typeof v.createdAt === 'string' && typeof v.id === 'string') {
      return { entity: v.entity as CriteriaEntity, createdAt: v.createdAt, id: v.id };
    }
  } catch {
    /* cursor roto: desde el principio */
  }
  return undefined;
}

/**
 * Cron de cada hora: un criterio de actividad se puede cumplir con el paso
 * del tiempo sin que el registro cambie ("sin llamadas en los últimos 30
 * días"). Para cada workflow prendido con el disparador por criterios y un
 * criterio de actividad, corre una pasada de "inscribir los que ya cumplen"
 * (enrollExistingRecords: mismos topes, nunca un registro que ya estuvo en el
 * workflow) desde donde quedó la anterior, así una base grande se recorre en
 * varias horas y después vuelve a empezar. Claim por workflow
 * (activity_scan_at con compare-and-set): dos crons a la vez no hacen la
 * misma pasada.
 */
export async function recheckActivityCriteria(
  opts: { limit?: number; budgetMs?: number; at?: Date } = {},
): Promise<{ workflows: number; enrolled: number }> {
  const db = getDb();
  const start = Date.now();
  const at = opts.at ?? new Date();
  const claimBefore = dbTime(addMinutes(at, -ACTIVITY_SCAN_EVERY_MINUTES));
  const rows = (await db
    .prepare(
      `SELECT DISTINCT w.id, w.user_id, w.activity_scan_at, w.activity_scan_cursor FROM crm_workflows w
         JOIN crm_workflow_triggers t ON t.workflow_id = w.id
        WHERE w.enabled = 1 AND t.type = ? AND instr(w.settings, '"${ACTIVITY_FIELD}"') > 0
          AND (w.activity_scan_at IS NULL OR w.activity_scan_at <= ?)
        ORDER BY w.activity_scan_at IS NOT NULL, w.activity_scan_at ASC, w.id ASC LIMIT ?`,
    )
    .all(CRITERIA_TRIGGER, claimBefore, opts.limit ?? 50)) as Array<{
    id: string;
    user_id: string;
    activity_scan_at: string | null;
    activity_scan_cursor: string;
  }>;
  let workflows = 0;
  let enrolled = 0;
  for (const row of rows) {
    if (opts.budgetMs && Date.now() - start > opts.budgetMs) break;
    const claim = await db
      .prepare('UPDATE crm_workflows SET activity_scan_at = ? WHERE id = ? AND activity_scan_at IS ?')
      .run(dbTime(at), row.id, row.activity_scan_at);
    if (claim.changes === 0) continue;
    try {
      const res = await enrollExistingRecords(row.user_id, row.id, parseBackfillCursor(row.activity_scan_cursor));
      if (!res) continue;
      workflows++;
      enrolled += res.enrolled;
      // Con tope sigue desde ahí la próxima hora; si terminó, vuelve a empezar por los más nuevos.
      await db.prepare('UPDATE crm_workflows SET activity_scan_cursor = ? WHERE id = ?').run(res.next ? JSON.stringify(res.next) : '', row.id);
    } catch {
      /* un workflow roto no frena a los demás */
    }
  }
  return { workflows, enrolled };
}

/** Campos propios ocultos para la persona, de contactos, empresas y deals juntos. */
async function hiddenAnywhere(viewer: FieldViewer): Promise<Set<string>> {
  if (isUnrestricted(viewer)) return new Set();
  const sets = await hiddenFieldSets(viewer, ['contacts', 'companies', 'deals', 'tickets', 'leads'] as const);
  return new Set([...sets.contacts, ...sets.companies, ...sets.deals, ...sets.tickets, ...sets.leads]);
}

/**
 * Workflows que la persona puede ver: sin los que nombran un campo que tiene
 * oculto (en un filtro, una condición, una acción o una plantilla). Owner y
 * admins, todos.
 */
export async function workflowsForViewer<W extends Pick<Workflow, 'triggers' | 'actions' | 'settings'>>(viewer: FieldViewer, workflows: W[]): Promise<W[]> {
  const hidden = await hiddenAnywhere(viewer);
  return hidden.size ? workflows.filter((w) => !workflowUsesHiddenField(w, hidden)) : workflows;
}

/** hiddenAnywhere de una persona del workspace por id (sin persona: un miembro). */
async function hiddenAnywhereFor(workspaceId: string, personId: string | null): Promise<Set<string>> {
  const role = personId === null ? 'member' : await workspacePersonRole(workspaceId, personId);
  return hiddenAnywhere({ workspaceId, personId: personId ?? '', role: role ?? 'member' });
}

/** getWorkflow si la persona lo puede ver (null si no existe o nombra un campo que tiene oculto). */
export async function getWorkflowForViewer(viewer: FieldViewer, id: string): Promise<Workflow | null> {
  const workflow = await getWorkflow(viewer.workspaceId, id);
  if (!workflow) return null;
  return (await workflowsForViewer(viewer, [workflow])).length ? workflow : null;
}

export interface RecordEnrollment {
  id: string;
  workflow_id: string;
  workflow_name: string;
  status: CrmWorkflowRunRow['status'];
  started_at: string;
  finished_at: string | null;
  resume_at: string | null;
}

/**
 * Historial de inscripciones de un registro (la ficha). Quien llama ya
 * comprobó que la persona ve el registro; acá solo salen el nombre del
 * workflow, el estado y las fechas.
 */
export async function listRecordEnrollments(
  workspaceId: string,
  entity: RecordEntity | OwnedEntity,
  recordId: string,
  limit = 20,
  /** Quien mira: no salen los workflows que nombran un campo que tiene oculto. */
  viewer?: FieldViewer,
): Promise<RecordEnrollment[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT r.id, r.workflow_id, w.name AS workflow_name, r.status, r.started_at, r.finished_at,
         CASE WHEN r.status = 'waiting' THEN r.resume_at END AS resume_at, r.reaches_other, r.state AS wait_state
       FROM crm_workflow_runs r JOIN crm_workflows w ON w.id = r.workflow_id AND w.user_id = r.user_id
       WHERE r.user_id = ? AND r.trigger_entity = ? AND r.trigger_entity_id = ?
       ORDER BY r.started_at DESC, r.rowid DESC LIMIT ?`,
    )
    .all(workspaceId, entity, recordId, Math.min(Math.max(limit, 1), 100))) as Array<RecordEnrollment & { reaches_other?: number | null; wait_state?: string | null }>;
  // Quien no administra no ve la hora de una espera hasta una fecha de un campo propio (W2).
  const admin = !viewer || isUnrestricted(viewer);
  const strip = (list: typeof rows): RecordEnrollment[] =>
    list.map(({ reaches_other: _r, wait_state, ...rest }) => (!admin && rest.resume_at && waitsOnField(wait_state) ? { ...rest, resume_at: null } : rest));
  if (!viewer || isUnrestricted(viewer) || !rows.length) return strip(rows);
  const hidden = await hiddenAnywhere(viewer);
  // Quien no ve todo: tampoco las inscripciones cuyos criterios o ramas miran
  // otro registro (el deal o la empresa de este), que puede no ver (W3).
  const scoped = (await ownerScopeFor(viewer)) !== null;
  if (!hidden.size && !scoped) return strip(rows);
  // Solo los workflows de estas inscripciones (no todos los del workspace).
  const allowed = new Set<string>();
  for (const id of new Set(rows.map((r) => r.workflow_id))) {
    const wf = await getWorkflow(workspaceId, id);
    if (!wf || workflowUsesHiddenField(wf, hidden)) continue;
    if (scoped && conditionsReachOtherEntity(wf, entity)) continue;
    allowed.add(id);
  }
  // Con el flag guardado al inscribirse (W2; NULL, de antes, cuenta como que sí).
  return strip(rows.filter((r) => allowed.has(r.workflow_id) && (!scoped || r.reaches_other === 0)));
}

/** Secreto de firma del webhook del workflow (lo crea la primera vez). Solo para owner/admin. */
export async function workflowWebhookSecret(workspaceId: string, workflowId: string): Promise<string | null> {
  const db = getDb();
  const row = (await db
    .prepare('SELECT webhook_secret FROM crm_workflows WHERE id = ? AND user_id = ?')
    .get(workflowId, workspaceId)) as { webhook_secret: string | null } | undefined;
  if (!row) return null;
  // open devuelve '' si no se puede descifrar (otra clave): entonces se genera uno nuevo.
  const current = open(row.webhook_secret);
  if (current) return current;
  const secret = `whsec_${randomBytes(24).toString('hex')}`;
  // Compare-and-set: si dos corridas lo crean a la vez, gana una y las dos firman con ese.
  await db
    .prepare('UPDATE crm_workflows SET webhook_secret = ? WHERE id = ? AND user_id = ? AND webhook_secret IS ?')
    .run(seal(secret), workflowId, workspaceId, row.webhook_secret ?? null);
  const again = (await db.prepare('SELECT webhook_secret FROM crm_workflows WHERE id = ?').get(workflowId)) as
    | { webhook_secret: string | null }
    | undefined;
  return open(again?.webhook_secret) || secret;
}

/** Rol de una persona en el workspace (null si ya no es parte o es invitada). */
async function workspacePersonRole(workspaceId: string, personId: string): Promise<TeamRole | null> {
  if (personId === workspaceId) return 'owner';
  const row = (await getDb()
    .prepare(
      `SELECT m.role FROM team_members m JOIN teams t ON t.id = m.team_id
       WHERE t.owner_id = ? AND m.user_id = ? AND m.role != 'guest'
       ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END LIMIT 1`,
    )
    .get(workspaceId, personId)) as { role: string } | undefined;
  return row ? normalizeRole(row.role) : null;
}

// ---------- Contexto y utilidades de acciones ----------

interface ContactCtx {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  company_id: string | null;
  owner_id?: string | null;
  custom?: string;
}
interface CompanyCtx {
  id: string;
  name: string;
  domain?: string;
  owner_id?: string | null;
  custom?: string;
}
interface DealCtx {
  id: string;
  name: string;
  amount: number;
  currency: string;
  stage_id?: string;
  pipeline_id?: string;
  owner_id?: string | null;
  custom?: string;
}

interface TicketCtx {
  id: string;
  name: string;
  priority: string;
  source: string;
  stage_id: string;
  owner_id?: string | null;
  custom?: string;
}

interface LeadCtx {
  id: string;
  name: string;
  source: string;
  stage_id: string;
  owner_id?: string | null;
  custom?: string;
}

interface ActionContext {
  contact?: ContactCtx | null;
  company?: CompanyCtx | null;
  deal?: DealCtx | null;
  /** Solo en los workflows de tickets: el ticket inscripto. */
  ticket?: TicketCtx | null;
  /** Solo en los workflows de leads: el lead inscripto. */
  lead?: LeadCtx | null;
}

async function loadContext(userId: string, event: WorkflowEvent): Promise<ActionContext> {
  const ctx: ActionContext = {};
  if (event.entity === 'contact') {
    ctx.contact = (await getDb()
      .prepare('SELECT id, first_name, last_name, email, company_id, owner_id, custom FROM crm_contacts WHERE id = ? AND user_id = ?')
      .get(event.entityId, userId)) as ActionContext['contact'];
    if (ctx.contact?.company_id) {
      ctx.company = (await getDb()
        .prepare('SELECT id, name, domain, owner_id, custom FROM crm_companies WHERE id = ? AND user_id = ?')
        .get(ctx.contact.company_id, userId)) as ActionContext['company'];
    }
  } else if (event.entity === 'company') {
    ctx.company = (await getDb()
      .prepare('SELECT id, name, domain, owner_id, custom FROM crm_companies WHERE id = ? AND user_id = ?')
      .get(event.entityId, userId)) as ActionContext['company'];
    ctx.contact = (await getDb()
      .prepare(
        'SELECT id, first_name, last_name, email, company_id, owner_id, custom FROM crm_contacts WHERE company_id = ? AND user_id = ? ORDER BY created_at ASC LIMIT 1',
      )
      .get(event.entityId, userId)) as ActionContext['contact'];
  } else if (event.entity === 'deal') {
    ctx.deal = (await getDb()
      .prepare('SELECT id, name, amount, currency, stage_id, pipeline_id, owner_id, custom FROM crm_deals WHERE id = ? AND user_id = ?')
      .get(event.entityId, userId)) as ActionContext['deal'];
    ctx.contact = (await getDb()
      .prepare(
        `SELECT c.id, c.first_name, c.last_name, c.email, c.company_id, c.owner_id, c.custom
         FROM crm_contacts c
         JOIN crm_deal_contacts dc ON dc.contact_id = c.id
         WHERE dc.deal_id = ? AND c.user_id = ?
         ORDER BY dc.rowid ASC LIMIT 1`,
      )
      .get(event.entityId, userId)) as ActionContext['contact'];
    // La empresa primaria del deal; si no tiene, la del contacto.
    const primary = (await getDb()
      .prepare('SELECT company_id FROM crm_deal_companies WHERE deal_id = ? AND is_primary = 1 LIMIT 1')
      .get(event.entityId)) as { company_id: string } | undefined;
    const companyId = primary?.company_id ?? ctx.contact?.company_id;
    if (companyId) {
      ctx.company = (await getDb()
        .prepare('SELECT id, name, domain, owner_id, custom FROM crm_companies WHERE id = ? AND user_id = ?')
        .get(companyId, userId)) as ActionContext['company'];
    }
  } else if (event.entity === 'task') {
    const task = (await getDb()
      .prepare('SELECT contact_id, company_id, deal_id FROM crm_activities WHERE id = ? AND user_id = ? AND type = \'task\'')
      .get(event.entityId, userId)) as { contact_id: string | null; company_id: string | null; deal_id: string | null } | undefined;
    if (task?.contact_id) {
      ctx.contact = (await getDb()
        .prepare('SELECT id, first_name, last_name, email, company_id, owner_id, custom FROM crm_contacts WHERE id = ? AND user_id = ?')
        .get(task.contact_id, userId)) as ActionContext['contact'];
    }
    if (task?.company_id) {
      ctx.company = (await getDb()
        .prepare('SELECT id, name, domain, owner_id, custom FROM crm_companies WHERE id = ? AND user_id = ?')
        .get(task.company_id, userId)) as ActionContext['company'];
    }
    if (task?.deal_id) {
      ctx.deal = (await getDb()
        .prepare('SELECT id, name, amount, currency, stage_id, pipeline_id, owner_id, custom FROM crm_deals WHERE id = ? AND user_id = ?')
        .get(task.deal_id, userId)) as ActionContext['deal'];
    }
  } else if (event.entity === 'ticket') {
    // El ticket y su contacto, empresa y deal (uno de cada uno); sin empresa, la del contacto.
    const ticket = (await getDb()
      .prepare('SELECT id, name, priority, source, stage_id, owner_id, custom, contact_id, company_id, deal_id FROM crm_tickets WHERE id = ? AND user_id = ?')
      .get(event.entityId, userId)) as (TicketCtx & { contact_id: string | null; company_id: string | null; deal_id: string | null }) | undefined;
    if (ticket) {
      const { contact_id, company_id, deal_id, ...rest } = ticket;
      ctx.ticket = rest;
      if (contact_id) {
        ctx.contact = (await getDb()
          .prepare('SELECT id, first_name, last_name, email, company_id, owner_id, custom FROM crm_contacts WHERE id = ? AND user_id = ?')
          .get(contact_id, userId)) as ActionContext['contact'];
      }
      const companyId = company_id ?? ctx.contact?.company_id;
      if (companyId) {
        ctx.company = (await getDb()
          .prepare('SELECT id, name, domain, owner_id, custom FROM crm_companies WHERE id = ? AND user_id = ?')
          .get(companyId, userId)) as ActionContext['company'];
      }
      if (deal_id) {
        ctx.deal = (await getDb()
          .prepare('SELECT id, name, amount, currency, stage_id, pipeline_id, owner_id, custom FROM crm_deals WHERE id = ? AND user_id = ?')
          .get(deal_id, userId)) as ActionContext['deal'];
      }
    }
  } else if (event.entity === 'lead') {
    // El lead, su contacto y su empresa (sin empresa, la del contacto) y el deal si ya se convirtió.
    const lead = (await getDb()
      .prepare('SELECT id, name, source, stage_id, owner_id, custom, contact_id, company_id, deal_id FROM crm_leads WHERE id = ? AND user_id = ?')
      .get(event.entityId, userId)) as (LeadCtx & { contact_id: string | null; company_id: string | null; deal_id: string | null }) | undefined;
    if (lead) {
      const { contact_id, company_id, deal_id, ...rest } = lead;
      ctx.lead = rest;
      if (contact_id) {
        ctx.contact = (await getDb()
          .prepare('SELECT id, first_name, last_name, email, company_id, owner_id, custom FROM crm_contacts WHERE id = ? AND user_id = ?')
          .get(contact_id, userId)) as ActionContext['contact'];
      }
      const companyId = company_id ?? ctx.contact?.company_id;
      if (companyId) {
        ctx.company = (await getDb()
          .prepare('SELECT id, name, domain, owner_id, custom FROM crm_companies WHERE id = ? AND user_id = ?')
          .get(companyId, userId)) as ActionContext['company'];
      }
      if (deal_id) {
        ctx.deal = (await getDb()
          .prepare('SELECT id, name, amount, currency, stage_id, pipeline_id, owner_id, custom FROM crm_deals WHERE id = ? AND user_id = ?')
          .get(deal_id, userId)) as ActionContext['deal'];
      }
    }
  } else if (event.entity === 'email') {
    const email = (await getDb()
      .prepare('SELECT contact_id FROM crm_emails WHERE id = ? AND user_id = ?')
      .get(event.entityId, userId)) as { contact_id: string } | undefined;
    if (email?.contact_id) {
      ctx.contact = (await getDb()
        .prepare('SELECT id, first_name, last_name, email, company_id, owner_id, custom FROM crm_contacts WHERE id = ? AND user_id = ?')
        .get(email.contact_id, userId)) as ActionContext['contact'];
      if (ctx.contact?.company_id) {
        ctx.company = (await getDb()
          .prepare('SELECT id, name, domain, owner_id, custom FROM crm_companies WHERE id = ? AND user_id = ?')
          .get(ctx.contact.company_id, userId)) as ActionContext['company'];
      }
    }
  }
  return ctx;
}

function renderTemplate(template: string, ctx: ActionContext): string {
  const contact = ctx.contact ?? { first_name: '', last_name: '', email: '' };
  const company = ctx.company ?? { name: '' };
  const deal = ctx.deal ?? { name: '', amount: 0, currency: 'USD' };
  const ticket = ctx.ticket ?? { name: '', priority: '', source: '' };
  const lead = ctx.lead ?? { name: '', source: '' };
  const fullName = `${contact.first_name ?? ''} ${contact.last_name ?? ''}`.trim() || contact.email || '';

  const vars: Record<string, string> = {
    'contact.firstName': contact.first_name ?? '',
    'contact.lastName': contact.last_name ?? '',
    'contact.fullName': fullName,
    'contact.email': contact.email ?? '',
    'company.name': company.name ?? '',
    'deal.name': deal.name ?? '',
    'deal.amount': String(deal.amount ?? 0),
    'deal.currency': deal.currency ?? 'USD',
    'ticket.name': ticket.name ?? '',
    'ticket.priority': ticket.priority ?? '',
    'ticket.source': ticket.source ?? '',
    'lead.name': lead.name ?? '',
    'lead.source': lead.source ?? '',
  };

  return template.replace(/\{\{(\s*[\w.]+\s*)\}\}/g, (_match, key: string) => {
    const k = key.trim();
    if (k in vars) return vars[k];
    // Propiedades custom: {{contact.custom.<key>}}, {{company.custom.<key>}}, {{deal.custom.<key>}}, {{ticket.custom.<key>}}, {{lead.custom.<key>}}.
    const m = /^(contact|company|deal|ticket|lead)\.custom\.(\w+)$/.exec(k);
    if (m) {
      const record = ctx[m[1] as 'contact' | 'company' | 'deal' | 'ticket' | 'lead'];
      const value = parseJsonObject(record?.custom ?? null)[m[2]];
      return value === undefined || value === null ? '' : String(value);
    }
    return '';
  });
}

const EMAIL_RE = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

/**
 * Registro que agregan o quitan "Agregar a una lista" y "Quitar de una lista":
 * el del objeto de la lista (el ticket inscripto o el ticket del evento en una
 * lista de tickets; la empresa o el deal del evento en las suyas) y, en una
 * lista de contactos (o una que ya no está), el contacto del evento como siempre.
 */
async function listActionTarget(
  userId: string,
  listId: string,
  event: WorkflowEvent,
  ctx: ActionContext,
): Promise<{ id: string } | { error: string }> {
  const entity = await staticListEntity(userId, listId).catch(() => null);
  if (entity === 'tickets' || entity === 'leads' || entity === 'companies' || entity === 'deals') {
    const one: ConditionEntity = entity === 'tickets' ? 'ticket' : entity === 'leads' ? 'lead' : entity === 'companies' ? 'company' : 'deal';
    const id = recordIdFor(one, event, ctx);
    return id ? { id } : { error: `missing_${one}` };
  }
  const contactId = await resolveContactIdForEvent(userId, event);
  return contactId ? { id: contactId } : { error: 'missing_contact' };
}

async function resolveContactIdForEvent(userId: string, event: WorkflowEvent): Promise<string | null> {
  if (event.entity === 'contact') return event.entityId;
  if (event.entity === 'deal') {
    const row = (await getDb()
      .prepare(
        `SELECT dc.contact_id FROM crm_deal_contacts dc
         JOIN crm_deals d ON d.id = dc.deal_id
         WHERE dc.deal_id = ? AND d.user_id = ? ORDER BY dc.rowid ASC LIMIT 1`,
      )
      .get(event.entityId, userId)) as { contact_id: string } | undefined;
    return row?.contact_id ?? null;
  }
  if (event.entity === 'company') {
    const row = (await getDb()
      .prepare(
        'SELECT id FROM crm_contacts WHERE company_id = ? AND user_id = ? ORDER BY created_at ASC LIMIT 1',
      )
      .get(event.entityId, userId)) as { id: string } | undefined;
    return row?.id ?? null;
  }
  if (event.entity === 'task') {
    const row = (await getDb()
      .prepare('SELECT contact_id FROM crm_activities WHERE id = ? AND user_id = ?')
      .get(event.entityId, userId)) as { contact_id: string | null } | undefined;
    return row?.contact_id ?? null;
  }
  if (event.entity === 'email') {
    const row = (await getDb()
      .prepare('SELECT contact_id FROM crm_emails WHERE id = ? AND user_id = ?')
      .get(event.entityId, userId)) as { contact_id: string } | undefined;
    return row?.contact_id ?? null;
  }
  if (isOwnedEntity(event.entity)) {
    const row = (await getDb()
      .prepare(`SELECT contact_id FROM ${OWNED_TABLE[event.entity]} WHERE id = ? AND user_id = ?`)
      .get(event.entityId, userId)) as { contact_id: string | null } | undefined;
    return row?.contact_id ?? null;
  }
  return null;
}

/**
 * Nombre de campo de la UI ("lifecycle_stage" o "lifecycleStage") al de las
 * funciones de lib/crm (camelCase). Antes el snake_case del ejemplo del
 * editor se ignoraba sin avisar.
 */
export function apiFieldKey(field: string): string {
  return field.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase());
}

// ---------- Ejecución de acciones ----------

interface ActionResult {
  ok: boolean;
  type: ActionType;
  result?: unknown;
  error?: string;
  /** Cuándo corrió y en qué posición (registro por acción, W3). */
  at?: string;
  position?: number;
}

/** Tope de registros asociados que una acción "copiar valor" escribe de una vez. */
export const COPY_MAX_TARGETS = 500;

/**
 * Registros de `entity` que escribe "copiar valor": el registro inscripto si es
 * de ese tipo; si no, todos sus asociados de ese tipo (como en HubSpot), hasta
 * COPY_MAX_TARGETS. Un evento de tarea o email no tiene asociados acá.
 */
async function copyTargets(userId: string, event: WorkflowEvent, entity: RecordEntity): Promise<string[]> {
  if (event.entity === entity) return event.entityId ? [event.entityId] : [];
  if (!isRecordEntity(event.entity) || !event.entityId) return [];
  const id = event.entityId;
  const ids = async (sql: string, ...args: string[]) =>
    ((await getDb().prepare(`${sql} LIMIT ${COPY_MAX_TARGETS}`).all(...args)) as Array<{ id: string }>).map((r) => r.id);
  const from = event.entity;
  if (from === 'contact' && entity === 'company')
    return ids(
      `SELECT c.id FROM crm_companies c WHERE c.user_id = ? AND (c.id = (SELECT company_id FROM crm_contacts WHERE id = ? AND user_id = ?)
         OR c.id IN (SELECT company_id FROM crm_contact_companies WHERE contact_id = ?))`,
      userId, id, userId, id,
    );
  if (from === 'contact' && entity === 'deal')
    return ids('SELECT d.id FROM crm_deals d JOIN crm_deal_contacts dc ON dc.deal_id = d.id WHERE d.user_id = ? AND dc.contact_id = ?', userId, id);
  if (from === 'company' && entity === 'contact')
    return ids(
      'SELECT c.id FROM crm_contacts c WHERE c.user_id = ? AND (c.company_id = ? OR c.id IN (SELECT contact_id FROM crm_contact_companies WHERE company_id = ?))',
      userId, id, id,
    );
  if (from === 'company' && entity === 'deal')
    return ids('SELECT d.id FROM crm_deals d JOIN crm_deal_companies dc ON dc.deal_id = d.id WHERE d.user_id = ? AND dc.company_id = ?', userId, id);
  if (from === 'deal' && entity === 'contact')
    return ids('SELECT c.id FROM crm_contacts c JOIN crm_deal_contacts dc ON dc.contact_id = c.id WHERE c.user_id = ? AND dc.deal_id = ?', userId, id);
  if (from === 'deal' && entity === 'company')
    return ids('SELECT c.id FROM crm_companies c JOIN crm_deal_companies dc ON dc.company_id = c.id WHERE c.user_id = ? AND dc.deal_id = ?', userId, id);
  return [];
}

/**
 * Escribe una propiedad de un contacto, empresa o deal desde un workflow (de fábrica o `custom.<key>`)
 * con los updaters de siempre: el cambio queda en el historial y puede disparar otros workflows.
 */
/** Escribe una propiedad de un registro; true si el valor cambió (para el registro de auditoría). */
async function writeRecordField(userId: string, entity: RecordEntity, targetId: string, field: string, value: unknown): Promise<boolean> {
  const updater = entity === 'contact' ? updateContact : entity === 'company' ? updateCompany : updateDeal;
  const before = await recordBeforeEdit(userId, entity, targetId);
  if (field.startsWith('custom.')) {
    const customKey = field.slice(7);
    const custom = parseJsonObject(typeof before?.custom === 'string' ? before.custom : '{}');
    custom[customKey] = value;
    const after = await updater(userId, targetId, { custom }, undefined, '');
    return Boolean(before && after && editedProperties(before, after as object as Record<string, unknown>, ['custom']).length);
  }
  const apiKey = apiFieldKey(field);
  // Propiedades con opciones: la del workspace por clave o nombre (lib/crm-property-options.ts).
  const { optionPropertyOf, resolveOptionInput } = await import('./crm-property-options');
  const resolved = typeof value === 'string' && optionPropertyOf(apiKey) ? await resolveOptionInput(userId, apiKey, value) : value;
  const after = await updater(userId, targetId, { [apiKey]: resolved }, undefined, '');
  return Boolean(before && after && editedProperties(before, after as object as Record<string, unknown>, [apiKey]).length);
}

/**
 * Contacto, empresa, deal y ticket de una tarea o actividad que crea el
 * workflow: el registro inscripto y sus asociados. En un workflow de tickets
 * cuelga del ticket y de su contacto, empresa y deal.
 */
function activityRefs(
  event: WorkflowEvent,
  ctx: ActionContext,
): { contactId: string | null; companyId: string | null; dealId: string | null; ticketId?: string | null; leadId?: string | null } {
  if (event.entity === 'ticket') {
    return { contactId: ctx.contact?.id ?? null, companyId: ctx.company?.id ?? null, dealId: ctx.deal?.id ?? null, ticketId: ctx.ticket?.id ?? null };
  }
  if (event.entity === 'lead') {
    // En un workflow de leads cuelga del lead y de su contacto y empresa (como la ficha del lead).
    return { contactId: ctx.contact?.id ?? null, companyId: ctx.company?.id ?? null, dealId: ctx.deal?.id ?? null, leadId: ctx.lead?.id ?? null };
  }
  return {
    contactId: event.entity === 'contact' ? event.entityId : ctx.contact?.id ?? null,
    companyId: event.entity === 'company' ? event.entityId : ctx.contact?.company_id ?? null,
    dealId: event.entity === 'deal' ? event.entityId : null,
  };
}

/** Propiedades de fábrica del ticket que escribe "Cambiar una propiedad" (columna → campo de updateTicket). */
const TICKET_WRITABLE: Record<string, 'name' | 'description' | 'priority' | 'source' | 'ownerId' | 'stageId'> = {
  name: 'name',
  description: 'description',
  priority: 'priority',
  source: 'source',
  owner_id: 'ownerId',
  stage_id: 'stageId',
};

/**
 * Escribe una propiedad del ticket inscripto (de fábrica o `custom.<key>`)
 * con updateTicket, como la ficha: la etapa tiene que existir, la prioridad
 * y la fuente ser de las opciones, y el owner ser del workspace. true si el
 * valor cambió (para el registro de auditoría). Un valor inválido tira
 * CrmRefError (la acción queda con ese código).
 */
async function writeTicketField(userId: string, ticketId: string, field: string, value: unknown): Promise<boolean> {
  const before = await recordBeforeEdit(userId, 'ticket', ticketId);
  if (!before) throw new CrmRefError('missing_target');
  if (field.trim().startsWith('custom.')) {
    const custom = parseJsonObject(typeof before.custom === 'string' ? before.custom : '{}');
    custom[field.trim().slice(7)] = value;
    const after = await updateTicket(userId, ticketId, { custom });
    return Boolean(after && editedProperties(before, after as object as Record<string, unknown>, ['custom']).length);
  }
  const col = fieldColumn(field);
  const key = Object.prototype.hasOwnProperty.call(TICKET_WRITABLE, col) ? TICKET_WRITABLE[col] : undefined;
  if (!key) throw new CrmRefError('unknown_field');
  const text = value === undefined || value === null ? '' : String(value).trim();
  if (key === 'priority' && text && !(CRM_TICKET_PRIORITIES as readonly string[]).includes(text)) throw new CrmRefError('invalid_priority');
  if (key === 'source' && text && !(CRM_TICKET_SOURCES as readonly string[]).includes(text)) throw new CrmRefError('invalid_source');
  if (key === 'stageId' && !text) throw new CrmRefError('invalid_stage');
  const patch: TicketInput = {};
  if (key === 'ownerId') patch.ownerId = text || null;
  else if (key === 'priority') patch.priority = text as CrmTicketPriority | '';
  else if (key === 'source') patch.source = text as CrmTicketSource | '';
  else if (key === 'description') patch.description = value === undefined || value === null ? '' : String(value).slice(0, 10_000);
  else if (key === 'stageId') patch.stageId = text;
  else patch.name = text;
  const after = await updateTicket(userId, ticketId, patch);
  return Boolean(after && editedProperties(before, after as object as Record<string, unknown>, [key]).length);
}

/** Propiedades de fábrica del lead que escribe "Cambiar una propiedad" (columna → campo de updateLead). */
const LEAD_WRITABLE: Record<string, 'name' | 'source' | 'ownerId' | 'stageId'> = {
  name: 'name',
  source: 'source',
  owner_id: 'ownerId',
  stage_id: 'stageId',
};

/**
 * Escribe una propiedad del lead inscripto (de fábrica o `custom.<key>`) con
 * updateLead, como la ficha: la etapa tiene que existir, la fuente ser de las
 * opciones y el owner ser del workspace. true si el valor cambió. Un valor
 * inválido tira CrmRefError (la acción queda con ese código).
 */
async function writeLeadField(userId: string, leadId: string, field: string, value: unknown): Promise<boolean> {
  const before = await recordBeforeEdit(userId, 'lead', leadId);
  if (!before) throw new CrmRefError('missing_target');
  if (field.trim().startsWith('custom.')) {
    const custom = parseJsonObject(typeof before.custom === 'string' ? before.custom : '{}');
    custom[field.trim().slice(7)] = value;
    const after = await updateLead(userId, leadId, { custom });
    return Boolean(after && editedProperties(before, after as object as Record<string, unknown>, ['custom']).length);
  }
  const col = fieldColumn(field);
  const key = Object.prototype.hasOwnProperty.call(LEAD_WRITABLE, col) ? LEAD_WRITABLE[col] : undefined;
  if (!key) throw new CrmRefError('unknown_field');
  const text = value === undefined || value === null ? '' : String(value).trim();
  if (key === 'source' && text && !(LEAD_SOURCES as readonly string[]).includes(text)) throw new CrmRefError('invalid_source');
  if (key === 'stageId' && !text) throw new CrmRefError('invalid_stage');
  if (key === 'name' && !text) throw new CrmRefError('missing_field');
  const patch: LeadInput = {};
  if (key === 'ownerId') patch.ownerId = text || null;
  else if (key === 'source') patch.source = text;
  else if (key === 'stageId') patch.stageId = text;
  else patch.name = text.slice(0, 300);
  const after = await updateLead(userId, leadId, patch);
  return Boolean(after && editedProperties(before, after as object as Record<string, unknown>, [key]).length);
}

/** Clave de la propiedad para el registro de auditoría: la de la API o `custom.<nombre>`. */
function auditFieldKey(field: string): string {
  return field.startsWith('custom.') ? field : apiFieldKey(field);
}

/**
 * Registro principal del evento: el del evento si es contacto, empresa o
 * deal; para tareas y emails, el deal, el contacto o la empresa asociados.
 * Con `prefer` (config de la acción) el de ese tipo, si el evento lo trae.
 */
function primaryRecord(event: WorkflowEvent, ctx: ActionContext, prefer: string): { entity: RecordEntity; id: string } | null {
  const byEntity: Record<RecordEntity, string | undefined> = {
    contact: event.entity === 'contact' ? event.entityId : ctx.contact?.id,
    company: event.entity === 'company' ? event.entityId : ctx.company?.id,
    deal: event.entity === 'deal' ? event.entityId : ctx.deal?.id,
  };
  if (isRecordEntity(prefer) && byEntity[prefer]) return { entity: prefer, id: byEntity[prefer]! };
  if (isRecordEntity(event.entity) && event.entityId) return { entity: event.entity, id: event.entityId };
  for (const e of ['deal', 'contact', 'company'] as const) if (byEntity[e]) return { entity: e, id: byEntity[e]! };
  return null;
}

const FIELD_ENTITY_OF: Record<RecordEntity, 'contacts' | 'companies' | 'deals'> = {
  contact: 'contacts',
  company: 'companies',
  deal: 'deals',
};

/** Campos propios con una regla "oculto" para alguien del workspace: nunca salen por webhook. */
async function hiddenForAnyone(workspaceId: string): Promise<Record<RecordEntity | OwnedEntity, Set<string>>> {
  const rows = (await getDb()
    .prepare(
      `SELECT f.entity, f.name FROM crm_field_permissions p JOIN crm_custom_fields f ON f.id = p.field_id
       WHERE p.user_id = ? AND f.user_id = ? AND p.access = 'hidden'`,
    )
    .all(workspaceId, workspaceId)) as Array<{ entity: string; name: string }>;
  const out: Record<RecordEntity | OwnedEntity, Set<string>> = { contact: new Set(), company: new Set(), deal: new Set(), ticket: new Set(), lead: new Set() };
  for (const r of rows) {
    if (r.entity === 'tickets' || r.entity === 'leads') {
      out[r.entity === 'tickets' ? 'ticket' : 'lead'].add(r.name);
      continue;
    }
    const e = (Object.keys(FIELD_ENTITY_OF) as RecordEntity[]).find((k) => FIELD_ENTITY_OF[k] === r.entity);
    if (e) out[e].add(r.name);
  }
  return out;
}

/**
 * El contexto como lo puede ver una persona: los registros que no ve
 * quedan afuera y los campos que tiene ocultos se sacan del custom. Así un
 * aviso con {{company.custom.x}} no le muestra nada que la ficha no le muestre.
 */
async function contextFor(workspaceId: string, personId: string, role: TeamRole, ctx: ActionContext): Promise<ActionContext | null> {
  const viewer = { workspaceId, personId, role };
  const scope = await ownerScopeFor(viewer);
  const out: ActionContext = {};
  for (const e of ['contact', 'company', 'deal'] as const) {
    const rec = ctx[e];
    if (!rec) continue;
    if (scope && !(await canSeeEntity(workspaceId, e, rec.id, scope))) continue;
    const hidden = await hiddenFieldsFor(viewer, FIELD_ENTITY_OF[e]);
    (out as Record<string, unknown>)[e] = { ...rec, custom: redactCustomJson(rec.custom ?? '{}', hidden) };
  }
  // El ticket y el lead: solo si la persona los ve (por su owner), sin sus campos ocultos.
  if (ctx.ticket && (!scope || (await canSeeOwnedRow(workspaceId, 'crm_tickets', ctx.ticket.id, scope)))) {
    out.ticket = { ...ctx.ticket, custom: redactCustomJson(ctx.ticket.custom ?? '{}', await hiddenFieldsFor(viewer, 'tickets')) };
  }
  if (ctx.lead && (!scope || (await canSeeOwnedRow(workspaceId, 'crm_leads', ctx.lead.id, scope)))) {
    out.lead = { ...ctx.lead, custom: redactCustomJson(ctx.lead.custom ?? '{}', await hiddenFieldsFor(viewer, 'leads')) };
  }
  return out;
}

/**
 * El contexto como lo ve una persona del workspace (o nadie si ya no es
 * parte). Sin persona (un flow viejo sin creador): como un miembro sin
 * registros propios. Owner y admins lo ven entero.
 */
async function contextForPerson(workspaceId: string, personId: string | null, ctx: ActionContext): Promise<ActionContext> {
  const role = personId === null ? 'member' : await workspacePersonRole(workspaceId, personId);
  if (!role) return {};
  if (personId !== null && (roleAtLeast(role, 'admin') || personId === workspaceId)) return ctx;
  return (await contextFor(workspaceId, personId ?? '', role, ctx)) ?? {};
}

/** El contexto sin los campos que alguien del workspace tiene ocultos (para lo que ve todo el equipo). */
async function contextForEveryone(workspaceId: string, ctx: ActionContext): Promise<ActionContext> {
  const hidden = await hiddenForAnyone(workspaceId);
  const out: ActionContext = {};
  for (const e of ['contact', 'company', 'deal'] as const) {
    const rec = ctx[e];
    if (rec === undefined) continue;
    (out as Record<string, unknown>)[e] = rec ? { ...rec, custom: redactCustomJson(rec.custom ?? '{}', hidden[e]) } : rec;
  }
  if (ctx.ticket !== undefined) out.ticket = ctx.ticket ? { ...ctx.ticket, custom: redactCustomJson(ctx.ticket.custom ?? '{}', hidden.ticket) } : ctx.ticket;
  if (ctx.lead !== undefined) out.lead = ctx.lead ? { ...ctx.lead, custom: redactCustomJson(ctx.lead.custom ?? '{}', hidden.lead) } : ctx.lead;
  return out;
}

/** Persona del workspace con ese email (para avisos internos por email), o null. */
async function workspacePersonByEmail(workspaceId: string, email: string): Promise<string | null> {
  const row = (await getDb()
    .prepare(
      `SELECT u.id FROM users u WHERE lower(u.email) = lower(?) AND (u.id = ? OR u.id IN (
         SELECT m.user_id FROM team_members m JOIN teams t ON t.id = m.team_id WHERE t.owner_id = ?))
       LIMIT 1`,
    )
    .get(email, workspaceId, workspaceId)) as { id: string } | undefined;
  return row?.id ?? null;
}

const RECORD_HREF: Record<RecordEntity, string> = { contact: 'contacts', company: 'companies', deal: 'deals' };

/**
 * Aviso interno: al dueño del workspace (como antes), al owner del registro
 * o a personas elegidas. Cada persona lo recibe solo si ve el registro del
 * evento, y el texto se arma con lo que esa persona puede ver.
 */
async function notifyRecipients(
  userId: string,
  workflowId: string,
  cfg: Record<string, unknown>,
  event: WorkflowEvent,
  ctx: ActionContext,
): Promise<ActionResult> {
  const message = safeString(cfg.message);
  const mode = safeString(cfg.recipients) || 'workspace';
  // En un workflow de tickets o de leads el aviso es del registro inscripto: su owner, quién lo ve y el link.
  const owned = isOwnedEntity(event.entity) && event.entityId ? { entity: event.entity, id: event.entityId } : null;
  const record = owned ? null : primaryRecord(event, ctx, '');
  let people: string[] = [];
  if (mode === 'owner') {
    if (owned) {
      const row = (await getDb().prepare(`SELECT owner_id FROM ${OWNED_TABLE[owned.entity]} WHERE id = ? AND user_id = ?`).get(owned.id, userId)) as
        | { owner_id: string | null }
        | undefined;
      if (row?.owner_id) people = [row.owner_id];
    } else if (record) {
      const row = (await getDb()
        .prepare(`SELECT owner_id FROM ${RECORD_TABLE[record.entity]} WHERE id = ? AND user_id = ?`)
        .get(record.id, userId)) as { owner_id: string | null } | undefined;
      if (row?.owner_id) people = [row.owner_id];
    }
  } else if (mode === 'people') {
    people = Array.isArray(cfg.userIds) ? (cfg.userIds as unknown[]).map(safeString).filter(Boolean) : [];
  } else {
    people = [userId];
  }
  people = [...new Set(people)].slice(0, 25);
  let sent = 0;
  let skipped = 0;
  for (const personId of people) {
    const role = await workspacePersonRole(userId, personId);
    if (!role) {
      skipped++;
      continue;
    }
    const unrestricted = roleAtLeast(role, 'admin') || personId === userId;
    if (!unrestricted && (record || owned)) {
      const scope = await ownerScopeFor({ workspaceId: userId, personId, role });
      const sees = owned
        ? await canSeeOwnedRow(userId, OWNED_TABLE[owned.entity], owned.id, scope)
        : await canSeeEntity(userId, record!.entity, record!.id, scope);
      if (scope && !sees) {
        skipped++;
        continue;
      }
    }
    const view = unrestricted ? ctx : await contextFor(userId, personId, role, ctx);
    await createNotification({
      userId: personId,
      type: 'assigned',
      title: localized('workflowNotification'),
      body: renderTemplate(message, view ?? {}),
      sourceType: 'workflow',
      sourceId: workflowId,
      href: owned
        ? `/app/crm/${OWNED_HREF[owned.entity]}/${owned.id}`
        : record
          ? `/app/crm/${RECORD_HREF[record.entity]}/${record.id}`
          : `/app/crm/workflows/${workflowId}`,
    });
    sent++;
  }
  if (!sent && people.length) return { ok: false, type: 'notify_user', error: 'no_recipient', result: { skipped } };
  return { ok: true, type: 'notify_user', result: { sent, skipped } };
}

async function executeAction(
  userId: string,
  workflowId: string,
  runId: string,
  action: WorkflowAction,
  event: WorkflowEvent,
  ctx: ActionContext,
): Promise<ActionResult> {
  const cfg = action.config;
  try {
    switch (action.type) {
      case 'send_email': {
        const toRaw = safeString(cfg.to);
        const subjectTemplate = safeString(cfg.subject);
        const bodyTemplate = safeString(cfg.body);
        // 'contact' = email del contacto; un email literal; o una plantilla
        // como {{contact.custom.billing_email}} que se resuelve con el contexto.
        let toEmail = toRaw === 'contact' ? ctx.contact?.email ?? '' : renderTemplate(toRaw, ctx).trim();
        if (!EMAIL_RE.test(toEmail)) toEmail = '';
        if (!toEmail) {
          return { ok: false, type: action.type, error: 'missing_recipient' };
        }
        // A alguien del equipo: con lo que esa persona ve (sin campos ocultos ni registros fuera de su alcance).
        const teammate = await workspacePersonByEmail(userId, toEmail);
        const view = teammate ? await contextForPerson(userId, teammate, ctx) : ctx;
        const subject = renderTemplate(subjectTemplate, view);
        const text = renderTemplate(bodyTemplate, view);
        const res = await sendEmail({ to: toEmail, subject, text });
        return { ok: res.ok, type: action.type, result: res, error: res.error };
      }
      case 'create_task': {
        // El título acepta variables ({{ticket.name}}…); lo ve quien vea la tarea: sin campos que alguien tiene ocultos.
        const subject = renderTemplate(safeString(cfg.subject), await contextForEveryone(userId, ctx)).trim().slice(0, 500);
        const dueInDays = typeof cfg.dueInDays === 'number' ? cfg.dueInDays : 1;
        const dueAt = new Date();
        dueAt.setDate(dueAt.getDate() + dueInDays);
        const pad = (n: number) => String(n).padStart(2, '0');
        const dueAtStr = `${dueAt.getUTCFullYear()}-${pad(dueAt.getUTCMonth() + 1)}-${pad(dueAt.getUTCDate())} 00:00:00`;
        const task = await createActivity(userId, {
          type: 'task',
          subject,
          body: '',
          dueAt: dueAtStr,
          ownerId: typeof cfg.ownerId === 'string' ? cfg.ownerId : undefined,
          ...activityRefs(event, ctx),
        });
        return { ok: true, type: action.type, result: { activityId: task.id } };
      }
      case 'create_activity': {
        const type = safeString(cfg.type) as ActivityType;
        const subject = safeString(cfg.subject);
        const body = safeString(cfg.body);
        const activity = await createActivity(userId, {
          type: type || 'note',
          subject,
          body,
          ...activityRefs(event, ctx),
        });
        return { ok: true, type: action.type, result: { activityId: activity.id } };
      }
      case 'update_field': {
        const entity = safeString(cfg.entity) as 'contact' | 'company' | 'deal' | 'ticket' | 'lead';
        const field = safeString(cfg.field);
        const value = cfg.value;
        if (!field) return { ok: false, type: action.type, error: 'missing_field' };
        if (entity === 'ticket') {
          // Solo el ticket inscripto (un workflow de contactos no tiene ticket).
          if (event.entity !== 'ticket' || !event.entityId) return { ok: false, type: action.type, error: 'missing_target' };
          if (await writeTicketField(userId, event.entityId, field, value)) await logWorkflowEdit(userId, workflowId, 'ticket', auditFieldKey(field), [event.entityId]);
          return { ok: true, type: action.type, result: { entity, field, value } };
        }
        if (entity === 'lead') {
          // Solo el lead inscripto (un workflow de contactos no tiene lead).
          if (event.entity !== 'lead' || !event.entityId) return { ok: false, type: action.type, error: 'missing_target' };
          if (await writeLeadField(userId, event.entityId, field, value)) await logWorkflowEdit(userId, workflowId, 'lead', auditFieldKey(field), [event.entityId]);
          return { ok: true, type: action.type, result: { entity, field, value } };
        }
        const targetId =
          entity === event.entity
            ? event.entityId
            : entity === 'contact'
              ? ctx.contact?.id
              : entity === 'company'
                ? ctx.company?.id
                : entity === 'deal'
                  ? ctx.deal?.id
                  : undefined;
        if (!targetId) return { ok: false, type: action.type, error: 'missing_target' };
        if (await writeRecordField(userId, entity, targetId, field, value)) await logWorkflowEdit(userId, workflowId, entity, auditFieldKey(field), [targetId]);
        return { ok: true, type: action.type, result: { entity, field, value } };
      }
      case 'copy_property': {
        // Como "Copy property value" de HubSpot: el valor de una propiedad del registro (o de su
        // contacto, empresa o deal) a otra del registro, o de todos sus asociados de un tipo.
        const fromEntity = safeString(cfg.fromEntity) || event.entity;
        const fromField = safeString(cfg.fromField);
        const entity = safeString(cfg.entity);
        const field = safeString(cfg.field);
        if (!fromField || !field) return { ok: false, type: action.type, error: 'missing_field' };
        if (!isRecordEntity(fromEntity) || !isRecordEntity(entity)) return { ok: false, type: action.type, error: 'missing_target' };
        const source = primaryRecord(event, ctx, fromEntity);
        if (!source || source.entity !== fromEntity) return { ok: false, type: action.type, error: 'missing_source' };
        const row = (await getDb().prepare(`SELECT * FROM ${RECORD_TABLE[source.entity]} WHERE id = ? AND user_id = ?`).get(source.id, userId)) as
          | Record<string, unknown>
          | undefined;
        if (!row) return { ok: false, type: action.type, error: 'missing_source' };
        const raw = rowValue(row, fromField);
        const value = raw === undefined ? null : raw;
        // La misma propiedad del mismo registro: nada que copiar.
        const targets = (await copyTargets(userId, event, entity)).filter((id) => !(id === source.id && entity === source.entity && field === fromField));
        if (!targets.length) return { ok: true, type: action.type, result: { entity, field, copied: 0, skipped: 'no_targets' } };
        const changed: string[] = [];
        for (const id of targets) if (await writeRecordField(userId, entity, id, field, value)) changed.push(id);
        await logWorkflowEdit(userId, workflowId, entity, auditFieldKey(field), changed);
        return { ok: true, type: action.type, result: { entity, field, copied: targets.length } };
      }
      case 'add_to_list': {
        const listId = safeString(cfg.listId);
        if (!listId) return { ok: false, type: action.type, error: 'missing_list' };
        // El registro del objeto de la lista: el ticket inscripto en una lista de tickets, el contacto en una de contactos.
        const target = await listActionTarget(userId, listId, event, ctx);
        if ('error' in target) return { ok: false, type: action.type, error: target.error };
        const added = await addListMembers(userId, listId, [target.id]);
        return { ok: true, type: action.type, result: { added } };
      }
      case 'webhook': {
        const url = safeString(cfg.url);
        const methodRaw = safeString(cfg.method).toUpperCase() || 'POST';
        const method = ['POST', 'PUT', 'PATCH', 'GET'].includes(methodRaw) ? methodRaw : 'POST';
        if (!url) return { ok: false, type: action.type, error: 'missing_url' };
        // Sin los campos que alguien del workspace tiene ocultos, y firmado
        // como los webhooks de la API (zerosoft-signature: t=…,v1=HMAC).
        const body = webhookBody({
          workflowId,
          runId,
          event,
          records: {
            contact: ctx.contact as Record<string, unknown> | null | undefined,
            company: ctx.company as Record<string, unknown> | null | undefined,
            deal: ctx.deal as Record<string, unknown> | null | undefined,
            ticket: ctx.ticket as Record<string, unknown> | null | undefined,
            lead: ctx.lead as Record<string, unknown> | null | undefined,
          },
          hidden: await hiddenForAnyone(userId),
        });
        const secret = await workflowWebhookSecret(userId, workflowId);
        const headers: Record<string, string> = { ...safeWebhookHeaders(cfg.headers) };
        // GET no lleva cuerpo: se firma lo que de verdad sale (vacío).
        const sent = method === 'GET' ? '' : body;
        if (secret) headers['zerosoft-signature'] = signPayload(secret, sent);
        const res = await safeFetch(url, method === 'GET' ? { method, headers } : { method, headers, body });
        return { ok: res.ok, type: action.type, result: { status: res.status } };
      }
      case 'notify_user':
        return await notifyRecipients(userId, workflowId, cfg, event, ctx);
      case 'delay':
        // Lo maneja el runner (deja la corrida esperando).
        return { ok: true, type: action.type };
      case 'rotate_owner': {
        // En un workflow de tickets o de leads rota el owner del registro inscripto (salvo que la acción pida otro registro).
        const wanted = safeString(cfg.entity);
        const target: { entity: RecordEntity | OwnedEntity; id: string } | null =
          isOwnedEntity(event.entity) && event.entityId && (!wanted || wanted === event.entity)
            ? { entity: event.entity, id: event.entityId }
            : primaryRecord(event, ctx, wanted);
        if (!target) return { ok: false, type: action.type, error: 'missing_target' };
        const pool = Array.isArray(cfg.ownerIds) ? (cfg.ownerIds as unknown[]).map(safeString).filter(Boolean) : [];
        const members: string[] = [];
        for (const p of [...new Set(pool)]) if (await workspacePersonRole(userId, p)) members.push(p);
        if (!members.length) return { ok: false, type: action.type, error: 'empty_pool' };
        const current = (await getDb()
          .prepare(`SELECT owner_id FROM ${isOwnedEntity(target.entity) ? OWNED_TABLE[target.entity] : RECORD_TABLE[target.entity]} WHERE id = ? AND user_id = ?`)
          .get(target.id, userId)) as { owner_id: string | null } | undefined;
        if (!current) return { ok: false, type: action.type, error: 'missing_target' };
        if (cfg.onlyUnowned === true && current.owner_id) return { ok: true, type: action.type, result: { skipped: 'owned' } };
        const { unavailablePeople } = await import('./crm-assignment');
        const away = await unavailablePeople(userId);
        let owner: string | null = null;
        // Cursor con compare-and-set: dos inscripciones a la vez no se llevan a la misma persona.
        for (let attempt = 0; attempt < 5 && !owner; attempt++) {
          const row = (await getDb().prepare('SELECT rr_cursor FROM crm_workflows WHERE id = ?').get(workflowId)) as
            | { rr_cursor: number | null }
            | undefined;
          const cursor = Number(row?.rr_cursor ?? 0);
          const pick = pickRotation(members, cursor, away);
          if (!pick) return { ok: false, type: action.type, error: 'nobody_available' };
          const moved = await getDb()
            .prepare('UPDATE crm_workflows SET rr_cursor = ? WHERE id = ? AND rr_cursor = ?')
            .run(pick.next, workflowId, cursor);
          if (moved.changes > 0) owner = pick.owner;
        }
        if (!owner) return { ok: false, type: action.type, error: 'busy' };
        if (target.entity === 'ticket') await updateTicket(userId, target.id, { ownerId: owner });
        else if (target.entity === 'lead') await updateLead(userId, target.id, { ownerId: owner });
        else {
          const updater = target.entity === 'contact' ? updateContact : target.entity === 'company' ? updateCompany : updateDeal;
          await updater(userId, target.id, { ownerId: owner }, undefined, '');
        }
        if (owner !== current.owner_id) await logWorkflowEdit(userId, workflowId, target.entity, 'ownerId', [target.id]);
        return { ok: true, type: action.type, result: { entity: target.entity, ownerId: owner } };
      }
      case 'create_deal': {
        const pipelineId = safeString(cfg.pipelineId);
        const stageId = safeString(cfg.stageId);
        // El nombre lo ve quien vea el deal: sin campos que alguien tiene ocultos.
        const name = renderTemplate(safeString(cfg.name), await contextForEveryone(userId, ctx)).trim().slice(0, 300);
        if (!name || !pipelineId || !stageId) return { ok: false, type: action.type, error: 'missing_field' };
        const amount = Number(cfg.amount);
        const source = primaryRecord(event, ctx, '');
        const ownerRow = isOwnedEntity(event.entity)
          ? { owner_id: ctx[event.entity]?.owner_id ?? null }
          : source
          ? ((await getDb()
              .prepare(`SELECT owner_id FROM ${RECORD_TABLE[source.entity]} WHERE id = ? AND user_id = ?`)
              .get(source.id, userId)) as { owner_id: string | null } | undefined)
          : undefined;
        const res = await createDeal(userId, {
          name,
          pipelineId,
          stageId,
          amount: Number.isFinite(amount) && amount > 0 ? amount : undefined,
          ownerId: ownerRow?.owner_id ?? undefined,
          contactIds: ctx.contact?.id ? [ctx.contact.id] : [],
          companyId: ctx.company?.id ?? null,
        });
        if (!res.ok) return { ok: false, type: action.type, error: res.reason };
        return { ok: true, type: action.type, result: { dealId: res.deal.id } };
      }
      case 'create_ticket': {
        // Como "Crear registro › Ticket" de HubSpot: asociado al contacto, la
        // empresa y el deal del registro inscripto, con su owner.
        const pipelineId = safeString(cfg.pipelineId);
        const stageId = safeString(cfg.stageId);
        // El nombre lo ve quien vea el ticket: sin campos que alguien tiene ocultos.
        const name = renderTemplate(safeString(cfg.name), await contextForEveryone(userId, ctx)).trim().slice(0, 300);
        if (!name || !pipelineId) return { ok: false, type: action.type, error: 'missing_field' };
        const priority = (CRM_TICKET_PRIORITIES as readonly string[]).includes(safeString(cfg.priority))
          ? (safeString(cfg.priority) as (typeof CRM_TICKET_PRIORITIES)[number])
          : '';
        const source = primaryRecord(event, ctx, '');
        const ownerRow = isOwnedEntity(event.entity)
          ? { owner_id: ctx[event.entity]?.owner_id ?? null }
          : source
          ? ((await getDb()
              .prepare(`SELECT owner_id FROM ${RECORD_TABLE[source.entity]} WHERE id = ? AND user_id = ?`)
              .get(source.id, userId)) as { owner_id: string | null } | undefined)
          : undefined;
        try {
          const ticket = await createTicket(userId, {
            name,
            pipelineId,
            stageId: stageId || undefined,
            priority,
            ownerId: ownerRow?.owner_id ?? null,
            contactId: ctx.contact?.id ?? null,
            companyId: ctx.company?.id ?? null,
            dealId: ctx.deal?.id ?? null,
          });
          return { ok: true, type: action.type, result: { ticketId: ticket.id } };
        } catch (e) {
          // Pipeline o etapa borrados, o un owner que ya no está: código corto, sin datos.
          if (e instanceof CrmRefError && /^[a-z0-9_]{1,40}$/.test(e.code)) return { ok: false, type: action.type, error: e.code };
          throw e;
        }
      }
      case 'create_record': {
        // Como "Crear registro" de HubSpot para contactos, empresas, leads y objetos
        // propios: asociado al contacto, la empresa y el deal del registro, con su owner.
        const source = primaryRecord(event, ctx, '');
        const ownerRow = isOwnedEntity(event.entity)
          ? { owner_id: ctx[event.entity]?.owner_id ?? null }
          : source
          ? ((await getDb()
              .prepare(`SELECT owner_id FROM ${RECORD_TABLE[source.entity]} WHERE id = ? AND user_id = ?`)
              .get(source.id, userId)) as { owner_id: string | null } | undefined)
          : undefined;
        // Lo que se escribe lo ve todo el equipo: sin campos que alguien tiene ocultos.
        const everyone = await contextForEveryone(userId, ctx);
        const res = await createRecordFromWorkflow(userId, cfg, (tpl) => renderTemplate(tpl, everyone), {
          contactId: ctx.contact?.id ?? null,
          companyId: ctx.company?.id ?? null,
          dealId: ctx.deal?.id ?? null,
          ownerId: ownerRow?.owner_id ?? null,
          enrolled: event.entity,
        });
        if (!res.ok) return { ok: false, type: action.type, error: res.error };
        return { ok: true, type: action.type, result: { object: res.object, recordId: res.id } };
      }
      case 'remove_from_list': {
        const listId = safeString(cfg.listId);
        if (!listId) return { ok: false, type: action.type, error: 'missing_list' };
        const target = await listActionTarget(userId, listId, event, ctx);
        if ('error' in target) return { ok: false, type: action.type, error: target.error };
        const removed = await removeListMember(userId, listId, target.id);
        return { ok: true, type: action.type, result: { removed } };
      }
      case 'enroll_in_sequence': {
        const sequenceId = safeString(cfg.sequenceId);
        if (!sequenceId) return { ok: false, type: action.type, error: 'missing_sequence' };
        const contactId = await resolveContactIdForEvent(userId, event);
        if (!contactId) return { ok: false, type: action.type, error: 'missing_contact' };
        const { enrollContacts, defaultSenderFor } = await import('./crm-sequences');
        const senderId = safeString(cfg.senderId) || (await defaultSenderFor(userId, sequenceId, contactId));
        const res = await enrollContacts(userId, { sequenceId, contactIds: [contactId], senderId, enrolledBy: null });
        if (!res.ok) return { ok: false, type: action.type, error: res.error };
        if (!res.enrolled.length) return { ok: false, type: action.type, error: res.skipped[0]?.reason ?? 'not_enrolled' };
        return { ok: true, type: action.type, result: { enrolled: res.enrolled } };
      }
      case 'run_flow': {
        const flowId = safeString(cfg.flowId);
        if (!flowId) return { ok: false, type: action.type, error: 'missing_flow' };
        const { getFlowRow, enqueueRun, kickFlowWorker } = await import('./flow');
        const flow = await getFlowRow(userId, flowId);
        if (!flow) return { ok: false, type: action.type, error: 'flow_not_found' };
        // El flow recibe lo que ve quien lo creó (como los flows que dispara un evento); si ya no es del workspace, no corre.
        if (flow.created_by && !(await workspacePersonRole(userId, flow.created_by))) return { ok: false, type: action.type, error: 'flow_creator_gone' };
        const view = await contextForPerson(userId, flow.created_by ?? null, ctx);
        const hidden = flow.created_by && view === ctx ? new Set<string>() : await hiddenAnywhereFor(userId, flow.created_by ?? null);
        const payload = event.payload ?? {};
        const changed = Array.isArray(payload.changed)
          ? (payload.changed as unknown[]).filter((f) => !(typeof f === 'string' && f.startsWith('custom.') && hidden.has(f.slice(7))))
          : undefined;
        const runId = await enqueueRun(flow, 'manual', {
          crm: { workflowId, event: { type: event.type, entity: event.entity, entityId: event.entityId, payload: changed ? { ...payload, changed } : payload } },
          contact: view.contact ?? null,
          company: view.company ?? null,
          deal: view.deal ?? null,
        });
        if (!runId) return { ok: false, type: action.type, error: 'rate_limited' };
        kickFlowWorker();
        return { ok: true, type: action.type, result: { runId } };
      }
      case 'branch': {
        // Lo evalúa el runner (evaluateBranch); acá no hace nada.
        return { ok: true, type: action.type };
      }
      case 'ai_step': {
        // Paso de IA (lib/crm-ai.ts): corre un prompt, el resumen o el score
        // sobre el registro del evento y escribe el resultado en una nota o
        // un campo (por las mismas funciones que la UI, con historial).
        const { parseAiStepConfig, runAiStep } = await import('./crm-ai');
        const stepCfg = parseAiStepConfig(cfg);
        const entity: 'contact' | 'company' | 'deal' | null =
          event.entity === 'contact' || event.entity === 'company' || event.entity === 'deal'
            ? event.entity
            : ctx.deal?.id
              ? 'deal'
              : ctx.contact?.id
                ? 'contact'
                : null;
        const recordId =
          entity === event.entity ? event.entityId : entity === 'deal' ? ctx.deal?.id : entity === 'contact' ? ctx.contact?.id : undefined;
        if (!entity || !recordId) return { ok: false, type: action.type, error: 'missing_target' };
        const out = await runAiStep(userId, stepCfg, { entity, id: recordId });
        if (stepCfg.mode !== 'prompt') return { ok: true, type: action.type, result: { mode: stepCfg.mode, chars: out.text.length } };
        if (stepCfg.output === 'field') {
          if (!stepCfg.field) return { ok: false, type: action.type, error: 'missing_field' };
          const updater = entity === 'contact' ? updateContact : entity === 'company' ? updateCompany : updateDeal;
          if (stepCfg.field.startsWith('custom.')) {
            const row = (await getDb()
              .prepare(`SELECT custom FROM crm_${entity === 'company' ? 'companies' : `${entity}s`} WHERE id = ? AND user_id = ?`)
              .get(recordId, userId)) as { custom: string } | undefined;
            const custom = parseJsonObject(row?.custom ?? '{}');
            custom[stepCfg.field.slice(7)] = out.text;
            await updater(userId, recordId, { custom }, undefined, '');
          } else {
            await updater(userId, recordId, { [apiFieldKey(stepCfg.field)]: out.text.slice(0, 500) }, undefined, '');
          }
          return { ok: true, type: action.type, result: { field: stepCfg.field, chars: out.text.length } };
        }
        const note = await createActivity(userId, {
          type: 'note',
          subject: 'AI',
          body: out.text.slice(0, 5000),
          contactId: entity === 'contact' ? recordId : ctx.contact?.id ?? null,
          companyId: entity === 'company' ? recordId : ctx.contact?.company_id ?? null,
          dealId: entity === 'deal' ? recordId : null,
        });
        return { ok: true, type: action.type, result: { activityId: note.id, chars: out.text.length } };
      }
      default:
        return { ok: false, type: action.type, error: 'unknown_action' };
    }
  } catch (err) {
    return {
      ok: false,
      type: action.type,
      error: err instanceof Error ? err.message : 'action_error',
    };
  }
}

// ---------- Matching de triggers ----------

function triggerMatches(trigger: WorkflowTrigger, event: WorkflowEvent): boolean {
  if (trigger.type === CRITERIA_TRIGGER) {
    // Criterios: se revisan cuando un registro de esa entidad se crea o cambia.
    const entity = criteriaEntity(trigger.config);
    return event.entity === entity && !!event.entityId && criteriaEventTypes(entity).includes(event.type);
  }
  if (trigger.type !== event.type) return false;
  if (event.type === 'deal_stage_changed' || event.type === 'ticket_stage_changed' || event.type === 'lead_stage_changed') {
    const cfg = trigger.config;
    const from = safeString(cfg.fromStageId);
    const to = safeString(cfg.toStageId);
    const oldStage = safeString(event.payload?.oldStageId);
    const newStage = safeString(event.payload?.newStageId);
    if (from && from !== oldStage) return false;
    if (to && to !== newStage) return false;
  }
  if (event.type === 'form_submitted') {
    const formId = safeString(trigger.config.formId);
    if (formId && formId !== safeString(event.payload?.formId)) return false;
  }
  if (event.type === 'score_changed') {
    // Score elegido en el disparador; sin elegir, el principal (los workflows de antes).
    const wanted = safeString(trigger.config.scoreId);
    if (wanted ? wanted !== safeString(event.payload?.scoreId) : event.payload?.primary === false) return false;
    const raw = trigger.config.threshold;
    const threshold = raw === undefined || raw === null || raw === '' ? null : Number(raw);
    const dir = safeString(trigger.config.direction);
    const direction = dir === 'down' || dir === 'any' ? dir : 'up';
    if (
      !crossesThreshold(
        Number(event.payload?.oldScore ?? 0),
        Number(event.payload?.newScore ?? 0),
        threshold !== null && Number.isFinite(threshold) ? threshold : null,
        direction,
      )
    ) {
      return false;
    }
  }
  // "Propiedad cambiada": registro actualizado con una propiedad elegida.
  if (PROPERTY_TRIGGERS.includes(event.type) && !propertyChangeMatches(trigger.config, event.payload)) return false;
  return true;
}

// ---------- If/else (acción branch) ----------

/**
 * Evalúa la condición de una acción `branch` sobre una propiedad del registro
 * (contacto, empresa o deal del evento; custom con 'custom.<key>').
 */
export async function evaluateBranch(
  userId: string,
  cfg: Record<string, unknown>,
  event: WorkflowEvent,
  ctx: ActionContext,
): Promise<boolean> {
  const op = (BRANCH_OPS as readonly string[]).includes(safeString(cfg.op)) ? safeString(cfg.op) : 'equals';
  if (safeString(cfg.field).trim() === LIST_FIELD) {
    // Pertenencia a lista: el registro de esa entidad (el inscripto o su contacto, empresa o deal).
    const entity = (CONDITION_ENTITIES as readonly string[]).includes(safeString(cfg.entity)) ? (safeString(cfg.entity) as ConditionEntity) : 'contact';
    const id = recordIdFor(entity, event, ctx);
    if (!id) return false;
    const member = await recordInList(userId, safeString(cfg.value).trim(), listEntityFor(entity), id);
    return op === 'not_equals' ? !member : member;
  }
  if (safeString(cfg.field).trim() === ACTIVITY_FIELD) {
    // Actividad reciente del registro de esa entidad (el inscripto o su contacto, empresa, deal o ticket).
    const window = parseActivityValue(cfg.value);
    if (!window) return false;
    const entity = (CONDITION_ENTITIES as readonly string[]).includes(safeString(cfg.entity)) ? (safeString(cfg.entity) as ConditionEntity) : 'contact';
    const id = recordIdFor(entity, event, ctx);
    if (!id) return false;
    const had = await hadRecentActivity(userId, entity, id, window.type, window.days);
    return op === 'not_equals' ? !had : had;
  }
  const found = await branchValue(userId, cfg, event, ctx);
  if (!found) return false;
  return compareCondition(found.value, op, cfg.value);
}

/**
 * ¿Tuvo el registro una actividad de ese tipo en los últimos `days` días?
 * Cuenta como su "Última actividad" (lib/crm-activity-dates.ts): notas,
 * llamadas, reuniones y emails por su alta, y las tareas cuando se
 * completan; también las actividades donde el registro es uno de los
 * asociados extra (crm_activity_links). Solo del workspace.
 */
export async function hadRecentActivity(
  userId: string,
  entity: ConditionEntity,
  id: string,
  type: ActivityCriteriaType,
  days: number,
  at: Date = new Date(),
): Promise<boolean> {
  const since = dbTime(new Date(at.getTime() - days * 24 * 60 * 60 * 1000));
  const typeSql = type === 'any' ? '' : ' AND a.type = ?';
  const typeArgs = type === 'any' ? [] : [type];
  const when = "(CASE WHEN a.type = 'task' THEN a.done_at ELSE a.created_at END) >= ?";
  const db = getDb();
  // El registro principal de la actividad (una consulta por índice) y, si no, uno de los extra.
  const own = await db
    .prepare(`SELECT 1 FROM crm_activities a WHERE a.${entity}_id = ? AND a.user_id = ?${typeSql} AND ${when} LIMIT 1`)
    .get(id, userId, ...typeArgs, since);
  if (own) return true;
  // Las actividades con varios registros solo enlazan contactos, empresas y deals.
  if (entity === 'ticket' || entity === 'lead') return false;
  const linked = await db
    .prepare(
      `SELECT 1 FROM crm_activity_links l JOIN crm_activities a ON a.id = l.activity_id AND a.user_id = l.user_id
        WHERE l.user_id = ? AND l.kind = ? AND l.record_id = ?${typeSql} AND ${when} LIMIT 1`,
    )
    .get(userId, entity, id, ...typeArgs, since);
  return !!linked;
}

/**
 * Valor de la propiedad que mira una rama, en el registro inscripto o en su
 * contacto, empresa o deal. null si no hay registro o propiedad.
 */
async function branchValue(
  userId: string,
  cfg: Record<string, unknown>,
  event: WorkflowEvent,
  ctx: ActionContext,
): Promise<{ value: unknown } | null> {
  const field = safeString(cfg.field);
  if (!field) return null;
  const row = await branchRow(userId, safeString(cfg.entity) || 'contact', event, ctx);
  if (!row) return null;
  return { value: rowValue(row, field) };
}

/** Id del registro inscripto (si es de esa entidad) o de su contacto, empresa o deal. */
function recordIdFor(entity: ConditionEntity, event: WorkflowEvent, ctx: ActionContext): string | undefined {
  if (entity === event.entity) return event.entityId || undefined;
  if (entity === 'ticket') return ctx.ticket?.id;
  if (entity === 'lead') return ctx.lead?.id;
  return entity === 'contact' ? ctx.contact?.id : entity === 'company' ? ctx.company?.id : ctx.deal?.id;
}

const CONDITION_TABLE: Record<ConditionEntity, string> = {
  contact: 'crm_contacts',
  company: 'crm_companies',
  deal: 'crm_deals',
  ticket: 'crm_tickets',
  lead: 'crm_leads',
};

/** Fila del registro inscripto o de su contacto, empresa o deal (del workspace), o null. */
async function branchRow(
  userId: string,
  entityRaw: string,
  event: WorkflowEvent,
  ctx: ActionContext,
): Promise<Record<string, unknown> | null> {
  const entity: ConditionEntity = entityRaw === 'company' || entityRaw === 'deal' || entityRaw === 'ticket' || entityRaw === 'lead' ? entityRaw : 'contact';
  const id = recordIdFor(entity, event, ctx);
  if (!id) return null;
  const table = CONDITION_TABLE[entity];
  const row = (await getDb().prepare(`SELECT * FROM ${table} WHERE id = ? AND user_id = ?`).get(id, userId)) as
    | Record<string, unknown>
    | undefined;
  return row ?? null;
}

/**
 * Rama de varios caminos: el `when` del primer camino que se cumple, o
 * NO_PATH (sin registro también va por "ninguno"), y su número para el registro por acción.
 */
async function evaluateBranchPaths(
  userId: string,
  cfg: Record<string, unknown>,
  event: WorkflowEvent,
  ctx: ActionContext,
): Promise<{ taken: string; path?: number }> {
  const paths = branchPaths(cfg);
  let taken: string;
  if (branchMode(cfg) === 'criteria') {
    // Cada camino mira su propiedad: una lectura por entidad, no por camino.
    const rows = new Map<string, Record<string, unknown> | null>();
    for (const p of paths) {
      for (const c of pathConditions(p).conditions) {
        if (!rows.has(c.entity)) rows.set(c.entity, await branchRow(userId, c.entity, event, ctx));
      }
    }
    taken = pickCriteriaPath(paths, (c) => {
      const row = rows.get(c.entity);
      // Con registro, una propiedad sin valor cuenta como vacía ("está vacía" se cumple).
      return row && c.field ? (rowValue(row, c.field) ?? null) : undefined;
    });
  } else {
    const found = await branchValue(userId, cfg, event, ctx);
    if (!found) return { taken: NO_PATH };
    taken = pickBranchPath(paths, found.value);
  }
  const index = paths.findIndex((p) => `path:${p.id}` === taken);
  return index >= 0 ? { taken, path: index + 1 } : { taken: NO_PATH };
}

// ---------- Runner ----------

/** Estado de una inscripción entre una espera y la siguiente acción. */
interface RunState {
  event: WorkflowEvent;
  /** Rama tomada: Sí/No (si/si no o espera por evento), un camino ('path:<id>' o 'none'), o ninguna. */
  branch: BranchTaken;
  results: ActionResult[];
  /**
   * Cadena con la que empezó la inscripción (workflows ya corridos y
   * profundidad). Se guarda en la espera y se restaura al retomar: si no, dos
   * workflows con espera que se disparan entre sí (A crea un deal que
   * dispara B, que crea uno que dispara A) no terminarían nunca.
   */
  chain?: { depth: number; seen: string[] };
  /** W2: espera por evento en curso (evento y propiedad); al retomar decide la rama. */
  wait?: {
    event: DelayEvent;
    field: string;
    splits?: boolean;
    /** Entrar en una lista: la lista y el registro que tiene que entrar (para revisarlo al vencer el tope). */
    list?: { id: string; entity: RecordEntity; recordId?: string };
  };
  /** W2: espera hasta la fecha de un campo propio: la hora de reanudar no se le muestra a quien no administra. */
  waitFromField?: boolean;
  /** W2: el evento pasó antes del tope. */
  waitMet?: boolean;
}

/**
 * ¿Cumple el registro todos los filtros de inscripción (y el "valor nuevo"
 * del disparador)? Las condiciones se evalúan con las mismas reglas que si/si no.
 */
async function meetsConditions(userId: string, conditions: EnrollCondition[], event: WorkflowEvent, ctx: ActionContext): Promise<boolean> {
  // Todas las de un grupo; alcanza con un grupo (los grupos van unidos por O).
  return matchesFilterGroups(conditions, (c) => evaluateBranch(userId, c as unknown as Record<string, unknown>, event, ctx).catch(() => false));
}

/** Flag reaches_other de una inscripción nueva, con la config del workflow de ahora. */
function reachesOther(workflow: Pick<Workflow, 'settings' | 'actions'>, entity: string): 0 | 1 {
  return conditionsReachOtherEntity(workflow, entity) ? 1 : 0;
}

/**
 * Inscribe el registro del evento en el workflow con una sola sentencia
 * (compare-and-set), así dos eventos a la vez no lo inscriben dos veces:
 * - nunca mientras el registro tiene una inscripción activa (esperando o
 *   corriendo hace menos de STUCK_RUN_MINUTES);
 * - sin reinscripción, nunca si ya estuvo inscripto;
 * - con reinscripción, hasta MAX_ENROLLMENTS_PER_DAY veces en 24 horas.
 * Las corridas manuales (sin registro) no pasan por acá.
 */
async function enroll(userId: string, workflow: Workflow, event: WorkflowEvent, reenroll: boolean): Promise<string | null> {
  const runId = crypto.randomUUID();
  const at = new Date();
  const stuck = dbTime(addMinutes(at, -STUCK_RUN_MINUTES));
  const dayAgo = dbTime(addMinutes(at, -24 * 60));
  const same = 'workflow_id = ? AND trigger_entity = ? AND trigger_entity_id = ?';
  const key = [workflow.id, event.entity, event.entityId];
  const res = await getDb()
    .prepare(
      `INSERT INTO crm_workflow_runs
       (id, workflow_id, user_id, trigger_entity, trigger_entity_id, trigger_type, status, output, started_at, reaches_other)
       SELECT ?, ?, ?, ?, ?, ?, 'running', '{}', ?, ?
       WHERE NOT EXISTS (SELECT 1 FROM crm_workflow_runs WHERE ${same}
                         AND (status = 'waiting' OR (status IN ('running', 'pending') AND COALESCE(resume_at, started_at) > ?)))
         AND (? = 1 OR NOT EXISTS (SELECT 1 FROM crm_workflow_runs WHERE ${same}))
         AND (SELECT COUNT(*) FROM crm_workflow_runs WHERE ${same} AND started_at > ?) < ?`,
    )
    .run(
      runId,
      workflow.id,
      userId,
      event.entity,
      event.entityId,
      event.type,
      dbTime(at),
      reachesOther(workflow, event.entity),
      ...key,
      stuck,
      reenroll ? 1 : 0,
      ...key,
      ...key,
      dayAgo,
      MAX_ENROLLMENTS_PER_DAY,
    );
  return res.changes > 0 ? runId : null;
}

/**
 * Corre las acciones desde `fromPosition`. Una espera deja la corrida en
 * 'waiting' con la próxima posición y el estado; el cron la retoma
 * (resumeWaitingWorkflowRuns). Tope de MAX_RUN_STEPS acciones por
 * inscripción, contando las de antes de cada espera.
 */
async function executeRun(
  userId: string,
  workflow: Workflow,
  runId: string,
  ctx: ActionContext,
  fromPosition: number,
  state: RunState,
  stepsBefore: number,
): Promise<void> {
  const db = getDb();
  const { event } = state;
  const results = [...state.results];
  let failed = results.some((r) => !r.ok);
  let steps = stepsBefore;
  // If/else: una acción `branch` evalúa su condición; las acciones siguientes
  // con config.when = 'yes' | 'no' corren solo en esa rama (las demás siempre).
  // Con varios caminos, when = 'path:<id>' | 'none' (whenAllows).
  let branch: BranchTaken = state.branch;
  const actions = [...workflow.actions].sort((a, b) => a.position - b.position).filter((a) => a.position >= fromPosition);
  const push = (r: ActionResult, position: number) => results.push({ ...r, at: now(), position });
  for (const [i, action] of actions.entries()) {
    if (steps >= MAX_RUN_STEPS) {
      push({ ok: false, type: action.type, error: 'step_cap' }, action.position);
      failed = true;
      break;
    }
    // Sacada a mano (owner o admin) mientras corría: no corre nada más, y
    // lo que ya corrió queda en su registro por acción.
    if (!(await stillRunning(runId))) {
      await db
        .prepare("UPDATE crm_workflow_runs SET output = ?, steps = ? WHERE id = ? AND status = 'unenrolled'")
        .run(JSON.stringify({ event, results }), steps, runId);
      return;
    }
    steps++;
    if (action.type === 'branch') {
      if (isPathsBranch(action.config)) {
        const picked = await evaluateBranchPaths(userId, action.config, event, ctx).catch(() => ({ taken: NO_PATH, path: undefined }));
        branch = picked.taken;
        push(
          { ok: true, type: action.type, result: picked.path ? { branch: 'path', path: picked.path } : { branch: NO_PATH } },
          action.position,
        );
        continue;
      }
      const yes = await evaluateBranch(userId, action.config, event, ctx).catch(() => false);
      branch = yes;
      push({ ok: true, type: action.type, result: { branch: yes ? 'yes' : 'no' } }, action.position);
      continue;
    }
    const when = safeString(action.config.when);
    if (!whenAllows(when, branch)) {
      push({ ok: true, type: action.type, result: { skipped: true } }, action.position);
      continue;
    }
    if (action.type === 'delay') {
      // W2: duración, fecha (propiedad del registro inscripto o del calendario), día y hora, o evento.
      const record = action.config.mode === 'date' ? await recordRow(userId, event) : null;
      const plan = planWait(action.config, new Date(), record);
      if (plan.kind === 'invalid') {
        push({ ok: false, type: action.type, error: plan.error }, action.position);
        failed = true;
        continue;
      }
      if (plan.kind === 'pass') {
        // La fecha ya pasó o el registro no tiene la propiedad: sigue sin esperar.
        push({ ok: true, type: action.type, result: { wait: 'date', passed: true } }, action.position);
        continue;
      }
      // Evento: tiene que pasar en el registro inscripto o en el relacionado de esa entidad.
      const target = plan.kind === 'event' ? waitTarget(plan.list ? plan.list.entity : WAIT_EVENTS[plan.event as WaitEvent], event, ctx) : null;
      if (plan.kind === 'event' && plan.list) {
        // Entrar en una lista: si ya está, sigue enseguida como si hubiera pasado (rama Sí).
        const inList = target ? await recordInList(userId, plan.list.id, listEntityFor(plan.list.entity), target.id).catch(() => false) : false;
        if (inList) {
          push({ ok: true, type: action.type, result: { wait: 'event', met: true } }, action.position);
          if (!safeString(action.config.when)) branch = true;
          continue;
        }
      }
      push(
        {
          ok: true,
          type: action.type,
          result: plan.kind === 'event' ? { wait: 'event' } : plan.mode === 'duration' ? { minutes: plan.minutes } : { wait: plan.mode },
        },
        action.position,
      );
      const next = actions[i + 1];
      if (!next) continue;
      const store = chain.getStore();
      const nextState: RunState = {
        event,
        branch,
        results,
        chain: { depth: store?.depth ?? 1, seen: [...new Set([...(store?.seen ?? []), workflow.id])] },
        ...(plan.kind === 'event'
          ? {
              wait: {
                event: plan.event,
                field: plan.field,
                splits: !safeString(action.config.when),
                ...(plan.list ? { list: { ...plan.list, ...(target ? { recordId: target.id } : {}) } } : {}),
              },
            }
          : {}),
        // Fecha de una propiedad propia: la hora de reanudar la revela; a quien no administra no se le muestra.
        ...(plan.kind === 'until' && plan.mode === 'date' && safeString(action.config.field).trim().startsWith('custom.') && safeString(action.config.dateSource) !== 'calendar'
          ? { waitFromField: true }
          : {}),
      };
      // Solo si sigue corriendo: una inscripción sacada a mano no vuelve a esperar.
      // Sin registro para el evento: espera el tope (y sigue por la rama No).
      await db
        .prepare(
          `UPDATE crm_workflow_runs SET status = 'waiting', resume_at = ?, next_position = ?, state = ?, steps = ?, output = ?, wait_key = ?,
             reaches_other = MAX(COALESCE(reaches_other, 1), ?)
           WHERE id = ? AND status = 'running'`,
        )
        .run(
          dbTime(plan.at),
          next.position,
          JSON.stringify(nextState),
          steps,
          JSON.stringify({ event, results }),
          target ? waitKey(plan.kind === 'event' ? plan.event : '', target.entity, target.id) : null,
          // El flag solo sube: si la config cambió mientras esperaba y ahora mira otro registro, queda marcado.
          reachesOther(workflow, event.entity),
          runId,
        );
      return;
    }
    const result = await executeAction(userId, workflow.id, runId, action, event, ctx);
    push(result, action.position);
    if (!result.ok) failed = true;
  }

  await db
    .prepare(
      `UPDATE crm_workflow_runs SET status = ?, output = ?, finished_at = ?, resume_at = NULL, next_position = NULL, state = '{}', steps = ?,
         reaches_other = CASE WHEN trigger_entity_id = '' THEN reaches_other ELSE MAX(COALESCE(reaches_other, 1), ?) END
       WHERE id = ? AND status = 'running'`,
    )
    .run(failed ? 'failed' : 'done', JSON.stringify({ event, results }), now(), steps, reachesOther(workflow, event.entity), runId);
}

/** Fila del registro inscripto (contacto, empresa o deal) para una espera hasta una de sus fechas. */
async function recordRow(userId: string, event: WorkflowEvent): Promise<Record<string, unknown> | null> {
  if (!(isRecordEntity(event.entity) || isOwnedEntity(event.entity)) || !event.entityId) return null;
  const table = isOwnedEntity(event.entity) ? OWNED_TABLE[event.entity] : RECORD_TABLE[event.entity];
  const row = await getDb().prepare(`SELECT * FROM ${table} WHERE id = ? AND user_id = ?`).get(event.entityId, userId);
  return (row as Record<string, unknown> | undefined) ?? null;
}

/**
 * Registro en el que tiene que pasar el evento esperado: el inscripto si es
 * de esa entidad; si no, el relacionado (el contacto de un deal, etc.).
 */
function waitTarget(entity: RecordEntity, event: WorkflowEvent, ctx: ActionContext): { entity: RecordEntity; id: string } | null {
  if (event.entity === entity && event.entityId) return { entity, id: event.entityId };
  const id = ctx[entity]?.id;
  return id ? { entity, id } : null;
}

/** Registro en el que pasó un evento (un email, en su contacto), para despertar las esperas. */
async function eventRecord(userId: string, event: WorkflowEvent): Promise<{ entity: RecordEntity; id: string } | null> {
  if (!event.entityId) return null;
  if (isRecordEntity(event.entity)) return { entity: event.entity, id: event.entityId };
  if (event.entity !== 'email') return null;
  const fromPayload = safeString(event.payload?.contactId);
  if (fromPayload) return { entity: 'contact', id: fromPayload };
  const row = (await getDb().prepare('SELECT contact_id FROM crm_emails WHERE id = ? AND user_id = ?').get(event.entityId, userId)) as
    | { contact_id: string | null }
    | undefined;
  return row?.contact_id ? { entity: 'contact', id: row.contact_id } : null;
}

/**
 * W2: despierta las inscripciones que esperan este evento en este registro:
 * pasan a retomarse ya (el cron de cada minuto las corre) por la rama Sí.
 * Guardas contra loops: no despierta un workflow que ya corrió en la cadena
 * del evento, y la cadena del evento se suma a la guardada (se conserva al
 * retomar). Compare-and-set: solo una vez, y solo si sigue esperando.
 */
async function wakeWaitingRuns(userId: string, event: WorkflowEvent, parent: { depth: number; seen: ReadonlySet<string> } | undefined): Promise<void> {
  if (!(Object.prototype.hasOwnProperty.call(WAIT_EVENTS, event.type))) return;
  const target = await eventRecord(userId, event);
  if (!target || WAIT_EVENTS[event.type as WaitEvent] !== target.entity) return;
  const db = getDb();
  const rows = (await db
    .prepare(`SELECT id, workflow_id, state FROM crm_workflow_runs WHERE user_id = ? AND status = 'waiting' AND wait_key = ? LIMIT 200`)
    .all(userId, waitKey(event.type, target.entity, target.id))) as Array<{ id: string; workflow_id: string; state: string }>;
  if (!rows.length) return;
  const hidden = waitEventTakesAnyField(event.type) ? (await hiddenForAnyone(userId))[target.entity] : new Set<string>();
  for (const row of rows) {
    if (parent?.seen.has(row.workflow_id)) continue;
    const state = parseJsonObject(row.state);
    const wait = isObjectRecord(state.wait) ? state.wait : null;
    if (!wait || !waitEventMatches({ event: safeString(wait.event), field: safeString(wait.field) }, event, hidden)) continue;
    await wakeRun(row.id, state, parent, waitKey(event.type, target.entity, target.id));
  }
}

/**
 * Despierta una inscripción que esperaba: se retoma ya (el cron de cada
 * minuto la corre) con la espera cumplida. La cadena del evento se suma a la
 * guardada. Compare-and-set: solo una vez, y solo si sigue esperando lo mismo.
 */
async function wakeRun(
  runId: string,
  state: Record<string, unknown>,
  parent: { depth: number; seen: ReadonlySet<string> } | undefined,
  key: string,
): Promise<void> {
  const saved = isObjectRecord(state.chain) ? state.chain : {};
  const seen = Array.isArray(saved.seen) ? (saved.seen as unknown[]).map(safeString).filter(Boolean) : [];
  const merged = {
    depth: Math.min(Math.max(Number(saved.depth) || 1, (parent?.depth ?? 0) + 1), MAX_CHAIN_DEPTH),
    seen: [...new Set([...seen, ...(parent?.seen ?? [])])],
  };
  await getDb()
    .prepare(`UPDATE crm_workflow_runs SET resume_at = ?, state = ?, wait_key = NULL WHERE id = ? AND status = 'waiting' AND wait_key = ?`)
    .run(dbTime(new Date()), JSON.stringify({ ...state, chain: merged, waitMet: true }), runId, key);
}

/**
 * Esperas "hasta que entre en una lista" de estos registros: se despiertan
 * los que ya están en la lista que esperan (estática o dinámica). Se llama
 * con cada evento de un contacto, empresa o deal (un cambio puede sumarlo a
 * una dinámica) y cuando entran en una lista estática. Como las demás
 * esperas, no despierta un workflow que ya corrió en la cadena. Nunca tira.
 */
export async function wakeListWaits(userId: string, entity: string, ids: readonly string[]): Promise<void> {
  if (!isRecordEntity(entity) || !ids.length) return;
  try {
    const parent = chain.getStore();
    if (parent && parent.depth >= MAX_CHAIN_DEPTH) return;
    const db = getDb();
    for (let i = 0; i < ids.length; i += 200) {
      const keys = ids.slice(i, i + 200).map((id) => waitKey(LIST_WAIT_EVENT, entity, id));
      const rows = (await db
        .prepare(
          `SELECT id, workflow_id, state, wait_key FROM crm_workflow_runs
           WHERE user_id = ? AND status = 'waiting' AND wait_key IN (${keys.map(() => '?').join(',')}) LIMIT 500`,
        )
        .all(userId, ...keys)) as Array<{ id: string; workflow_id: string; state: string; wait_key: string }>;
      for (const row of rows) {
        if (parent?.seen.has(row.workflow_id)) continue;
        const state = parseJsonObject(row.state);
        const wait = isObjectRecord(state.wait) ? state.wait : null;
        const list = wait && isObjectRecord(wait.list) ? wait.list : null;
        const recordId = row.wait_key.slice(waitKey(LIST_WAIT_EVENT, entity, '').length);
        if (!list || !safeString(list.id) || !recordId) continue;
        if (!(await recordInList(userId, safeString(list.id), listEntityFor(entity), recordId).catch(() => false))) continue;
        await wakeRun(row.id, state, parent, row.wait_key);
      }
    }
  } catch {
    /* una espera que no se despierta sigue hasta su tope */
  }
}

function waitEventTakesAnyField(type: string): boolean {
  return type === 'contact_updated' || type === 'company_updated' || type === 'deal_updated';
}

/** ¿La inscripción sigue corriendo? (no la sacaron a mano ni la cerró el cron por colgada). */
async function stillRunning(runId: string): Promise<boolean> {
  const row = (await getDb().prepare('SELECT status FROM crm_workflow_runs WHERE id = ?').get(runId)) as { status: string } | undefined;
  return row?.status === 'running';
}

async function runSingleWorkflow(
  userId: string,
  workflow: Workflow,
  event: WorkflowEvent,
  ctx: ActionContext,
  reenroll = workflow.settings.reenroll,
): Promise<void> {
  let runId: string | null;
  if (event.entityId) {
    runId = await enroll(userId, workflow, event, reenroll);
    if (!runId) return;
  } else {
    runId = crypto.randomUUID();
    await getDb()
      .prepare(
        `INSERT INTO crm_workflow_runs
         (id, workflow_id, user_id, trigger_entity, trigger_entity_id, trigger_type, status, output, started_at, reaches_other)
         VALUES (?, ?, ?, ?, ?, ?, 'running', '{}', ?, 0)`,
      )
      .run(runId, workflow.id, userId, event.entity, event.entityId, event.type, now());
  }
  await executeRun(userId, workflow, runId, ctx, 0, { event, branch: null, results: [] }, 0);
}

/**
 * Listas activas (dinámicas) a las que el registro del evento volvió a entrar,
 * como "agregado a la lista" de HubSpot: solo las que miran ("es miembro") los
 * workflows por criterios con reinscripción que este evento revisa. Anota si
 * el registro está o no en cada una (crm_list_seen) y devuelve las que pasaron
 * de afuera a adentro desde la revisión anterior; la primera vez que se lo ve
 * no cuenta como volver. Las estáticas avisan solas (LIST_CHANGED). Nunca tira.
 */
async function rejoinedActiveLists(userId: string, candidates: readonly Workflow[], event: WorkflowEvent): Promise<Set<string>> {
  const out = new Set<string>();
  const entity = event.entity;
  const recordId = event.entityId;
  if (!isRecordEntity(entity) || !recordId || event.payload?.existing) return out;
  const watched = new Set<string>();
  for (const wf of candidates) {
    if (!wf.settings.reenroll || !wf.triggers.some((t) => t.type === CRITERIA_TRIGGER && triggerMatches(t, event))) continue;
    for (const id of memberListIds(wf.settings.filters, entity)) watched.add(id);
  }
  if (!watched.size) return out;
  try {
    const db = getDb();
    const ids = [...watched];
    const active = (await db
      .prepare(`SELECT id FROM crm_lists WHERE user_id = ? AND kind = 'dynamic' AND id IN (${ids.map(() => '?').join(',')})`)
      .all(userId, ...ids)) as Array<{ id: string }>;
    for (const { id } of active) {
      const now = (await recordInList(userId, id, listEntityFor(entity), recordId).catch(() => false)) ? 1 : 0;
      const seen = (await db.prepare('SELECT in_list FROM crm_list_seen WHERE list_id = ? AND record_id = ?').get(id, recordId)) as
        | { in_list: number }
        | undefined;
      if (seen?.in_list === now) continue;
      await db
        .prepare(
          `INSERT INTO crm_list_seen (list_id, record_id, in_list, updated_at) VALUES (?, ?, ?, datetime('now'))
           ON CONFLICT(list_id, record_id) DO UPDATE SET in_list = excluded.in_list, updated_at = excluded.updated_at`,
        )
        .run(id, recordId, now);
      if (seen && now === 1) out.add(id);
    }
  } catch {
    /* sin esto solo se pierde la reinscripción por lista activa */
  }
  return out;
}

/**
 * Cadena de ejecución: una acción (p. ej. update_field) puede disparar otro
 * evento y con él más workflows. Se corta un workflow que ya corrió en la
 * cadena (evita loops A→A y A→B→A) y cualquier cadena más profunda que
 * MAX_CHAIN_DEPTH.
 */
const MAX_CHAIN_DEPTH = 3;
const chain = new AsyncLocalStorage<{ depth: number; seen: ReadonlySet<string> }>();

export async function runWorkflowsForEvent(userId: string, event: WorkflowEvent): Promise<void> {
  const parent = chain.getStore();
  if (parent && parent.depth >= MAX_CHAIN_DEPTH) return;
  // W2: las esperas por este evento se despiertan (en el tope de la cadena no: siguen por el tiempo límite).
  await wakeWaitingRuns(userId, event, parent).catch(() => null);
  // Las que esperan que el registro entre en una lista: un cambio puede sumarlo a una lista dinámica.
  if (event.entityId) await wakeListWaits(userId, event.entity, [event.entityId]);
  const db = getDb();
  const rows = (await db
    .prepare('SELECT * FROM crm_workflows WHERE user_id = ? AND enabled = 1')
    .all(userId)) as CrmWorkflowRow[];
  if (!rows.length) return;

  const triggerRows = (await db
    .prepare(
      `SELECT * FROM crm_workflow_triggers WHERE workflow_id IN (${rows.map(() => '?').join(',')})`,
    )
    .all(...rows.map((r) => r.id))) as CrmWorkflowTriggerRow[];

  const triggerGroups = new Map<string, WorkflowTrigger[]>();
  for (const t of triggerRows) {
    const list = triggerGroups.get(t.workflow_id) ?? [];
    list.push({
      id: t.id,
      type: t.type as TriggerType,
      config: parseJsonObject(t.config),
      position: t.position,
    });
    triggerGroups.set(t.workflow_id, list);
  }

  const workflows: Workflow[] = rows.map((row) => ({
    ...rowToWorkflow(row),
    triggers: triggerGroups.get(row.id) ?? [],
    actions: [],
  }));

  const actionRows = (await db
    .prepare(
      `SELECT * FROM crm_workflow_actions WHERE workflow_id IN (${rows.map(() => '?').join(',')}) ORDER BY position ASC`,
    )
    .all(...rows.map((r) => r.id))) as CrmWorkflowActionRow[];

  const actionGroups = new Map<string, WorkflowAction[]>();
  for (const a of actionRows) {
    const list = actionGroups.get(a.workflow_id) ?? [];
    list.push({
      id: a.id,
      type: a.type as ActionType,
      config: parseJsonObject(a.config),
      position: a.position,
    });
    actionGroups.set(a.workflow_id, list);
  }
  for (const wf of workflows) {
    wf.actions = actionGroups.get(wf.id) ?? [];
  }

  // Criterios de otros registros que miran a este (su contacto, su empresa): se revisan también.
  await recheckRelatedCriteria(userId, event, workflows, parent).catch(() => null);

  const candidates = workflows.filter((wf) => !parent?.seen.has(wf.id) && wf.triggers.some((t) => triggerMatches(t, event)));
  if (!candidates.length) return;
  const ctx = await loadContext(userId, event);
  // Listas activas a las que el registro volvió a entrar con este cambio (antes de los filtros: salir también se anota).
  const rejoined = await rejoinedActiveLists(userId, candidates, event);

  // Filtros de inscripción (AND) y, si el disparador pide un valor nuevo, que
  // alguno de los disparadores que coinciden lo cumpla.
  // Criterios (W3): el disparador solo dice "revisar"; los filtros son los
  // criterios y sin ninguno no inscribe nada. Con reinscripción, un registro
  // que ya estuvo vuelve a entrar solo si cambió una propiedad de los criterios.
  const matching: Array<{ wf: Workflow; reenroll: boolean }> = [];
  for (const wf of candidates) {
    const triggers = wf.triggers.filter((t) => triggerMatches(t, event));
    let byEvent = false;
    let byCriteria = false;
    for (const t of triggers) {
      if (t.type === CRITERIA_TRIGGER) {
        if (wf.settings.filters.length) byCriteria = true;
        continue;
      }
      const cond = PROPERTY_TRIGGERS.includes(t.type) ? triggerValueCondition(event.entity, t.config) : null;
      if (!cond || (await meetsConditions(userId, [cond], event, ctx))) {
        byEvent = true;
        break;
      }
    }
    if (!byEvent && !byCriteria) continue;
    if (!(await meetsConditions(userId, wf.settings.filters, event, ctx))) continue;
    let reenroll = wf.settings.reenroll;
    if (!byEvent && reenroll) {
      if (!isRecordEntity(event.entity) && !isOwnedEntity(event.entity)) reenroll = false;
      else {
        // Volver a una lista activa que miran los criterios cuenta como volver a una estática (LIST_CHANGED).
        const changed = eventChangedFields(event.type, event.payload);
        const back = memberListIds(wf.settings.filters, event.entity).some((id) => rejoined.has(id));
        reenroll =
          criteriaChanged(wf.settings.filters, event.entity, back ? [...changed, LIST_CHANGED] : changed) ||
          associationChanged(wf.settings.filters, event.entity, changed);
      }
    }
    matching.push({ wf, reenroll });
  }

  await Promise.all(
    matching.map(({ wf, reenroll }) =>
      chain
        .run({ depth: (parent?.depth ?? 0) + 1, seen: new Set([...(parent?.seen ?? []), wf.id]) }, () =>
          runSingleWorkflow(userId, wf, event, ctx, reenroll),
        )
        .catch(() => null),
    ),
  );
}

/**
 * Registros de `entity` cuyos criterios pueden mirar al registro que cambió
 * (`changed`): los contactos de una empresa, los deals de una empresa o de un
 * contacto, la empresa de un contacto. Es un superconjunto: después se
 * confirma con el mismo contexto que usan las condiciones.
 */
async function relatedCandidates(userId: string, changed: ConditionEntity, changedId: string, entity: CriteriaEntity): Promise<string[]> {
  const db = getDb();
  const ids = (sql: string, ...args: string[]) =>
    (db.prepare(sql).all(...args) as Promise<Array<{ id: string }>>).then((rows) => rows.map((r) => r.id));
  if (changed === 'company' && entity === 'contact') {
    return ids(`SELECT id FROM crm_contacts WHERE user_id = ? AND company_id = ? ORDER BY created_at LIMIT ${MAX_RELATED_RECHECK}`, userId, changedId);
  }
  if (changed === 'company' && entity === 'deal') {
    return ids(
      `SELECT d.id FROM crm_deals d WHERE d.user_id = ? AND (
         d.id IN (SELECT deal_id FROM crm_deal_companies WHERE company_id = ?)
         OR d.id IN (SELECT dc.deal_id FROM crm_deal_contacts dc JOIN crm_contacts c ON c.id = dc.contact_id WHERE c.company_id = ?))
       ORDER BY d.created_at LIMIT ${MAX_RELATED_RECHECK}`,
      userId,
      changedId,
      changedId,
    );
  }
  if (changed === 'contact' && entity === 'company') {
    return ids('SELECT co.id FROM crm_contacts c JOIN crm_companies co ON co.id = c.company_id AND co.user_id = c.user_id WHERE c.id = ? AND c.user_id = ?', changedId, userId);
  }
  if (isOwnedEntity(entity) && (changed === 'contact' || changed === 'company')) {
    // El contacto principal del ticket o lead; la empresa principal o, sin empresa, la del contacto.
    const table = OWNED_TABLE[entity];
    return changed === 'contact'
      ? ids(`SELECT id FROM ${table} WHERE user_id = ? AND contact_id = ? ORDER BY created_at LIMIT ${MAX_RELATED_RECHECK}`, userId, changedId)
      : ids(
          `SELECT t.id FROM ${table} t WHERE t.user_id = ? AND (t.company_id = ?
             OR (t.company_id IS NULL AND t.contact_id IN (SELECT id FROM crm_contacts WHERE company_id = ? AND user_id = t.user_id)))
           ORDER BY t.created_at LIMIT ${MAX_RELATED_RECHECK}`,
          userId,
          changedId,
          changedId,
        );
  }
  if (changed === 'contact' && entity === 'deal') {
    return ids(
      `SELECT d.id FROM crm_deal_contacts dc JOIN crm_deals d ON d.id = dc.deal_id WHERE dc.contact_id = ? AND d.user_id = ? ORDER BY d.created_at LIMIT ${MAX_RELATED_RECHECK}`,
      changedId,
      userId,
    );
  }
  return [];
}

/**
 * Un contacto o una empresa cambió una propiedad (o entró o salió de una
 * lista) que miran los criterios de un workflow sobre otra entidad, como en
 * HubSpot cuando los criterios usan propiedades de un registro asociado: se
 * revisan los criterios de cada registro que lo tiene como contacto o empresa
 * (hasta MAX_RELATED_RECHECK). Con reinscripción, el registro vuelve a
 * entrar porque cambió una propiedad de sus criterios. Las revisiones que
 * esto dispara no revisan a su vez a otros (un solo salto). Nunca tira.
 */
async function recheckRelatedCriteria(
  userId: string,
  event: WorkflowEvent,
  workflows: readonly Workflow[],
  parent: { depth: number; seen: ReadonlySet<string> } | undefined,
): Promise<void> {
  const changedEntity = event.entity as ConditionEntity;
  const targets = RELATED_RECHECK[changedEntity];
  if (!targets || !event.entityId || event.payload?.relatedEntity || event.payload?.existing) return;
  const own = criteriaEventTypes(changedEntity).filter((t) => t !== `${changedEntity}_created`);
  if (!own.includes(event.type)) return;
  const changed = eventChangedFields(event.type, event.payload);
  for (const entity of targets) {
    const watching = workflows.filter(
      (wf) =>
        !parent?.seen.has(wf.id) &&
        wf.triggers.some((t) => t.type === CRITERIA_TRIGGER && criteriaEntity(t.config) === entity) &&
        relatedCriteriaChanged(wf.settings.filters, entity, changedEntity, changed),
    );
    if (!watching.length) continue;
    for (const id of await relatedCandidates(userId, changedEntity, event.entityId, entity)) {
      const related: WorkflowEvent = {
        type: CRITERIA_TRIGGER,
        entity,
        entityId: id,
        payload: { changed, relatedEntity: changedEntity, relatedId: event.entityId },
      };
      const ctx = await loadContext(userId, related);
      // Solo si sus condiciones miran a este registro (p. ej. el primer contacto de la empresa).
      if (recordIdFor(changedEntity, related, ctx) !== event.entityId) continue;
      for (const wf of watching) {
        if (!(await meetsConditions(userId, wf.settings.filters, related, ctx))) continue;
        await chain
          .run({ depth: (parent?.depth ?? 0) + 1, seen: new Set([...(parent?.seen ?? []), wf.id]) }, () =>
            runSingleWorkflow(userId, wf, related, ctx, wf.settings.reenroll),
          )
          .catch(() => null);
      }
    }
  }
}

/** Ejecución manual desde la UI: corre solo este workflow (sin registro asociado). */
export async function runWorkflowManually(userId: string, workflow: Workflow): Promise<void> {
  const event: WorkflowEvent = { type: 'manual', entity: 'deal', entityId: '' };
  await chain.run({ depth: 1, seen: new Set([workflow.id]) }, () => runSingleWorkflow(userId, workflow, event, {}));
}

/**
 * Cron de cada minuto: retoma las inscripciones cuya espera venció, solo de
 * workflows prendidos. Un workflow apagado deja sus inscripciones esperando
 * con su estado y siguen cuando se vuelve a prender. Claim por fila
 * (status 'waiting' → 'running' con compare-and-set): dos crons a la vez no
 * corren la misma.
 */
export async function resumeWaitingWorkflowRuns(opts: { limit?: number; budgetMs?: number } = {}): Promise<{ resumed: number }> {
  const db = getDb();
  const start = Date.now();
  const at = dbTime(new Date());
  // Corridas que quedaron en 'running' (la función se cortó a mitad de camino): fallan para no colgarse para siempre.
  await db
    .prepare(
      `UPDATE crm_workflow_runs SET status = 'failed', finished_at = ?, resume_at = NULL, next_position = NULL, state = '{}'
       WHERE status = 'running' AND COALESCE(resume_at, started_at) < ?`,
    )
    .run(at, dbTime(addMinutes(new Date(), -STUCK_RUN_MINUTES)));
  const rows = (await db
    .prepare(
      `SELECT r.id, r.user_id, r.workflow_id, r.next_position, r.state, r.steps, r.resume_at, r.wait_key FROM crm_workflow_runs r
       JOIN crm_workflows w ON w.id = r.workflow_id AND w.user_id = r.user_id AND w.enabled = 1
       WHERE r.status = 'waiting' AND r.resume_at <= ?
       ORDER BY r.resume_at ASC LIMIT ?`,
    )
    .all(at, Math.min(Math.max(opts.limit ?? 50, 1), 500))) as Array<{
    id: string;
    user_id: string;
    workflow_id: string;
    next_position: number | null;
    state: string;
    steps: number | null;
    resume_at: string | null;
    wait_key: string | null;
  }>;
  let resumed = 0;
  for (const row of rows) {
    if (opts.budgetMs && Date.now() - start > opts.budgetMs) break;
    const claim = await db
      // resume_at pasa a ser la hora del claim: el guard de enroll la usa para saber que sigue activa.
      .prepare("UPDATE crm_workflow_runs SET status = 'running', resume_at = ?, wait_key = NULL WHERE id = ? AND status = 'waiting' AND resume_at <= ?")
      .run(dbTime(new Date()), row.id, at);
    if (!claim.changes) continue;
    try {
      const workflow = await getWorkflow(row.user_id, row.workflow_id);
      if (!workflow?.enabled) {
        // Lo apagaron entre la lectura y el claim: vuelve a esperar sin perder nada.
        // Con su hora y su espera por evento de antes (si no, se perdería el evento y seguiría antes de tiempo).
        await db
          .prepare("UPDATE crm_workflow_runs SET status = 'waiting', resume_at = ?, wait_key = ? WHERE id = ? AND status = 'running'")
          .run(row.resume_at, row.wait_key, row.id);
        continue;
      }
      // El estado de después del claim: un evento pudo despertarla entre la lectura y el claim (W2).
      const fresh = (await db.prepare('SELECT state FROM crm_workflow_runs WHERE id = ?').get(row.id)) as { state: string } | undefined;
      const parsed = parseJsonObject(fresh?.state ?? row.state);
      const event = parsed.event as WorkflowEvent | undefined;
      if (!event || !event.type) throw new Error('bad_state');
      const results = Array.isArray(parsed.results) ? (parsed.results as ActionResult[]) : [];
      let branch: BranchTaken = parseBranchTaken(parsed.branch);
      if (isObjectRecord(parsed.wait)) {
        // W2: después de esperar un evento, Sí si pasó y No si se venció el tope (como HubSpot). Solo una
        // espera que corre siempre abre las ramas; una que corre dentro de una rama sigue la del si/si no.
        let met = parsed.waitMet === true;
        // Entrar en una lista: al vencer el tope se mira una vez más (una lista dinámica pudo sumarlo sin un evento).
        const list = isObjectRecord(parsed.wait.list) ? parsed.wait.list : null;
        if (!met && list && safeString(list.id) && safeString(list.recordId) && isRecordEntity(safeString(list.entity))) {
          met = await recordInList(row.user_id, safeString(list.id), listEntityFor(safeString(list.entity) as RecordEntity), safeString(list.recordId)).catch(() => false);
        }
        if (parsed.wait.splits !== false) branch = met;
        const last = results[results.length - 1];
        if (last && last.type === 'delay') last.result = { ...(isObjectRecord(last.result) ? last.result : {}), met };
      }
      const state: RunState = {
        event,
        branch,
        chain: isObjectRecord(parsed.chain) ? (parsed.chain as RunState['chain']) : undefined,
        results,
      };
      // Si el registro ya no existe (borrado o en la papelera), la inscripción termina.
      if (isRecordEntity(event.entity) && event.entityId) {
        const exists = await db.prepare(`SELECT 1 FROM ${RECORD_TABLE[event.entity]} WHERE id = ? AND user_id = ?`).get(event.entityId, row.user_id);
        if (!exists) {
          await db
            .prepare("UPDATE crm_workflow_runs SET status = 'done', finished_at = ?, resume_at = NULL, next_position = NULL, state = '{}' WHERE id = ?")
            .run(now(), row.id);
          continue;
        }
      }
      const ctx = await loadContext(row.user_id, event);
      const saved = isObjectRecord(parsed.chain) ? parsed.chain : {};
      const seen = Array.isArray(saved.seen) ? (saved.seen as unknown[]).map(safeString).filter(Boolean) : [];
      const depth = Math.min(Math.max(Number(saved.depth) || 1, 1), MAX_CHAIN_DEPTH);
      await chain.run({ depth, seen: new Set([...seen, workflow.id]) }, () =>
        executeRun(row.user_id, workflow, row.id, ctx, Number(row.next_position ?? 0), state, Number(row.steps ?? 0)),
      );
      resumed++;
    } catch {
      await db
        .prepare("UPDATE crm_workflow_runs SET status = 'failed', finished_at = ?, resume_at = NULL WHERE id = ? AND status = 'running'")
        .run(now(), row.id)
        .catch(() => null);
    }
  }
  return { resumed };
}

// ---------- Emails transaccionales desde el CRM ----------

export interface SendCrmEmailInput {
  recordType: 'contact' | 'company' | 'deal';
  recordId: string;
  to: string;
  subject: string;
  body: string;
  fromEmail: string;
}

/**
 * Contacto al que queda asociado un email que se manda desde un contacto, una
 * empresa o un deal: el primero que la persona que envía puede ver (nunca uno
 * que no ve: el email, su thread y su actividad quedarían en ese contacto).
 * null si no ve ninguno.
 */
async function resolveContactIdForEmail(
  userId: string,
  recordType: 'contact' | 'company' | 'deal',
  recordId: string,
  scope: OwnerScope | undefined,
): Promise<string | null> {
  let ids: string[];
  if (recordType === 'contact') ids = [recordId];
  else if (recordType === 'deal') {
    const rows = (await getDb()
      .prepare(
        `SELECT dc.contact_id FROM crm_deal_contacts dc
         JOIN crm_deals d ON d.id = dc.deal_id
         WHERE dc.deal_id = ? AND d.user_id = ? ORDER BY dc.rowid ASC LIMIT 200`,
      )
      .all(recordId, userId)) as Array<{ contact_id: string }>;
    ids = rows.map((r) => r.contact_id);
  } else {
    const rows = (await getDb()
      .prepare('SELECT id FROM crm_contacts WHERE company_id = ? AND user_id = ? ORDER BY created_at ASC LIMIT 200')
      .all(recordId, userId)) as Array<{ id: string }>;
    ids = rows.map((r) => r.id);
  }
  const visible = await visibleRecordIds(userId, 'crm_contacts', ids, scope);
  return ids.find((id) => visible.has(id)) ?? null;
}

/** Alcance de registros de quien envía (null: ve todo; sin lugar en el workspace: nada). */
async function senderScope(workspaceId: string, senderId: string): Promise<OwnerScope> {
  const role = await workspacePersonRole(workspaceId, senderId);
  if (!role) return [];
  return ownerScopeFor({ workspaceId, personId: senderId, role });
}

/**
 * Lo que sendCrmEmailAndSave revisa antes de mandar, sin mandar: que quien envía vea el registro y que haya un contacto
 * suyo al que asociar el email. Para programar un email (lib/crm-email-scheduled.ts) sin esperar al envío para avisar.
 */
export async function emailRecordCheck(
  userId: string,
  senderId: string,
  recordType: 'contact' | 'company' | 'deal' | 'ticket',
  recordId: string,
  to = '',
): Promise<'ok' | 'not_found' | 'missing_contact'> {
  const scope = await senderScope(userId, senderId);
  if (recordType === 'ticket') {
    if (!(await canSeeOwnedRow(userId, 'crm_tickets', recordId, scope ?? undefined))) return 'not_found';
    const { ticketEmailContact } = await import('./crm-ticket-contacts');
    return (await ticketEmailContact(userId, recordId, to, scope ?? undefined)) ? 'ok' : 'missing_contact';
  }
  if (!(await visibleRecordIds(userId, RECORD_TABLE[recordType], [recordId], scope)).has(recordId)) return 'not_found';
  return (await resolveContactIdForEmail(userId, recordType, recordId, scope)) ? 'ok' : 'missing_contact';
}

/**
 * Manda un email desde una ficha y lo deja registrado. Desde un ticket (como en la ficha de un ticket de HubSpot) va
 * a uno de sus contactos (lib/crm-ticket-contacts.ts) y la actividad queda en el timeline del ticket y en el del
 * contacto; los adjuntos son archivos del ticket.
 */
export async function sendCrmEmailAndSave(
  userId: string,
  input: Omit<SendCrmEmailInput, 'recordType'> & {
    recordType: SendCrmEmailInput['recordType'] | 'ticket';
    senderId: string;
    tracking?: boolean;
    threadId?: string | null;
    inReplyTo?: string | null;
    cc?: string | null;
    bcc?: string | null;
    signature?: boolean;
    bodyFormat?: 'text' | 'md';
    /** Ids de archivos del registro (su tarjeta Archivos) para adjuntar. */
    attachments?: string[];
  },
): Promise<{ ok: boolean; email?: CrmEmailRow; via?: 'gmail' | 'outlook' | 'system'; error?: string }> {
  const { recordType, recordId, to, subject, body, fromEmail } = input;
  if (!to) return { ok: false, error: 'missing_recipient' };

  // El registro desde el que se manda tiene que ser uno que la persona ve (si no, como si no existiera).
  const scope = await senderScope(userId, input.senderId);
  let contactId: string | null;
  if (recordType === 'ticket') {
    if (!(await canSeeOwnedRow(userId, 'crm_tickets', recordId, scope ?? undefined))) return { ok: false, error: 'not_found' };
    const { ticketEmailContact } = await import('./crm-ticket-contacts');
    contactId = await ticketEmailContact(userId, recordId, to, scope ?? undefined);
  } else {
    if (!(await visibleRecordIds(userId, RECORD_TABLE[recordType], [recordId], scope)).has(recordId)) return { ok: false, error: 'not_found' };
    contactId = await resolveContactIdForEmail(userId, recordType, recordId, scope);
  }
  if (!contactId) return { ok: false, error: 'missing_contact' };

  const { sendCrmEmail, threadReplyInfo } = await import('./crm-email');
  // Responder en un thread: solo uno cuyos emails ve todos quien envía (suyos o de contactos que ve);
  // si no, como si no existiera. El In-Reply-To sale del thread, no de quien llama.
  let reply: { threadId: string; inReplyTo: string; references: string } | null = null;
  if (input.threadId) {
    reply = await threadReplyInfo(userId, input.threadId, scope ?? undefined, input.senderId);
    if (!reply) return { ok: false, error: 'not_found' };
  }
  // Adjuntos: archivos de ese mismo registro. Uno que no lo es corta el envío.
  let attachments: { files: import('./crm-email-attachments').OutgoingAttachment[]; stored: import('./crm-email-attachments').StoredEmailAttachment[] } | undefined;
  if (input.attachments?.length) {
    const { resolveEmailAttachments } = await import('./crm-email-attachments');
    const resolved = await resolveEmailAttachments(userId, { type: recordType, id: recordId }, input.attachments);
    if (!resolved.ok) return { ok: false, error: resolved.error };
    attachments = { files: resolved.files, stored: resolved.stored };
  }
  // Imágenes del cuerpo: las subidas para este mismo registro viajan dentro del email.
  const bodyImages =
    input.bodyFormat === 'md' && body.includes('![')
      ? await (await import('./crm-email-body-images')).bodyInlineImages(userId, { type: recordType, id: recordId }, body)
      : undefined;
  const res = await sendCrmEmail(userId, {
    senderId: input.senderId,
    senderEmail: fromEmail,
    contactId,
    to,
    attachments,
    bodyImages,
    cc: input.cc ?? null,
    bcc: input.bcc ?? null,
    signature: input.signature === true,
    subject,
    body,
    bodyFormat: input.bodyFormat === 'md' ? 'md' : 'text',
    tracking: input.tracking,
    threadId: reply?.threadId ?? null,
    inReplyTo: reply?.inReplyTo || null,
    references: reply?.references || null,
    dealId: recordType === 'deal' ? recordId : null,
    companyId: recordType === 'company' ? recordId : null,
    ticketId: recordType === 'ticket' ? recordId : null,
  });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, email: res.email, via: res.via };
}
