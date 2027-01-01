/**
 * CRM — objeto Tickets con su propio pipeline (como los tickets de HubSpot
 * Service Hub). Server-only.
 *
 * Un ticket es un pedido de soporte de un cliente: nombre, descripción,
 * etapa del pipeline de tickets (crm_ticket_stages, abierta o cerrada),
 * prioridad, owner, fuente (email, chat, teléfono, formulario u otra),
 * contacto, empresa y negocio asociados, campos propios (entidad 'tickets')
 * y su timeline. Al pasar a una etapa cerrada guarda la fecha de cierre; al
 * volver a una abierta la borra.
 *
 * Los tickets de Lines (lib/groups-tickets.ts) son otra cosa: nacen de un
 * mensaje de un chat, con estados fijos y vencimientos. Estos son registros
 * del CRM con la misma visibilidad por owner y equipos que leads y negocios.
 */
import { getDb, type CrmTicketPipelineRow, type CrmTicketRow, type CrmTicketStageRow, type Db } from './db';
import { assertRefs, CrmRefError } from './crm-refs';
import { trashRecords } from './crm-trash';
import { ownerScopeSql, type OwnerScope, scopeAnd } from './crm-visibility';
import { maskPrivateRef, maskPrivateRefs, PRIVATE_REFS, type PrivateRefFlags } from './crm-record-scope';
import { changedFields } from './crm-workflow-rules';
import { appendAdvancedFilters, scopedListFilterFields } from './crm';
import type { FilterEnv, FilterFieldType, FilterModel } from './crm-filters';
import {
  CRM_TICKET_PRIORITIES,
  DEFAULT_TICKET_STAGES,
  TICKET_SORTS,
  TICKET_STAGE_KINDS,
  type CrmTicketPriority,
  type CrmTicketSource,
  type TicketStageKind,
} from './crm-tickets-shared';
import { getTicketSlaPolicy, SLA_FILTERS, slaFilterSql, toDbTime, type SlaFilter, type SlaPolicy } from './crm-ticket-sla';

export * from './crm-tickets-shared';

const DEFAULT_NAMES: Record<string, string> = {
  new: 'New',
  waiting_contact: 'Waiting on contact',
  waiting_us: 'Waiting on us',
  closed: 'Closed',
};
const DEFAULT_PIPELINE_NAME = 'Support';

function now(): string {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

type TicketEventType = 'ticket_created' | 'ticket_updated' | 'ticket_stage_changed' | 'ticket_closed';

/**
 * Corre los workflows de tickets (creado, propiedad cambiada, etapa cambiada,
 * cerrado). Import dinámico: crm-workflows importa este módulo. Nunca tira:
 * un workflow roto no frena el guardado del ticket.
 */
async function fireTicketEvents(workspaceId: string, id: string, events: Array<{ type: TicketEventType; payload?: Record<string, unknown> }>): Promise<void> {
  if (!events.length) return;
  try {
    const { runWorkflowsForEvent } = await import('./crm-workflows');
    for (const e of events) await runWorkflowsForEvent(workspaceId, { type: e.type, entity: 'ticket', entityId: id, payload: e.payload });
  } catch {
    /* no debe bloquear la operación principal */
  }
}

/** El orden en el tablero y la fecha de cierre (la pone la etapa) no son cambios de propiedad para un workflow. */
const NOT_TICKET_CHANGES = new Set(['position', 'closed_at']);

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (m) => `\\${m}`);
}

// ---------- Pipelines y etapas ----------

/** Pipeline con el que arranca un workspace (id determinístico: dos requests a la vez no siembran dos). */
export function defaultTicketPipelineId(workspaceId: string): string {
  return `${workspaceId}:ticket-pipeline:default`;
}

export type TicketPipeline = CrmTicketPipelineRow & { stages: CrmTicketStageRow[] };

/** Nombres para sembrar: el del pipeline (`pipeline`) y los de las etapas de fábrica (por su clave). */
export type TicketSeedNames = Partial<Record<string, string>>;

const STAGES_ORDERED = `
  SELECT s.* FROM crm_ticket_stages s
  LEFT JOIN crm_ticket_pipelines p ON p.id = s.pipeline_id
  WHERE s.user_id = ?
  ORDER BY COALESCE(p.position, 0) ASC, p.created_at ASC, p.id ASC, s.position ASC, s.name ASC`;

async function rawPipelines(workspaceId: string, db: Db): Promise<CrmTicketPipelineRow[]> {
  return (await db
    .prepare('SELECT * FROM crm_ticket_pipelines WHERE user_id = ? ORDER BY position ASC, created_at ASC, id ASC')
    .all(workspaceId)) as CrmTicketPipelineRow[];
}

/**
 * Pipelines de tickets del workspace con sus etapas, en orden. La primera vez
 * siembra el pipeline de fábrica con las etapas de HubSpot, con `names`
 * (traducidos por la página que los pide) o en inglés.
 */
