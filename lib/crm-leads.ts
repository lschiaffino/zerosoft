/**
 * CRM — objeto Lead separado del contacto (como los leads de HubSpot Sales
 * Hub). Server-only.
 *
 * Un lead es una oportunidad de prospección todavía no calificada: tiene
 * owner, etapa del pipeline de leads (crm_lead_stages, con tipo abierto,
 * calificado o descalificado), contacto y empresa asociados, fuente, campos
 * propios (entidad 'leads') y su timeline. Calificado, se convierte en deal
 * (el deal hereda contacto, empresa, owner y fuente). El lifecycle y el lead
 * status del contacto siguen como estaban: son otra cosa.
 */
import { getDb, type CrmLeadRow, type CrmLeadStageRow, type Db } from './db';
import { appendAdvancedFilters, createDeal, dealCreateStageAllowed, listPipelinesWithStages, scopedListFilterFields } from './crm';
import type { FilterEnv, FilterFieldType, FilterModel } from './crm-filters';
import { createRuleOf, creatableStageIds } from './crm-pipeline-rules';
import { assertRefs, CrmRefError } from './crm-refs';
import { trashRecords } from './crm-trash';
import { ownerScopeSql, type OwnerScope, scopeAnd } from './crm-visibility';
import { maskPrivateRef, maskPrivateRefs, PRIVATE_REFS, type PrivateRefFlags } from './crm-record-scope';
import { SOURCES } from './crm-constants';
import { assertOptionValues, isAllowedOption, isBuiltinValue, listOptionSets } from './crm-property-options';
import { changedFields } from './crm-workflow-rules';

export const LEAD_STAGE_KINDS = ['open', 'qualified', 'disqualified'] as const;
export type LeadStageKind = (typeof LEAD_STAGE_KINDS)[number];

/** Etapas con las que arranca un workspace (las de HubSpot). */
export const DEFAULT_LEAD_STAGES: Array<{ key: string; kind: LeadStageKind }> = [
  { key: 'new', kind: 'open' },
  { key: 'attempting', kind: 'open' },
  { key: 'connected', kind: 'open' },
  { key: 'qualified', kind: 'qualified' },
  { key: 'disqualified', kind: 'disqualified' },
];

const DEFAULT_NAMES: Record<string, string> = {
  new: 'New',
  attempting: 'Attempting',
  connected: 'Connected',
  qualified: 'Qualified',
  disqualified: 'Disqualified',
};

export const LEAD_SOURCES = SOURCES;

function now(): string {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (m) => `\\${m}`);
}

// ---------- Etapas ----------

/**
 * Etapas del workspace; la primera vez siembra las de HubSpot con `names`
 * (traducidas por la página que las pide) o en inglés.
 */
export async function ensureLeadStages(
  workspaceId: string,
  names: Partial<Record<string, string>> = {},
  db: Db = getDb(),
): Promise<CrmLeadStageRow[]> {
  const rows = await listLeadStages(workspaceId, db);
  if (rows.length) return rows;
  for (const [i, s] of DEFAULT_LEAD_STAGES.entries()) {
    // id determinístico: dos requests a la vez no siembran dos veces.
    await db
      .prepare('INSERT OR IGNORE INTO crm_lead_stages (id, user_id, name, position, kind) VALUES (?, ?, ?, ?, ?)')
      .run(`${workspaceId}:lead:${s.key}`, workspaceId, names[s.key] || DEFAULT_NAMES[s.key], i, s.kind);
  }
  return listLeadStages(workspaceId, db);
}

export async function listLeadStages(workspaceId: string, db: Db = getDb()): Promise<CrmLeadStageRow[]> {
  return (await db
    .prepare('SELECT * FROM crm_lead_stages WHERE user_id = ? ORDER BY position ASC, name ASC')
    .all(workspaceId)) as CrmLeadStageRow[];
}

async function getStage(workspaceId: string, id: string, db: Db): Promise<CrmLeadStageRow | null> {
  return ((await db.prepare('SELECT * FROM crm_lead_stages WHERE id = ? AND user_id = ?').get(id, workspaceId)) as
    | CrmLeadStageRow
    | undefined) ?? null;
}

