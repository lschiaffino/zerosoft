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
import { getDb, type CrmTicketRow, type CrmTicketStageRow, type Db } from './db';
import { assertRefs, CrmRefError } from './crm-refs';
import { ownerScopeSql, type OwnerScope, scopeAnd } from './crm-visibility';
import { maskPrivateRef, maskPrivateRefs, PRIVATE_REFS, type PrivateRefFlags } from './crm-record-scope';
import {
  CRM_TICKET_PRIORITIES,
  DEFAULT_TICKET_STAGES,
  TICKET_SORTS,
  TICKET_STAGE_KINDS,
  type CrmTicketPriority,
  type CrmTicketSource,
  type TicketStageKind,
} from './crm-tickets-shared';

export * from './crm-tickets-shared';

const DEFAULT_NAMES: Record<string, string> = {
  new: 'New',
  waiting_contact: 'Waiting on contact',
  waiting_us: 'Waiting on us',
  closed: 'Closed',
};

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
export async function ensureTicketStages(
  workspaceId: string,
  names: Partial<Record<string, string>> = {},
  db: Db = getDb(),
): Promise<CrmTicketStageRow[]> {
  const rows = await listTicketStages(workspaceId, db);
  if (rows.length) return rows;
  for (const [i, s] of DEFAULT_TICKET_STAGES.entries()) {
    // id determinístico: dos requests a la vez no siembran dos veces.
    await db
      .prepare('INSERT OR IGNORE INTO crm_ticket_stages (id, user_id, name, position, kind) VALUES (?, ?, ?, ?, ?)')
      .run(`${workspaceId}:ticket:${s.key}`, workspaceId, names[s.key] || DEFAULT_NAMES[s.key], i, s.kind);
  }
  return listTicketStages(workspaceId, db);
}

export async function listTicketStages(workspaceId: string, db: Db = getDb()): Promise<CrmTicketStageRow[]> {
  return (await db
    .prepare('SELECT * FROM crm_ticket_stages WHERE user_id = ? ORDER BY position ASC, name ASC')
    .all(workspaceId)) as CrmTicketStageRow[];
}

async function getStage(workspaceId: string, id: string, db: Db): Promise<CrmTicketStageRow | null> {
  return ((await db.prepare('SELECT * FROM crm_ticket_stages WHERE id = ? AND user_id = ?').get(id, workspaceId)) as
    | CrmTicketStageRow
    | undefined) ?? null;
}

export async function createTicketStage(
  workspaceId: string,
  data: { name: string; kind?: TicketStageKind },
  db: Db = getDb(),
): Promise<CrmTicketStageRow> {
  await ensureTicketStages(workspaceId, {}, db);
  const max = (await db
    .prepare('SELECT COALESCE(MAX(position), -1) AS m FROM crm_ticket_stages WHERE user_id = ?')
    .get(workspaceId)) as { m: number };
  const id = crypto.randomUUID();
  await db
    .prepare('INSERT INTO crm_ticket_stages (id, user_id, name, position, kind) VALUES (?, ?, ?, ?, ?)')
    .run(id, workspaceId, data.name, max.m + 1, data.kind ?? 'open');
  return (await getStage(workspaceId, id, db))!;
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
  const count = (await db.prepare('SELECT COUNT(*) AS n FROM crm_ticket_stages WHERE user_id = ?').get(workspaceId)) as { n: number };
  if (count.n <= 1) return { ok: false, reason: 'last' };
  await db.prepare('DELETE FROM crm_ticket_stages WHERE id = ? AND user_id = ?').run(id, workspaceId);
  return { ok: true };
}

// ---------- Tickets ----------

export type TicketListRow = CrmTicketRow & {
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
  SELECT t.*, s.name AS stage_name, s.kind AS stage_kind,
    NULLIF(trim(c.first_name || ' ' || c.last_name), '') AS contact_name, c.email AS contact_email,
    co.name AS company_name, co.domain AS company_domain, u.name AS owner_name, d.name AS deal_name,
    (SELECT MAX(CASE WHEN a.type = 'task' THEN a.done_at ELSE a.created_at END) FROM crm_activities a WHERE a.ticket_id = t.id) AS last_activity_at
  FROM crm_tickets t
  LEFT JOIN crm_ticket_stages s ON s.id = t.stage_id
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
  stageId?: string;
  status?: TicketStageKind;
  priority?: CrmTicketPriority;
  owner?: string;
  contactId?: string;
  companyId?: string;
  dealId?: string;
  ownerScope?: OwnerScope;
  sort?: (typeof TICKET_SORTS)[number];
  page?: number;
  pageSize?: number;
}