export async function ensureTicketPipelines(workspaceId: string, names: TicketSeedNames = {}, db: Db = getDb()): Promise<TicketPipeline[]> {
  let pipelines = await rawPipelines(workspaceId, db);
  let stages = (await db.prepare(STAGES_ORDERED).all(workspaceId)) as CrmTicketStageRow[];
  if (!pipelines.length || !stages.length || stages.some((s) => !s.pipeline_id)) {
    const def = defaultTicketPipelineId(workspaceId);
    await db
      .prepare('INSERT OR IGNORE INTO crm_ticket_pipelines (id, user_id, name, position) VALUES (?, ?, ?, 0)')
      .run(def, workspaceId, names.pipeline || DEFAULT_PIPELINE_NAME);
    // Etapas de antes de los pipelines (o sembradas sin él): al de fábrica.
    await db.prepare('UPDATE crm_ticket_stages SET pipeline_id = ? WHERE user_id = ? AND pipeline_id IS NULL').run(def, workspaceId);
    if (!stages.length) {
      for (const [i, s] of DEFAULT_TICKET_STAGES.entries()) {
        await db
          .prepare('INSERT OR IGNORE INTO crm_ticket_stages (id, user_id, pipeline_id, name, position, kind) VALUES (?, ?, ?, ?, ?, ?)')
          .run(`${workspaceId}:ticket:${s.key}`, workspaceId, def, names[s.key] || DEFAULT_NAMES[s.key], i, s.kind);
      }
    }
    pipelines = await rawPipelines(workspaceId, db);
    stages = (await db.prepare(STAGES_ORDERED).all(workspaceId)) as CrmTicketStageRow[];
  }
  return pipelines.map((p) => ({ ...p, stages: stages.filter((s) => s.pipeline_id === p.id) }));
}

/** Pipelines de tickets con sus etapas, en orden, sin sembrar nada (vacío si el workspace nunca abrió Tickets). */
export async function listTicketPipelines(workspaceId: string, db: Db = getDb()): Promise<TicketPipeline[]> {
  const [pipelines, stages] = await Promise.all([rawPipelines(workspaceId, db), listTicketStages(workspaceId, db)]);
  return pipelines.map((p) => ({ ...p, stages: stages.filter((s) => s.pipeline_id === p.id) }));
}

/** Todas las etapas del workspace (de todos los pipelines, en orden); siembra la primera vez. */
export async function ensureTicketStages(workspaceId: string, names: TicketSeedNames = {}, db: Db = getDb()): Promise<CrmTicketStageRow[]> {
  return (await ensureTicketPipelines(workspaceId, names, db)).flatMap((p) => p.stages);
}

export async function listTicketStages(workspaceId: string, db: Db = getDb()): Promise<CrmTicketStageRow[]> {
  return (await db.prepare(STAGES_ORDERED).all(workspaceId)) as CrmTicketStageRow[];
}

async function getStage(workspaceId: string, id: string, db: Db): Promise<CrmTicketStageRow | null> {
  return ((await db.prepare('SELECT * FROM crm_ticket_stages WHERE id = ? AND user_id = ?').get(id, workspaceId)) as
    | CrmTicketStageRow
    | undefined) ?? null;
}

async function getPipeline(workspaceId: string, id: string, db: Db): Promise<CrmTicketPipelineRow | null> {
  return ((await db.prepare('SELECT * FROM crm_ticket_pipelines WHERE id = ? AND user_id = ?').get(id, workspaceId)) as
    | CrmTicketPipelineRow
    | undefined) ?? null;
}

/**
 * Pipeline nuevo (al final), con las etapas de fábrica o las que se pasen.
 * Como en HubSpot, nace con etapas para poder usarse enseguida.
 */