export async function createLeadStage(
  workspaceId: string,
  data: { name: string; kind?: LeadStageKind },
  db: Db = getDb(),
): Promise<CrmLeadStageRow> {
  await ensureLeadStages(workspaceId, {}, db);
  const max = (await db
    .prepare('SELECT COALESCE(MAX(position), -1) AS m FROM crm_lead_stages WHERE user_id = ?')
    .get(workspaceId)) as { m: number };
  const id = crypto.randomUUID();
  await db
    .prepare('INSERT INTO crm_lead_stages (id, user_id, name, position, kind) VALUES (?, ?, ?, ?, ?)')
    .run(id, workspaceId, data.name, max.m + 1, data.kind ?? 'open');
  return (await getStage(workspaceId, id, db))!;
}

export async function updateLeadStage(
  workspaceId: string,
  id: string,
  data: { name?: string; kind?: LeadStageKind; position?: number },
  db: Db = getDb(),
): Promise<CrmLeadStageRow | null> {
  if (!(await getStage(workspaceId, id, db))) return null;
  const sets: Array<[string, string | number]> = [];
  if (data.name !== undefined) sets.push(['name', data.name]);
  if (data.kind !== undefined) sets.push(['kind', data.kind]);
  if (data.position !== undefined) sets.push(['position', data.position]);
  if (sets.length) {
    await db
      .prepare(`UPDATE crm_lead_stages SET ${sets.map(([c]) => `${c} = ?`).join(', ')} WHERE id = ?`)
      .run(...sets.map(([, v]) => v), id);
  }
  return getStage(workspaceId, id, db);
}

export type DeleteLeadStageResult = { ok: true } | { ok: false; reason: 'not_found' | 'not_empty' | 'last' };

export async function deleteLeadStage(workspaceId: string, id: string, db: Db = getDb()): Promise<DeleteLeadStageResult> {
  if (!(await getStage(workspaceId, id, db))) return { ok: false, reason: 'not_found' };
  const used = await db.prepare('SELECT 1 FROM crm_leads WHERE stage_id = ? AND user_id = ? LIMIT 1').get(id, workspaceId);
  if (used) return { ok: false, reason: 'not_empty' };
  const count = (await db.prepare('SELECT COUNT(*) AS n FROM crm_lead_stages WHERE user_id = ?').get(workspaceId)) as { n: number };
  if (count.n <= 1) return { ok: false, reason: 'last' };
  await db.prepare('DELETE FROM crm_lead_stages WHERE id = ? AND user_id = ?').run(id, workspaceId);
  return { ok: true };
}

// ---------- Leads ----------

export type LeadListRow = CrmLeadRow & {
  stage_name: string | null;
  stage_kind: LeadStageKind | null;
  contact_name: string | null;
  contact_email: string | null;
  company_name: string | null;
  company_domain: string | null;
  owner_name: string | null;
  deal_name: string | null;
  last_activity_at: string | null;
} & PrivateRefFlags;

/** El contacto, la empresa y el deal de un lead que la persona no ve salen como "Registro privado". */
const LEAD_REFS = [PRIVATE_REFS.contact(), PRIVATE_REFS.company(), PRIVATE_REFS.deal()] as const;

function maskLeads(workspaceId: string, rows: LeadListRow[], scope: OwnerScope | undefined, db: Db): Promise<LeadListRow[]> {
  return maskPrivateRefs(workspaceId, rows, LEAD_REFS, scope, db);
}

/** Un lead (por ejemplo el que devuelve updateLead) sin los ids de asociados que la persona no ve. */
export async function maskLeadRefs<T extends CrmLeadRow>(workspaceId: string, row: T, scope: OwnerScope | undefined, db: Db = getDb()): Promise<T & PrivateRefFlags> {
  return (await maskPrivateRef(workspaceId, row, LEAD_REFS, scope, db)) as T & PrivateRefFlags;
}

/**
 * Última actividad del lead. El ORDER BY repite la expresión: `last_activity_at` a secas es ambiguo ahí,
 * porque contactos, empresas y deals (unidos en LEAD_SELECT) tienen una columna con ese nombre.
 */
const LEAD_LAST_ACTIVITY =
  "(SELECT MAX(CASE WHEN a.type = 'task' THEN a.done_at ELSE a.created_at END) FROM crm_activities a WHERE a.lead_id = l.id)";