const PRIORITY_RANK = `CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4 END`;

const TICKET_ORDER: Record<NonNullable<TicketFilter['sort']>, string> = {
  newest: 't.created_at DESC, t.id',
  oldest: 't.created_at ASC, t.id',
  name: 't.name COLLATE NOCASE ASC, t.id',
  last_activity: 'last_activity_at IS NULL, last_activity_at DESC, t.created_at DESC',
  priority: `${PRIORITY_RANK}, t.created_at DESC, t.id`,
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
  // Filtrar por un asociado que la persona no ve no trae nada (no confirma el vínculo).
  if (f.contactId) {
    const fc = scopeAnd('fc', f.ownerScope);
    where.push(`t.contact_id = ? AND EXISTS (SELECT 1 FROM crm_contacts fc WHERE fc.id = t.contact_id AND fc.user_id = t.user_id${fc.sql})`);
    args.push(f.contactId, ...fc.args);
  }
  if (f.companyId) {
    const fco = scopeAnd('fco', f.ownerScope);
    where.push(`t.company_id = ? AND EXISTS (SELECT 1 FROM crm_companies fco WHERE fco.id = t.company_id AND fco.user_id = t.user_id${fco.sql})`);
    args.push(f.companyId, ...fco.args);
  }
  if (f.dealId) {
    const fd = scopeAnd('fd', f.ownerScope);
    where.push(`t.deal_id = ? AND EXISTS (SELECT 1 FROM crm_deals fd WHERE fd.id = t.deal_id AND fd.user_id = t.user_id${fd.sql})`);
    args.push(f.dealId, ...fd.args);
  }
  const scope = ownerScopeSql('t', f.ownerScope);
  if (scope.sql) {
    where.push(scope.sql);
    args.push(...scope.args);
  }
  return { where: where.join(' AND '), args };
}

export async function listTickets(
  workspaceId: string,
  f: TicketFilter = {},
  db: Db = getDb(),
): Promise<{ rows: TicketListRow[]; total: number }> {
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
    stageId: state.stage || undefined,
    owner: owner || undefined,
    status: pickOf(TICKET_STAGE_KINDS, state.status),
    priority: pickOf(CRM_TICKET_PRIORITIES, state.priority),
    sort: pickOf(TICKET_SORTS, state.sort) ?? 'newest',
  };
}

/**
 * Tickets para exportar, en el orden del listado y con tope: los que la persona ve, con los asociados
 * que no ve como privados. `ids`: solo esos (los elegidos en la tabla), dentro de lo que ve.
 */
export async function listTicketsForExport(
  workspaceId: string,
  f: TicketFilter,
  cap: number,
  ids?: readonly string[],
  db: Db = getDb(),
): Promise<{ rows: TicketListRow[]; total: number }> {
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

/** Tablero por etapa (hasta 100 tickets por columna, por posición). */
export async function listTicketsForBoard(
  workspaceId: string,
  f: Pick<TicketFilter, 'q' | 'owner' | 'priority' | 'ownerScope'> = {},
  db: Db = getDb(),
): Promise<TicketBoardStage[]> {
  const stages = await ensureTicketStages(workspaceId, {}, db);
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
  const stages = await ensureTicketStages(workspaceId, {}, db);
  let stageId = data.stageId;
  if (stageId && !stages.some((s) => s.id === stageId)) throw new CrmRefError('invalid_stage');
  stageId ??= (stages.find((s) => s.kind === 'open') ?? stages[0]).id;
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
  return (await db.prepare('SELECT * FROM crm_tickets WHERE id = ?').get(id)) as CrmTicketRow;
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
  const stage = data.stageId ? await getStage(workspaceId, data.stageId, db) : null;
  if (data.stageId && !stage) throw new CrmRefError('invalid_stage');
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
  return (await db.prepare('SELECT * FROM crm_tickets WHERE id = ?').get(id)) as CrmTicketRow;
}

export async function deleteTicket(workspaceId: string, id: string, db: Db = getDb()): Promise<boolean> {
  const ok = (await db.prepare('DELETE FROM crm_tickets WHERE id = ? AND user_id = ?').run(id, workspaceId)).changes > 0;
  if (ok) await db.prepare('DELETE FROM crm_activities WHERE user_id = ? AND ticket_id = ?').run(workspaceId, id);
  return ok;
}

/** Cmd+K: tickets por nombre, contacto o empresa. */
export async function searchTickets(workspaceId: string, q: string, ownerScope?: OwnerScope, limit = 8): Promise<TicketListRow[]> {
  return (await listTickets(workspaceId, { q, ownerScope, pageSize: limit })).rows;
}