export async function createTicketPipeline(
  workspaceId: string,
  data: { name: string; stages?: Array<{ name: string; kind?: TicketStageKind }> },
  db: Db = getDb(),
): Promise<TicketPipeline> {
  await ensureTicketPipelines(workspaceId, {}, db);
  const max = (await db
    .prepare('SELECT COALESCE(MAX(position), -1) AS m FROM crm_ticket_pipelines WHERE user_id = ?')
    .get(workspaceId)) as { m: number };
  const id = crypto.randomUUID();
  await db
    .prepare('INSERT INTO crm_ticket_pipelines (id, user_id, name, position, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(id, workspaceId, data.name.trim(), max.m + 1, now());
  const seed = data.stages?.length
    ? data.stages
    : DEFAULT_TICKET_STAGES.map((s) => ({ name: DEFAULT_NAMES[s.key], kind: s.kind }));
  for (const [i, s] of seed.entries()) {
    await db
      .prepare('INSERT INTO crm_ticket_stages (id, user_id, pipeline_id, name, position, kind) VALUES (?, ?, ?, ?, ?, ?)')
      .run(crypto.randomUUID(), workspaceId, id, s.name.trim(), i, s.kind ?? 'open');
  }
  return (await ensureTicketPipelines(workspaceId, {}, db)).find((p) => p.id === id)!;
}

export async function updateTicketPipeline(
  workspaceId: string,
  id: string,
  data: { name?: string; position?: number },
  db: Db = getDb(),
): Promise<CrmTicketPipelineRow | null> {
  if (!(await getPipeline(workspaceId, id, db))) return null;
  const sets: Array<[string, string | number]> = [];
  if (data.name !== undefined) sets.push(['name', data.name.trim()]);
  if (data.position !== undefined) sets.push(['position', data.position]);
  if (sets.length) {
    await db
      .prepare(`UPDATE crm_ticket_pipelines SET ${sets.map(([c]) => `${c} = ?`).join(', ')} WHERE id = ? AND user_id = ?`)
      .run(...sets.map(([, v]) => v), id, workspaceId);
  }
  return getPipeline(workspaceId, id, db);
}

export type DeleteTicketPipelineResult = { ok: true } | { ok: false; reason: 'not_found' | 'not_empty' | 'last' };

/** Borra un pipeline sin tickets (como HubSpot: primero se mueven) y sus etapas. Siempre queda uno. */
export async function deleteTicketPipeline(workspaceId: string, id: string, db: Db = getDb()): Promise<DeleteTicketPipelineResult> {
  if (!(await getPipeline(workspaceId, id, db))) return { ok: false, reason: 'not_found' };
  const used = await db
    .prepare('SELECT 1 FROM crm_tickets t JOIN crm_ticket_stages s ON s.id = t.stage_id WHERE t.user_id = ? AND s.pipeline_id = ? LIMIT 1')
    .get(workspaceId, id);
  if (used) return { ok: false, reason: 'not_empty' };
  const count = (await db.prepare('SELECT COUNT(*) AS n FROM crm_ticket_pipelines WHERE user_id = ?').get(workspaceId)) as { n: number };
  if (count.n <= 1) return { ok: false, reason: 'last' };
  await db.prepare('DELETE FROM crm_ticket_stages WHERE user_id = ? AND pipeline_id = ?').run(workspaceId, id);
  await db.prepare('DELETE FROM crm_ticket_pipelines WHERE id = ? AND user_id = ?').run(id, workspaceId);
  return { ok: true };
}

/** Etapa nueva al final de un pipeline (sin `pipelineId`, el primero). null si el pipeline no es del workspace. */
export async function createTicketStage(
  workspaceId: string,
  data: { name: string; kind?: TicketStageKind; pipelineId?: string },
  db: Db = getDb(),
): Promise<CrmTicketStageRow | null> {
  const pipelines = await ensureTicketPipelines(workspaceId, {}, db);
  const pipeline = data.pipelineId ? pipelines.find((p) => p.id === data.pipelineId) : pipelines[0];
  if (!pipeline) return null;
  const max = (await db
    .prepare('SELECT COALESCE(MAX(position), -1) AS m FROM crm_ticket_stages WHERE user_id = ? AND pipeline_id = ?')
    .get(workspaceId, pipeline.id)) as { m: number };
  const id = crypto.randomUUID();
  await db
    .prepare('INSERT INTO crm_ticket_stages (id, user_id, pipeline_id, name, position, kind) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, workspaceId, pipeline.id, data.name, max.m + 1, data.kind ?? 'open');
  return getStage(workspaceId, id, db);
}

/**
 * Cambia nombre, tipo o posición. Si el tipo cambia, los tickets de la etapa
 * siguen la regla de siempre: cerrada pone la fecha de cierre a los que no la
 * tienen, abierta la borra.
 */
export async function updateTicketStage(
  workspaceId: string,
  id: string,
  data: { name?: string; kind?: TicketStageKind; position?: number },
  db: Db = getDb(),
): Promise<CrmTicketStageRow | null> {
  const existing = await getStage(workspaceId, id, db);
  if (!existing) return null;
  const sets: Array<[string, string | number]> = [];
  if (data.name !== undefined) sets.push(['name', data.name]);
  if (data.kind !== undefined) sets.push(['kind', data.kind]);
  if (data.position !== undefined) sets.push(['position', data.position]);
  if (sets.length) {
    await db
      .prepare(`UPDATE crm_ticket_stages SET ${sets.map(([c]) => `${c} = ?`).join(', ')} WHERE id = ? AND user_id = ?`)
      .run(...sets.map(([, v]) => v), id, workspaceId);
  }
  if (data.kind !== undefined && data.kind !== existing.kind) {
    if (data.kind === 'closed') {
      await db
        .prepare('UPDATE crm_tickets SET closed_at = ? WHERE user_id = ? AND stage_id = ? AND closed_at IS NULL')
        .run(now(), workspaceId, id);
    } else {
      await db.prepare('UPDATE crm_tickets SET closed_at = NULL WHERE user_id = ? AND stage_id = ?').run(workspaceId, id);
    }
  }
  return getStage(workspaceId, id, db);
}

export type DeleteTicketStageResult = { ok: true } | { ok: false; reason: 'not_found' | 'not_empty' | 'last' };

export async function deleteTicketStage(workspaceId: string, id: string, db: Db = getDb()): Promise<DeleteTicketStageResult> {
  if (!(await getStage(workspaceId, id, db))) return { ok: false, reason: 'not_found' };
  const used = await db.prepare('SELECT 1 FROM crm_tickets WHERE stage_id = ? AND user_id = ? LIMIT 1').get(id, workspaceId);
  if (used) return { ok: false, reason: 'not_empty' };
  // Cada pipeline conserva al menos una etapa.
  const count = (await db
    .prepare('SELECT COUNT(*) AS n FROM crm_ticket_stages WHERE user_id = ? AND pipeline_id IS (SELECT pipeline_id FROM crm_ticket_stages WHERE id = ?)')
    .get(workspaceId, id)) as { n: number };
  if (count.n <= 1) return { ok: false, reason: 'last' };
  await db.prepare('DELETE FROM crm_ticket_stages WHERE id = ? AND user_id = ?').run(id, workspaceId);
  return { ok: true };
}

function firstOpenStage(stages: CrmTicketStageRow[]): CrmTicketStageRow {
  return stages.find((s) => s.kind === 'open') ?? stages[0];
}

// ---------- Tickets ----------

export type TicketListRow = CrmTicketRow & {
  pipeline_id: string | null;
  pipeline_name: string | null;
  stage_name: string | null;
  stage_kind: TicketStageKind | null;
  contact_name: string | null;
  contact_email: string | null;
  company_name: string | null;
  company_domain: string | null;
  owner_name: string | null;
  deal_name: string | null;
  last_activity_at: string | null;
} & PrivateRefFlags;

/** El contacto, la empresa y el negocio de un ticket que la persona no ve salen como "Registro privado". */
const TICKET_REFS = [PRIVATE_REFS.contact(), PRIVATE_REFS.company(), PRIVATE_REFS.deal()] as const;

function maskTickets(workspaceId: string, rows: TicketListRow[], scope: OwnerScope | undefined, db: Db): Promise<TicketListRow[]> {
  return maskPrivateRefs(workspaceId, rows, TICKET_REFS, scope, db);
}

/** Un ticket (por ejemplo el que devuelve updateTicket) sin los ids de asociados que la persona no ve. */
export async function maskTicketRefs<T extends CrmTicketRow>(
  workspaceId: string,
  row: T,
  scope: OwnerScope | undefined,
  db: Db = getDb(),
): Promise<T & PrivateRefFlags> {
  return (await maskPrivateRef(workspaceId, row, TICKET_REFS, scope, db)) as T & PrivateRefFlags;
}

const TICKET_SELECT = `
  SELECT t.*, s.pipeline_id, p.name AS pipeline_name, s.name AS stage_name, s.kind AS stage_kind,
    NULLIF(trim(c.first_name || ' ' || c.last_name), '') AS contact_name, c.email AS contact_email,
    co.name AS company_name, co.domain AS company_domain, u.name AS owner_name, d.name AS deal_name,
    (SELECT MAX(CASE WHEN a.type = 'task' THEN a.done_at ELSE a.created_at END) FROM crm_activities a WHERE a.ticket_id = t.id) AS last_activity_at
  FROM crm_tickets t
  LEFT JOIN crm_ticket_stages s ON s.id = t.stage_id
  LEFT JOIN crm_ticket_pipelines p ON p.id = s.pipeline_id
  LEFT JOIN crm_contacts c ON c.id = t.contact_id
  LEFT JOIN crm_companies co ON co.id = t.company_id
  LEFT JOIN users u ON u.id = t.owner_id
  LEFT JOIN crm_deals d ON d.id = t.deal_id
`;

const COUNT_FROM = `FROM crm_tickets t
  LEFT JOIN crm_ticket_stages s ON s.id = t.stage_id
  LEFT JOIN crm_contacts c ON c.id = t.contact_id
  LEFT JOIN crm_companies co ON co.id = t.company_id`;

export interface TicketFilter {
  q?: string;
  pipelineId?: string;
  stageId?: string;
  status?: TicketStageKind;
  priority?: CrmTicketPriority;
  owner?: string;
  contactId?: string;
  companyId?: string;
  dealId?: string;
  /** Miembro de esta lista estática de tickets (el filtro "Miembro de la lista" del índice). */
  listId?: string;
  /** SLA vencido o por vencer (lib/crm-ticket-sla.ts). La política se carga sola si no viene. */
  sla?: SlaFilter;
  slaPolicy?: SlaPolicy;
  /** "Ahora" del filtro de SLA (UTC, forma de la base); por defecto, ahora. */
  slaNow?: string;
  /** Filtro avanzado (grupos de reglas, lib/crm-filter-model.ts), ya validado contra lo que quien mira ve. */
  filters?: FilterModel;
  filterEnv?: FilterEnv & { strictCustom?: boolean };
  customTypes?: Record<string, FilterFieldType>;
  ownerScope?: OwnerScope;
  sort?: (typeof TICKET_SORTS)[number];
  page?: number;
  pageSize?: number;
}

const PRIORITY_RANK = `CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4 END`;

const TICKET_ORDER: Record<NonNullable<TicketFilter['sort']>, string> = {
  newest: 't.created_at DESC, t.rowid DESC',
  oldest: 't.created_at ASC, t.rowid ASC',
  name: 't.name COLLATE NOCASE ASC, t.id',
  last_activity: 'last_activity_at IS NULL, last_activity_at DESC, t.created_at DESC',
  priority: `${PRIORITY_RANK}, t.created_at DESC, t.rowid DESC`,
};

function ticketWhere(workspaceId: string, f: TicketFilter): { where: string; args: Array<string | number> } {
  const where: string[] = ['t.user_id = ?'];
  const args: Array<string | number> = [workspaceId];
  if (f.q) {
    const like = `%${escapeLike(f.q)}%`;
    // Buscar por el contacto o la empresa solo cuando la persona los ve (si no, la búsqueda delata la asociación).
    const cScope = ownerScopeSql('c', f.ownerScope);
    const coScope = ownerScopeSql('co', f.ownerScope);
    const inC = cScope.sql ? ` AND ${cScope.sql}` : '';
    const inCo = coScope.sql ? ` AND ${coScope.sql}` : '';
    where.push(
      `(t.name LIKE ? ESCAPE '\\' OR (c.email LIKE ? ESCAPE '\\'${inC}) OR (co.name LIKE ? ESCAPE '\\'${inCo})
        OR ((COALESCE(c.first_name, '') || ' ' || COALESCE(c.last_name, '')) LIKE ? ESCAPE '\\'${inC}))`,
    );
    args.push(like, like, ...cScope.args, like, ...coScope.args, like, ...cScope.args);
  }
  if (f.pipelineId) {
    where.push('s.pipeline_id = ?');
    args.push(f.pipelineId);
  }
  if (f.stageId) {
    where.push('t.stage_id = ?');
    args.push(f.stageId);
  }
  if (f.status) {
    where.push('s.kind = ?');
    args.push(f.status);
  }
  if (f.priority) {
    where.push('t.priority = ?');
    args.push(f.priority);
  }
  if (f.owner) {
    where.push('t.owner_id = ?');
    args.push(f.owner);
  }
  if (f.sla && f.slaPolicy) {
    const sla = slaFilterSql(f.slaPolicy, f.sla, f.slaNow ?? toDbTime(Date.now()));
    where.push(sla.sql);
    args.push(...sla.args);
  }
  if (f.listId) {
    where.push(`EXISTS (SELECT 1 FROM crm_list_records xlr JOIN crm_lists xl ON xl.id = xlr.list_id
      WHERE xlr.record_id = t.id AND xlr.list_id = ? AND xl.user_id = t.user_id AND xl.kind = 'static' AND xl.entity = 'tickets')`);
    args.push(f.listId);
  }
  // Filtrar por un asociado que la persona no ve no trae nada (no confirma el vínculo).
  if (f.contactId) {
    const fc = scopeAnd('fc', f.ownerScope);
    // El contacto principal del ticket o uno de los demás asociados (crm_ticket_contacts).
    where.push(
      `(t.contact_id = ? OR EXISTS (SELECT 1 FROM crm_ticket_contacts xtc WHERE xtc.ticket_id = t.id AND xtc.contact_id = ? AND xtc.user_id = t.user_id))
       AND EXISTS (SELECT 1 FROM crm_contacts fc WHERE fc.id = ? AND fc.user_id = t.user_id${fc.sql})`,
    );
    args.push(f.contactId, f.contactId, f.contactId, ...fc.args);
  }
  if (f.companyId) {
    const fco = scopeAnd('fco', f.ownerScope);
    // La empresa principal del ticket o una de las demás asociadas (crm_ticket_companies).
    where.push(
      `(t.company_id = ? OR EXISTS (SELECT 1 FROM crm_ticket_companies xtco WHERE xtco.ticket_id = t.id AND xtco.company_id = ? AND xtco.user_id = t.user_id))
       AND EXISTS (SELECT 1 FROM crm_companies fco WHERE fco.id = ? AND fco.user_id = t.user_id${fco.sql})`,
    );
    args.push(f.companyId, f.companyId, f.companyId, ...fco.args);
  }
  if (f.dealId) {
    const fd = scopeAnd('fd', f.ownerScope);
    where.push(`t.deal_id = ? AND EXISTS (SELECT 1 FROM crm_deals fd WHERE fd.id = t.deal_id AND fd.user_id = t.user_id${fd.sql})`);
    args.push(f.dealId, ...fd.args);
  }
  // Filtros avanzados: propiedades del ticket, las propias y las de sus asociados (solo los que quien mira ve).
  appendAdvancedFilters(where, args, 't', scopedListFilterFields('tickets', f.ownerScope), f.filters, f.customTypes, 'all', f.filterEnv);
  const scope = ownerScopeSql('t', f.ownerScope);
  if (scope.sql) {
    where.push(scope.sql);
    args.push(...scope.args);
  }
  return { where: where.join(' AND '), args };
}

/** Con el filtro de SLA y sin la política, la trae (así la exportación y el tablero filtran igual que la tabla). */
async function withSlaPolicy<T extends Pick<TicketFilter, 'sla' | 'slaPolicy'>>(workspaceId: string, f: T, db: Db): Promise<T> {
  if (!f.sla || f.slaPolicy) return f;
  return { ...f, slaPolicy: await getTicketSlaPolicy(workspaceId, db) };
}

export async function listTickets(
  workspaceId: string,
  filter: TicketFilter = {},
  db: Db = getDb(),
): Promise<{ rows: TicketListRow[]; total: number }> {
  const f = await withSlaPolicy(workspaceId, filter, db);
  const { where, args } = ticketWhere(workspaceId, f);
  const total = ((await db.prepare(`SELECT COUNT(*) AS n ${COUNT_FROM} WHERE ${where}`).get(...args)) as { n: number }).n;
  const pageSize = Math.min(Math.max(f.pageSize ?? 25, 1), 200);
  const pages = Math.max(Math.ceil(total / pageSize), 1);
  const page = Math.min(Math.max(f.page ?? 1, 1), pages);
  const rows = (await db
    .prepare(`${TICKET_SELECT} WHERE ${where} ORDER BY ${TICKET_ORDER[f.sort ?? 'newest'] ?? TICKET_ORDER.newest} LIMIT ? OFFSET ?`)
    .all(...args, pageSize, (page - 1) * pageSize)) as TicketListRow[];
  return { rows: await maskTickets(workspaceId, rows, f.ownerScope, db), total };
}

/**
 * Filtro del listado a partir del estado de la vista (lib/crm-views-shared.ts): lo usan la página y
 * "Exportar la vista", así el archivo trae lo mismo que la tabla. `owner=me` es quien mira.
 */
export function ticketFilterFromState(state: Record<string, string>, viewerId: string): Omit<TicketFilter, 'ownerScope' | 'page' | 'pageSize'> {
  const pickOf = <T extends string>(list: readonly T[], v: string | undefined): T | undefined =>
    (list as readonly string[]).includes(v ?? '') ? (v as T) : undefined;
  const owner = state.owner === 'me' ? viewerId : state.owner;
  return {
    q: state.q || undefined,
    pipelineId: state.pipeline || undefined,
    stageId: state.stage || undefined,
    owner: owner || undefined,
    status: pickOf(TICKET_STAGE_KINDS, state.status),
    priority: pickOf(CRM_TICKET_PRIORITIES, state.priority),
    sla: pickOf(SLA_FILTERS, state.sla),
    listId: state.list || undefined,
    sort: pickOf(TICKET_SORTS, state.sort) ?? 'newest',
  };
}

/**
 * Tickets para exportar, en el orden del listado y con tope: los que la persona ve, con los asociados
 * que no ve como privados. `ids`: solo esos (los elegidos en la tabla), dentro de lo que ve.
 */
export async function listTicketsForExport(
  workspaceId: string,
  filter: TicketFilter,
  cap: number,
  ids?: readonly string[],
  db: Db = getDb(),
): Promise<{ rows: TicketListRow[]; total: number }> {
  const f = await withSlaPolicy(workspaceId, filter, db);
  const { where, args } = ticketWhere(workspaceId, f);
  const byIds = ids?.length ? ` AND t.id IN (${ids.map(() => '?').join(', ')})` : '';
  const all = [...args, ...(ids ?? [])];
  const total = ((await db.prepare(`SELECT COUNT(*) AS n ${COUNT_FROM} WHERE ${where}${byIds}`).get(...all)) as { n: number }).n;
  const rows = (await db
    .prepare(`${TICKET_SELECT} WHERE ${where}${byIds} ORDER BY ${TICKET_ORDER[f.sort ?? 'newest'] ?? TICKET_ORDER.newest} LIMIT ?`)
    .all(...all, cap)) as TicketListRow[];
  return { rows: await maskTickets(workspaceId, rows, f.ownerScope, db), total };
}

export interface TicketBoardStage extends CrmTicketStageRow {
  tickets: TicketListRow[];
  count: number;
}

/** Tablero de un pipeline (sin `pipelineId`, el primero) por etapa: hasta 100 tickets por columna, por posición. */
export async function listTicketsForBoard(
  workspaceId: string,
  filter: Pick<TicketFilter, 'q' | 'owner' | 'priority' | 'sla' | 'slaPolicy' | 'slaNow' | 'ownerScope' | 'pipelineId' | 'listId' | 'filters' | 'filterEnv' | 'customTypes'> = {},
  db: Db = getDb(),
): Promise<TicketBoardStage[]> {
  const f = await withSlaPolicy(workspaceId, filter, db);
  const pipelines = await ensureTicketPipelines(workspaceId, {}, db);
  const stages = (pipelines.find((p) => p.id === f.pipelineId) ?? pipelines[0])?.stages ?? [];
  return Promise.all(
    stages.map(async (s) => {
      const { where, args } = ticketWhere(workspaceId, { ...f, stageId: s.id });
      const tickets = (await db
        .prepare(`${TICKET_SELECT} WHERE ${where} ORDER BY t.position ASC, t.created_at DESC LIMIT 100`)
        .all(...args)) as TicketListRow[];
      const count = ((await db.prepare(`SELECT COUNT(*) AS n ${COUNT_FROM} WHERE ${where}`).get(...args)) as { n: number }).n;
      return { ...s, tickets: await maskTickets(workspaceId, tickets, f.ownerScope, db), count };
    }),
  );
}

/**
 * Un ticket del workspace. Con `ownerScope`, su contacto, empresa o negocio
 * que la persona no ve salen sin nombre ni id (marcados como privados); no
 * chequea si ve el ticket mismo (eso es canSeeOwnedRow).
 */
export async function getTicket(
  workspaceId: string,
  id: string,
  ownerScope?: OwnerScope,
  db: Db = getDb(),
): Promise<TicketListRow | null> {
  const row = ((await db.prepare(`${TICKET_SELECT} WHERE t.id = ? AND t.user_id = ?`).get(id, workspaceId)) as
    | TicketListRow
    | undefined) ?? null;
  return maskPrivateRef(workspaceId, row, TICKET_REFS, ownerScope, db);
}

export interface TicketInput {
  name?: string;
  description?: string;
  ownerId?: string | null;
  /** Pipeline del ticket: sin `stageId`, va a su primera etapa abierta; con `stageId`, la etapa tiene que ser de él. */
  pipelineId?: string;
  stageId?: string;
  priority?: CrmTicketPriority | '';
  source?: CrmTicketSource | '';
  contactId?: string | null;
  companyId?: string | null;
  dealId?: string | null;
  custom?: Record<string, unknown>;
}

export async function createTicket(workspaceId: string, data: TicketInput, db: Db = getDb()): Promise<CrmTicketRow> {
  await assertRefs(workspaceId, { contactId: data.contactId, companyId: data.companyId, dealId: data.dealId, ownerId: data.ownerId }, db);
  const name = (data.name ?? '').trim();
  if (!name) throw new CrmRefError('missing_name');
  const pipelines = await ensureTicketPipelines(workspaceId, {}, db);
  const pipeline = data.pipelineId ? pipelines.find((p) => p.id === data.pipelineId) : undefined;
  if (data.pipelineId && !pipeline) throw new CrmRefError('invalid_ticket_pipeline');
  const stages = pipeline ? pipeline.stages : pipelines.flatMap((p) => p.stages);
  let stageId = data.stageId;
  if (stageId && !stages.some((s) => s.id === stageId)) throw new CrmRefError('invalid_stage');
  stageId ??= firstOpenStage((pipeline ?? pipelines[0]).stages).id;
  const closed = stages.find((s) => s.id === stageId)?.kind === 'closed';
  const id = crypto.randomUUID();
  const ts = now();
  const min = (await db
    .prepare('SELECT COALESCE(MIN(position), 0) AS m FROM crm_tickets WHERE stage_id = ? AND user_id = ?')
    .get(stageId, workspaceId)) as { m: number };
  await db
    .prepare(
      `INSERT INTO crm_tickets (id, user_id, owner_id, name, description, stage_id, position, priority, source,
         contact_id, company_id, deal_id, custom, closed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      workspaceId,
      data.ownerId ?? null,
      name,
      data.description ?? '',
      stageId,
      min.m - 1,
      data.priority ?? '',
      data.source ?? '',
      data.contactId ?? null,
      data.companyId ?? null,
      data.dealId ?? null,
      JSON.stringify(data.custom ?? {}),
      closed ? ts : null,
      ts,
      ts,
    );
  const created = (await db.prepare('SELECT * FROM crm_tickets WHERE id = ?').get(id)) as CrmTicketRow;
  await fireTicketEvents(workspaceId, id, [{ type: 'ticket_created' }]);
  return created;
}

export async function updateTicket(
  workspaceId: string,
  id: string,
  data: TicketInput & { position?: number },
  db: Db = getDb(),
): Promise<CrmTicketRow | null> {
  const existing = (await db.prepare('SELECT * FROM crm_tickets WHERE id = ? AND user_id = ?').get(id, workspaceId)) as
    | CrmTicketRow
    | undefined;
  if (!existing) return null;
  await assertRefs(workspaceId, { contactId: data.contactId, companyId: data.companyId, dealId: data.dealId, ownerId: data.ownerId }, db);
  if (data.name !== undefined && !data.name.trim()) throw new CrmRefError('missing_name');
  let stage = data.stageId ? await getStage(workspaceId, data.stageId, db) : null;
  if (data.stageId && !stage) throw new CrmRefError('invalid_stage');
  if (data.pipelineId) {
    // Mover de pipeline (como HubSpot): la etapa elegida tiene que ser de él; sin etapa, su primera abierta.
    const pipeline = (await ensureTicketPipelines(workspaceId, {}, db)).find((p) => p.id === data.pipelineId);
    if (!pipeline) throw new CrmRefError('invalid_ticket_pipeline');
    if (stage && stage.pipeline_id !== pipeline.id) throw new CrmRefError('invalid_stage');
    if (!stage && !pipeline.stages.some((s) => s.id === existing.stage_id)) stage = firstOpenStage(pipeline.stages);
  }
  const sets: Array<[string, string | number | null]> = [];
  if (data.name !== undefined) sets.push(['name', data.name.trim()]);
  if (data.description !== undefined) sets.push(['description', data.description]);
  if (data.ownerId !== undefined) sets.push(['owner_id', data.ownerId]);
  if (data.priority !== undefined) sets.push(['priority', data.priority]);
  if (data.source !== undefined) sets.push(['source', data.source]);
  if (data.contactId !== undefined) sets.push(['contact_id', data.contactId]);
  if (data.companyId !== undefined) sets.push(['company_id', data.companyId]);
  if (data.dealId !== undefined) sets.push(['deal_id', data.dealId]);
  if (data.custom !== undefined) sets.push(['custom', JSON.stringify(data.custom)]);
  if (stage && stage.id !== existing.stage_id) {
    sets.push(['stage_id', stage.id]);
    // Fecha de cierre: se pone al entrar a una etapa cerrada y se borra al volver a una abierta.
    if (stage.kind === 'closed' && !existing.closed_at) sets.push(['closed_at', now()]);
    if (stage.kind === 'open' && existing.closed_at) sets.push(['closed_at', null]);
  }
  if (data.position !== undefined) sets.push(['position', data.position]);
  else if (stage && stage.id !== existing.stage_id) {
    // Cambio de etapa sin posición: arriba de la columna nueva.
    const min = (await db
      .prepare('SELECT COALESCE(MIN(position), 0) AS m FROM crm_tickets WHERE stage_id = ? AND user_id = ?')
      .get(stage.id, workspaceId)) as { m: number };
    sets.push(['position', min.m - 1]);
  }
  if (sets.length) {
    await db
      .prepare(`UPDATE crm_tickets SET ${sets.map(([c]) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ? AND user_id = ?`)
      .run(...sets.map(([, v]) => v), now(), id, workspaceId);
  }
  const updated = (await db.prepare('SELECT * FROM crm_tickets WHERE id = ?').get(id)) as CrmTicketRow;
  // Workflows: propiedad cambiada (solo lo que de verdad cambió), etapa cambiada y cerrado.
  const changed = changedFields(existing as unknown as Record<string, unknown>, sets).filter((c) => !NOT_TICKET_CHANGES.has(c));
  const events: Array<{ type: TicketEventType; payload?: Record<string, unknown> }> = [];
  if (changed.length) events.push({ type: 'ticket_updated', payload: { changed } });
  if (stage && stage.id !== existing.stage_id) {
    events.push({ type: 'ticket_stage_changed', payload: { oldStageId: existing.stage_id, newStageId: stage.id } });
    if (stage.kind === 'closed' && !existing.closed_at) events.push({ type: 'ticket_closed' });
  }
  await fireTicketEvents(workspaceId, id, events);
  return updated;
}

/** Borra un ticket: va a la papelera (lib/crm-trash.ts) con sus notas, tareas y llamadas. */
export async function deleteTicket(workspaceId: string, id: string, actorEmail = '', db: Db = getDb()): Promise<boolean> {
  return (await trashRecords(workspaceId, 'ticket', [id], actorEmail, db)) > 0;
}

/** Cmd+K: tickets por nombre, contacto o empresa. */
export async function searchTickets(workspaceId: string, q: string, ownerScope?: OwnerScope, limit = 8): Promise<TicketListRow[]> {
  return (await listTickets(workspaceId, { q, ownerScope, pageSize: limit })).rows;
}