const LEAD_SELECT = `
  SELECT l.*, s.name AS stage_name, s.kind AS stage_kind,
    NULLIF(trim(c.first_name || ' ' || c.last_name), '') AS contact_name, c.email AS contact_email,
    co.name AS company_name, co.domain AS company_domain, u.name AS owner_name, d.name AS deal_name,
    ${LEAD_LAST_ACTIVITY} AS last_activity_at
  FROM crm_leads l
  LEFT JOIN crm_lead_stages s ON s.id = l.stage_id
  LEFT JOIN crm_contacts c ON c.id = l.contact_id
  LEFT JOIN crm_companies co ON co.id = l.company_id
  LEFT JOIN users u ON u.id = l.owner_id
  LEFT JOIN crm_deals d ON d.id = l.deal_id
`;

export interface LeadFilter {
  q?: string;
  stageId?: string;
  /** Solo abiertos (sin convertir ni descalificar). */
  status?: 'open' | 'qualified' | 'disqualified';
  owner?: string;
  contactId?: string;
  companyId?: string;
  /** Miembro de esta lista estática de leads (el filtro "Miembro de la lista" del índice). */
  listId?: string;
  /** Filtro avanzado (grupos de reglas, lib/crm-filter-model.ts), ya validado contra lo que quien mira ve. */
  filters?: FilterModel;
  filterEnv?: FilterEnv & { strictCustom?: boolean };
  customTypes?: Record<string, FilterFieldType>;
  ownerScope?: OwnerScope;
  sort?: 'newest' | 'oldest' | 'name' | 'last_activity';
  page?: number;
  pageSize?: number;
}

const LEAD_ORDER: Record<NonNullable<LeadFilter['sort']>, string> = {
  newest: 'l.created_at DESC, l.rowid DESC',
  oldest: 'l.created_at ASC, l.rowid ASC',
  name: 'l.name COLLATE NOCASE ASC, l.id',
  last_activity: `${LEAD_LAST_ACTIVITY} IS NULL, ${LEAD_LAST_ACTIVITY} DESC, l.created_at DESC`,
};

function leadWhere(workspaceId: string, f: LeadFilter): { where: string; args: Array<string | number> } {
  const where: string[] = ['l.user_id = ?'];
  const args: Array<string | number> = [workspaceId];
  if (f.q) {
    const like = `%${escapeLike(f.q)}%`;
    // Buscar por el contacto o la empresa solo cuando la persona los ve (si no, la búsqueda delata la asociación).
    const cScope = ownerScopeSql('c', f.ownerScope);
    const coScope = ownerScopeSql('co', f.ownerScope);
    const inC = cScope.sql ? ` AND ${cScope.sql}` : '';
    const inCo = coScope.sql ? ` AND ${coScope.sql}` : '';
    where.push(
      `(l.name LIKE ? ESCAPE '\\' OR (c.email LIKE ? ESCAPE '\\'${inC}) OR (co.name LIKE ? ESCAPE '\\'${inCo})
        OR ((COALESCE(c.first_name, '') || ' ' || COALESCE(c.last_name, '')) LIKE ? ESCAPE '\\'${inC}))`,
    );
    args.push(like, like, ...cScope.args, like, ...coScope.args, like, ...cScope.args);
  }
  if (f.stageId) {
    where.push('l.stage_id = ?');
    args.push(f.stageId);
  }
  if (f.status) {
    where.push('s.kind = ?');
    args.push(f.status);
  }
  if (f.owner) {
    where.push('l.owner_id = ?');
    args.push(f.owner);
  }
  if (f.listId) {
    where.push(`EXISTS (SELECT 1 FROM crm_list_records xlr JOIN crm_lists xl ON xl.id = xlr.list_id
      WHERE xlr.record_id = l.id AND xlr.list_id = ? AND xl.user_id = l.user_id AND xl.kind = 'static' AND xl.entity = 'leads')`);
    args.push(f.listId);
  }
  // Filtrar por un contacto o una empresa que la persona no ve no trae nada (no confirma el vínculo).
  if (f.contactId) {
    const fc = scopeAnd('fc', f.ownerScope);
    // El contacto principal del lead o uno de los demás asociados (crm_lead_contacts).
    where.push(
      `(l.contact_id = ? OR EXISTS (SELECT 1 FROM crm_lead_contacts xlc WHERE xlc.lead_id = l.id AND xlc.contact_id = ? AND xlc.user_id = l.user_id))
       AND EXISTS (SELECT 1 FROM crm_contacts fc WHERE fc.id = ? AND fc.user_id = l.user_id${fc.sql})`,
    );
    args.push(f.contactId, f.contactId, f.contactId, ...fc.args);
  }
  if (f.companyId) {
    const fco = scopeAnd('fco', f.ownerScope);
    // La empresa principal del lead o una de las demás asociadas (crm_lead_companies).
    where.push(
      `(l.company_id = ? OR EXISTS (SELECT 1 FROM crm_lead_companies xlco WHERE xlco.lead_id = l.id AND xlco.company_id = ? AND xlco.user_id = l.user_id))
       AND EXISTS (SELECT 1 FROM crm_companies fco WHERE fco.id = ? AND fco.user_id = l.user_id${fco.sql})`,
    );
    args.push(f.companyId, f.companyId, f.companyId, ...fco.args);
  }
  // Filtros avanzados: propiedades del lead, las propias y las de sus asociados (solo los que quien mira ve).
  appendAdvancedFilters(where, args, 'l', scopedListFilterFields('leads', f.ownerScope), f.filters, f.customTypes, 'all', f.filterEnv);
  const scope = ownerScopeSql('l', f.ownerScope);
  if (scope.sql) {
    where.push(scope.sql);
    args.push(...scope.args);
  }
  return { where: where.join(' AND '), args };
}

export async function listLeads(
  workspaceId: string,
  f: LeadFilter = {},
  db: Db = getDb(),
): Promise<{ rows: LeadListRow[]; total: number }> {
  const { where, args } = leadWhere(workspaceId, f);
  const total = ((await db
    .prepare(
      `SELECT COUNT(*) AS n FROM crm_leads l
       LEFT JOIN crm_lead_stages s ON s.id = l.stage_id
       LEFT JOIN crm_contacts c ON c.id = l.contact_id
       LEFT JOIN crm_companies co ON co.id = l.company_id
       WHERE ${where}`,
    )
    .get(...args)) as { n: number }).n;
  const pageSize = Math.min(Math.max(f.pageSize ?? 25, 1), 200);
  const pages = Math.max(Math.ceil(total / pageSize), 1);
  const page = Math.min(Math.max(f.page ?? 1, 1), pages);
  const rows = (await db
    .prepare(`${LEAD_SELECT} WHERE ${where} ORDER BY ${LEAD_ORDER[f.sort ?? 'newest'] ?? LEAD_ORDER.newest} LIMIT ? OFFSET ?`)
    .all(...args, pageSize, (page - 1) * pageSize)) as LeadListRow[];
  return { rows: await maskLeads(workspaceId, rows, f.ownerScope, db), total };
}

/**
 * "Exportar la vista" del listado de leads: los que la persona ve con los filtros y el orden del listado,
 * hasta `cap`, y cuántos son en total (puede pasar el tope).
 */
export async function listLeadsView(
  workspaceId: string,
  f: Omit<LeadFilter, 'page' | 'pageSize' | 'contactId' | 'companyId'>,
  cap: number,
  db: Db = getDb(),
): Promise<{ rows: LeadListRow[]; total: number }> {
  const { where, args } = leadWhere(workspaceId, f);
  const total = ((await db
    .prepare(
      `SELECT COUNT(*) AS n FROM crm_leads l
       LEFT JOIN crm_lead_stages s ON s.id = l.stage_id
       LEFT JOIN crm_contacts c ON c.id = l.contact_id
       LEFT JOIN crm_companies co ON co.id = l.company_id
       WHERE ${where}`,
    )
    .get(...args)) as { n: number }).n;
  const rows = (await db
    .prepare(`${LEAD_SELECT} WHERE ${where} ORDER BY ${LEAD_ORDER[f.sort ?? 'newest'] ?? LEAD_ORDER.newest} LIMIT ?`)
    .all(...args, cap)) as LeadListRow[];
  return { rows: await maskLeads(workspaceId, rows, f.ownerScope, db), total };
}

/** Todos los leads que la persona ve, para el export (lib/crm-export-records.ts), del más nuevo al más viejo. */
export async function listLeadsForExport(workspaceId: string, ownerScope: OwnerScope | undefined, db: Db = getDb()): Promise<LeadListRow[]> {
  const { where, args } = leadWhere(workspaceId, { ownerScope });
  const rows = (await db.prepare(`${LEAD_SELECT} WHERE ${where} ORDER BY ${LEAD_ORDER.newest}`).all(...args)) as LeadListRow[];
  return maskLeads(workspaceId, rows, ownerScope, db);
}

export interface LeadBoardStage extends CrmLeadStageRow {
  leads: LeadListRow[];
  count: number;
}

/** Board por etapa (hasta 100 leads por columna, por posición). */
export async function listLeadsForBoard(
  workspaceId: string,
  f: Pick<LeadFilter, 'q' | 'owner' | 'ownerScope' | 'listId' | 'filters' | 'filterEnv' | 'customTypes'> = {},
  db: Db = getDb(),
): Promise<LeadBoardStage[]> {
  const stages = await ensureLeadStages(workspaceId, {}, db);
  return Promise.all(
    stages.map(async (s) => {
      const { where, args } = leadWhere(workspaceId, { ...f, stageId: s.id });
      const leads = (await db
        .prepare(`${LEAD_SELECT} WHERE ${where} ORDER BY l.position ASC, l.created_at DESC LIMIT 100`)
        .all(...args)) as LeadListRow[];
      const count = ((await db
        .prepare(
          `SELECT COUNT(*) AS n FROM crm_leads l LEFT JOIN crm_lead_stages s ON s.id = l.stage_id
           LEFT JOIN crm_contacts c ON c.id = l.contact_id LEFT JOIN crm_companies co ON co.id = l.company_id WHERE ${where}`,
        )
        .get(...args)) as { n: number }).n;
      return { ...s, leads: await maskLeads(workspaceId, leads, f.ownerScope, db), count };
    }),
  );
}

/**
 * Un lead del workspace. Con `ownerScope`, su contacto, empresa o deal que la
 * persona no ve salen sin nombre ni id (marcados como privados); no chequea
 * si ve el lead mismo (eso es canSeeOwnedRow).
 */
export async function getLead(
  workspaceId: string,
  id: string,
  ownerScope?: OwnerScope,
  db: Db = getDb(),
): Promise<LeadListRow | null> {
  const row = ((await db.prepare(`${LEAD_SELECT} WHERE l.id = ? AND l.user_id = ?`).get(id, workspaceId)) as
    | LeadListRow
    | undefined) ?? null;
  return maskPrivateRef(workspaceId, row, LEAD_REFS, ownerScope, db);
}

export interface LeadInput {
  name?: string;
  ownerId?: string | null;
  stageId?: string;
  contactId?: string | null;
  companyId?: string | null;
  source?: string;
  disqualifyReason?: string;
  custom?: Record<string, unknown>;
}

type LeadEventType = 'lead_created' | 'lead_updated' | 'lead_stage_changed' | 'lead_qualified' | 'lead_disqualified';
type LeadEvent = { type: LeadEventType; payload?: Record<string, unknown> };

/**
 * Corre los workflows de leads (creado, propiedad cambiada, etapa cambiada,
 * calificado, descalificado). Import dinámico: crm-workflows importa este
 * módulo. Nunca tira: un workflow roto no frena el guardado del lead.
 */
async function fireLeadEvents(workspaceId: string, id: string, events: LeadEvent[]): Promise<void> {
  if (!events.length) return;
  try {
    const { runWorkflowsForEvent } = await import('./crm-workflows');
    for (const e of events) await runWorkflowsForEvent(workspaceId, { type: e.type, entity: 'lead', entityId: id, payload: e.payload });
  } catch {
    /* no debe bloquear la operación principal */
  }
}

/** El orden en el tablero no es un cambio de propiedad para un workflow. */
const NOT_LEAD_CHANGES = new Set(['position']);

/** Eventos de un cambio de etapa: la etapa cambiada y, si entra a una calificada o descalificada, ese. */
function stageEvents(oldStageId: string, stage: Pick<CrmLeadStageRow, 'id' | 'kind'>, oldKind: string | null): LeadEvent[] {
  const out: LeadEvent[] = [{ type: 'lead_stage_changed', payload: { oldStageId, newStageId: stage.id } }];
  if (stage.kind === 'qualified' && oldKind !== 'qualified') out.push({ type: 'lead_qualified' });
  if (stage.kind === 'disqualified' && oldKind !== 'disqualified') out.push({ type: 'lead_disqualified' });
  return out;
}

/** Nombre por defecto: el del contacto, o el de la empresa. */
async function defaultName(workspaceId: string, data: LeadInput, db: Db): Promise<string> {
  if (data.contactId) {
    const c = (await db
      .prepare('SELECT first_name, last_name, email FROM crm_contacts WHERE id = ? AND user_id = ?')
      .get(data.contactId, workspaceId)) as { first_name: string; last_name: string; email: string } | undefined;
    const n = c ? [c.first_name, c.last_name].filter(Boolean).join(' ') || c.email : '';
    if (n) return n;
  }
  if (data.companyId) {
    const co = (await db.prepare('SELECT name FROM crm_companies WHERE id = ? AND user_id = ?').get(data.companyId, workspaceId)) as
      | { name: string }
      | undefined;
    if (co?.name) return co.name;
  }
  return '';
}

export async function createLead(workspaceId: string, data: LeadInput, db: Db = getDb()): Promise<CrmLeadRow> {
  await assertRefs(workspaceId, { contactId: data.contactId, companyId: data.companyId, ownerId: data.ownerId }, db);
  // Origen: una opción del workspace (las de fábrica siempre valen; '' lo deja sin origen).
  await assertOptionValues(workspaceId, { source: data.source }, null, db);
  const stages = await ensureLeadStages(workspaceId, {}, db);
  let stageId = data.stageId;
  if (stageId && !stages.some((s) => s.id === stageId)) throw new CrmRefError('invalid_stage');
  stageId ??= (stages.find((s) => s.kind === 'open') ?? stages[0]).id;
  const name = (data.name ?? '').trim() || (await defaultName(workspaceId, data, db));
  if (!name) throw new CrmRefError('missing_name');
  const id = crypto.randomUUID();
  const ts = now();
  const min = (await db
    .prepare('SELECT COALESCE(MIN(position), 0) AS m FROM crm_leads WHERE stage_id = ?')
    .get(stageId)) as { m: number };
  await db
    .prepare(
      `INSERT INTO crm_leads (id, user_id, owner_id, name, stage_id, position, contact_id, company_id, source, custom, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      workspaceId,
      data.ownerId ?? null,
      name,
      stageId,
      min.m - 1,
      data.contactId ?? null,
      data.companyId ?? null,
      data.source ?? '',
      JSON.stringify(data.custom ?? {}),
      ts,
      ts,
    );
  const created = (await db.prepare('SELECT * FROM crm_leads WHERE id = ?').get(id)) as CrmLeadRow;
  await fireLeadEvents(workspaceId, id, [{ type: 'lead_created' }]);
  return created;
}

export async function updateLead(
  workspaceId: string,
  id: string,
  data: LeadInput & { position?: number },
  db: Db = getDb(),
): Promise<CrmLeadRow | null> {
  const existing = (await db.prepare('SELECT * FROM crm_leads WHERE id = ? AND user_id = ?').get(id, workspaceId)) as
    | CrmLeadRow
    | undefined;
  if (!existing) return null;
  await assertRefs(workspaceId, { contactId: data.contactId, companyId: data.companyId, ownerId: data.ownerId }, db);
  await assertOptionValues(workspaceId, { source: data.source }, existing, db);
  const stage = data.stageId ? await getStage(workspaceId, data.stageId, db) : null;
  if (data.stageId && !stage) throw new CrmRefError('invalid_stage');
  const sets: Array<[string, string | number | null]> = [];
  if (data.name !== undefined) sets.push(['name', data.name]);
  if (data.ownerId !== undefined) sets.push(['owner_id', data.ownerId]);
  if (data.stageId !== undefined) sets.push(['stage_id', data.stageId]);
  if (data.contactId !== undefined) sets.push(['contact_id', data.contactId]);
  if (data.companyId !== undefined) sets.push(['company_id', data.companyId]);
  if (data.source !== undefined) sets.push(['source', data.source]);
  if (data.disqualifyReason !== undefined) sets.push(['disqualify_reason', data.disqualifyReason]);
  if (data.custom !== undefined) sets.push(['custom', JSON.stringify(data.custom)]);
  if (data.position !== undefined) sets.push(['position', data.position]);
  else if (data.stageId !== undefined && data.stageId !== existing.stage_id) {
    // Cambio de etapa sin posición: arriba de la columna nueva.
    const min = (await db
      .prepare('SELECT COALESCE(MIN(position), 0) AS m FROM crm_leads WHERE stage_id = ?')
      .get(data.stageId)) as { m: number };
    sets.push(['position', min.m - 1]);
  }
  if (sets.length) {
    await db
      .prepare(`UPDATE crm_leads SET ${sets.map(([c]) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
      .run(...sets.map(([, v]) => v), now(), id);
  }
  // El nuevo principal deja de estar entre los demás (lib/crm-lead-assoc.ts), para no aparecer dos veces.
  if (data.contactId) await db.prepare('DELETE FROM crm_lead_contacts WHERE lead_id = ? AND contact_id = ? AND user_id = ?').run(id, data.contactId, workspaceId);
  if (data.companyId) await db.prepare('DELETE FROM crm_lead_companies WHERE lead_id = ? AND company_id = ? AND user_id = ?').run(id, data.companyId, workspaceId);
  const updated = (await db.prepare('SELECT * FROM crm_leads WHERE id = ?').get(id)) as CrmLeadRow;
  // Workflows: propiedad cambiada (solo lo que de verdad cambió), etapa cambiada, calificado y descalificado.
  const changed = changedFields(existing as unknown as Record<string, unknown>, sets).filter((c) => !NOT_LEAD_CHANGES.has(c));
  const events: LeadEvent[] = [];
  if (changed.length) events.push({ type: 'lead_updated', payload: { changed } });
  if (stage && stage.id !== existing.stage_id) {
    const old = await getStage(workspaceId, existing.stage_id, db);
    events.push(...stageEvents(existing.stage_id, stage, old?.kind ?? null));
  }
  await fireLeadEvents(workspaceId, id, events);
  return updated;
}

/** Borra un lead: va a la papelera (lib/crm-trash.ts) con sus notas, tareas y llamadas. */
export async function deleteLead(workspaceId: string, id: string, actorEmail = '', db: Db = getDb()): Promise<boolean> {
  return (await trashRecords(workspaceId, 'lead', [id], actorEmail, db)) > 0;
}

export interface ConvertLeadInput {
  pipelineId?: string;
  stageId?: string;
  dealName?: string;
  amount?: number;
  currency?: string;
  closeDate?: string | null;
}

export type ConvertLeadResult =
  | { ok: true; dealId: string }
  | { ok: false; reason: 'not_found' | 'already_converted' | 'lead_disqualified' | 'invalid_pipeline' | 'invalid_stage' | 'pipeline_rule_create' };

/**
 * Convierte el lead en deal: el deal lleva contacto, empresa, owner y fuente
 * del lead, y el lead queda calificado con el link al deal. Sin etapa elegida,
 * el deal entra en la primera abierta donde el pipeline deja crear deals.
 * createRule=true (personas sin rol de admin): una etapa elegida tiene que ser
 * una de esas.
 */
export async function convertLead(
  workspaceId: string,
  id: string,
  data: ConvertLeadInput = {},
  db: Db = getDb(),
  opts: { createRule?: boolean } = {},
): Promise<ConvertLeadResult> {
  const lead = (await db.prepare('SELECT * FROM crm_leads WHERE id = ? AND user_id = ?').get(id, workspaceId)) as
    | CrmLeadRow
    | undefined;
  if (!lead) return { ok: false, reason: 'not_found' };
  if (lead.deal_id) return { ok: false, reason: 'already_converted' };
  // Un lead descalificado no se convierte: primero se reabre (como en HubSpot).
  const current = (await db.prepare('SELECT kind FROM crm_lead_stages WHERE id = ?').get(lead.stage_id)) as
    | { kind: string }
    | undefined;
  if (current?.kind === 'disqualified') return { ok: false, reason: 'lead_disqualified' };
  let pipelineId = data.pipelineId;
  let stageId = data.stageId;
  if (!pipelineId || !stageId) {
    const pipelines = await listPipelinesWithStages(workspaceId);
    const p = pipelines.find((x) => x.id === pipelineId) ?? pipelines[0];
    if (!p) return { ok: false, reason: 'invalid_pipeline' };
    pipelineId = p.id;
    const allowed = creatableStageIds(p.stages, createRuleOf(p));
    const candidates = allowed ? p.stages.filter((s) => allowed.has(s.id)) : p.stages;
    stageId ??= candidates.find((s) => !s.is_won && !s.is_lost)?.id ?? candidates[0]?.id;
  }
  if (opts.createRule && stageId && !(await dealCreateStageAllowed(workspaceId, pipelineId, stageId, db))) {
    return { ok: false, reason: 'pipeline_rule_create' };
  }
  // El origen viaja al deal si sigue valiendo (uno de fábrica, o uno propio activo); si no, el deal nace sin origen.
  const sourceSets = lead.source && !isBuiltinValue('source', lead.source) ? await listOptionSets(workspaceId, db) : null;
  const source = lead.source && (!sourceSets || isAllowedOption(sourceSets.source, lead.source)) ? lead.source : undefined;
  const res = await createDeal(workspaceId, {
    pipelineId,
    stageId,
    name: (data.dealName ?? '').trim() || lead.name,
    amount: data.amount ?? 0,
    currency: data.currency,
    closeDate: data.closeDate ?? null,
    ownerId: lead.owner_id,
    source,
    // Todos sus contactos y empresas (lib/crm-lead-assoc.ts); el principal del lead es el del deal.
    contactIds: await leadSecondaryIds(workspaceId, id, 'contact', lead.contact_id, db),
    companyId: lead.company_id,
    companyIds: (await leadSecondaryIds(workspaceId, id, 'company', lead.company_id, db)).filter((x) => x !== lead.company_id),
  });
  if (!res.ok) return { ok: false, reason: res.reason };
  const stages = await ensureLeadStages(workspaceId, {}, db);
  const qualified = stages.find((s) => s.kind === 'qualified');
  await db
    .prepare(`UPDATE crm_leads SET deal_id = ?, converted_at = ?, stage_id = ?, updated_at = ? WHERE id = ?`)
    .run(res.deal.id, now(), qualified?.id ?? lead.stage_id, now(), id);
  // Convertir lo califica: los workflows de leads ven la etapa cambiada y el lead calificado.
  if (qualified && qualified.id !== lead.stage_id) await fireLeadEvents(workspaceId, id, stageEvents(lead.stage_id, qualified, current?.kind ?? null));
  return { ok: true, dealId: res.deal.id };
}

/**
 * El principal (si hay) y los demás contactos o empresas del lead que siguen existiendo, del más antiguo al más nuevo.
 * Convertir el lead en deal los lleva a todos.
 */
async function leadSecondaryIds(workspaceId: string, leadId: string, kind: 'contact' | 'company', primaryId: string | null, db: Db): Promise<string[]> {
  const [link, col, target] = kind === 'contact' ? ['crm_lead_contacts', 'contact_id', 'crm_contacts'] : ['crm_lead_companies', 'company_id', 'crm_companies'];
  const rows = (await db
    .prepare(
      `SELECT lx.${col} AS id FROM ${link} lx JOIN ${target} x ON x.id = lx.${col} AND x.user_id = lx.user_id
       WHERE lx.lead_id = ? AND lx.user_id = ? ORDER BY lx.created_at ASC, lx.rowid ASC`,
    )
    .all(leadId, workspaceId)) as Array<{ id: string }>;
  return [...(primaryId ? [primaryId] : []), ...rows.map((r) => r.id).filter((x) => x !== primaryId)];
}

/** Cmd+K: leads por nombre, contacto o empresa. */
export async function searchLeads(workspaceId: string, q: string, ownerScope?: OwnerScope, limit = 8): Promise<LeadListRow[]> {
  return (await listLeads(workspaceId, { q, ownerScope, pageSize: limit })).rows;
}
