/**
 * CRM, página de Reuniones (el índice de reuniones de HubSpot): las reuniones
 * del equipo con filtros por fecha, owner, resultado y texto, en lista paginada
 * o en una semana de calendario. Server-only.
 *
 * Privacidad, igual que el listado de tareas (lib/crm-tasks-index.ts):
 * - workspace: todo va con `a.user_id = ?`;
 * - registros: solo reuniones cuyos registros asociados se ven (activityScopeSql);
 * - chats de Lines: una reunión de un chat que quien mira no ve sale con el
 *   marcador y sin notas, y su texto no cuenta para la búsqueda.
 */
import { getDb } from './db';
import { activityScopeSql, inlineScopeSql, type OwnerScope } from './crm-visibility';
import { escapeLike } from './crm-filters';
import type { ChatReader } from './crm-chat-privacy';
import type { CrmActivityRow } from './schema/types';
import {
  MEETING_CALENDAR_LIMIT,
  MEETING_PAGE_SIZE,
  daysRangeUtc,
  rangeBoundsUtc,
  type MeetingFilter,
} from './crm-meetings-shared';

export interface MeetingIndexRow extends CrmActivityRow {
  /** Inicio de la reunión (due_at o, si se registró sin hora, created_at). */
  starts_at: string;
  contact_name: string | null;
  contact_email: string | null;
  company_name: string | null;
  deal_name: string | null;
  chat_private?: 1;
}

export interface MeetingIndexContext {
  workspaceId: string;
  /** Persona que mira (para "Mías"). */
  personId: string;
  ownerScope: OwnerScope | undefined;
  chatReader?: ChatReader | null;
  timeZone: string;
  now?: Date;
}

const START = 'COALESCE(a.due_at, a.created_at)';

/**
 * `cc` es la empresa del contacto (para mostrarla y buscar por ella cuando la
 * reunión no la tiene asociada): solo si quien mira la ve.
 */
const joins = (scope: OwnerScope | undefined) => `
  FROM crm_activities a
  LEFT JOIN crm_contacts c ON c.id = a.contact_id
  LEFT JOIN crm_companies co ON co.id = a.company_id
  LEFT JOIN crm_companies cc ON cc.id = c.company_id AND cc.user_id = a.user_id AND ${inlineScopeSql('cc', scope)}
  LEFT JOIN crm_deals d ON d.id = a.deal_id`;

/** Condiciones del filtro (sin el rango de fechas) sobre `crm_activities a`. */
async function baseWhere(f: MeetingFilter, ctx: MeetingIndexContext): Promise<{ where: string[]; args: Array<string | number> }> {
  const where: string[] = ['a.user_id = ?', "a.type = 'meeting'"];
  const args: Array<string | number> = [ctx.workspaceId];
  if (f.owner === 'unassigned') where.push('a.owner_id IS NULL');
  else if (f.owner) {
    const person = f.owner === 'me' ? ctx.personId : f.owner;
    // Sin owner, la reunión es del dueño del workspace (como las tareas).
    where.push(person === ctx.workspaceId ? 'COALESCE(a.owner_id, a.user_id) = ?' : 'a.owner_id = ?');
    args.push(person);
  }
  if (f.outcome === 'none') where.push("COALESCE(a.outcome, '') = ''");
  else if (f.outcome) {
    where.push('a.outcome = ?');
    args.push(f.outcome);
  }
  if (f.q) {
    const like = `%${escapeLike(f.q)}%`;
    const hidden = ctx.chatReader ? (await import('./crm-chat-privacy')).chatHiddenSql('a', ctx.chatReader) : null;
    where.push(`(((a.subject LIKE ? ESCAPE '\\' OR a.body LIKE ? ESCAPE '\\')${hidden ? ` AND NOT ${hidden.sql}` : ''})
      OR c.first_name LIKE ? ESCAPE '\\' OR c.last_name LIKE ? ESCAPE '\\' OR c.email LIKE ? ESCAPE '\\'
      OR co.name LIKE ? ESCAPE '\\' OR cc.name LIKE ? ESCAPE '\\' OR d.name LIKE ? ESCAPE '\\')`);
    args.push(like, like, ...(hidden?.args ?? []), like, like, like, like, like, like);
  }
  const vis = activityScopeSql('a', ctx.ownerScope);
  if (vis.sql) {
    where.push(vis.sql);
    args.push(...vis.args);
  }
  return { where, args };
}

function withBounds(where: string[], args: Array<string | number>, bounds: { start?: string; end?: string }) {
  if (bounds.start) {
    where.push(`${START} >= ?`);
    args.push(bounds.start);
  }
  if (bounds.end) {
    where.push(`${START} <= ?`);
    args.push(bounds.end);
  }
}

async function orderFor(sort: MeetingFilter['sort'], ctx: MeetingIndexContext): Promise<{ sql: string; args: string[] }> {
  if (sort === 'start') return { sql: `${START} ASC, a.id`, args: [] };
  if (sort === '-start') return { sql: `${START} DESC, a.id`, args: [] };
  const dir = sort === 'subject' ? 'ASC' : 'DESC';
  // Una reunión de un chat que quien mira no ve se ordena como sin título: su lugar no deja adivinar el texto.
  if (ctx.chatReader) {
    const hidden = (await import('./crm-chat-privacy')).chatHiddenSql('a', ctx.chatReader);
    if (hidden) return { sql: `CASE WHEN ${hidden.sql} THEN '' ELSE a.subject END COLLATE NOCASE ${dir}, ${START} DESC`, args: hidden.args };
  }
  return { sql: `a.subject COLLATE NOCASE ${dir}, ${START} DESC`, args: [] };
}

const SELECT = `SELECT a.*, ${START} AS starts_at,
    NULLIF(trim(c.first_name || ' ' || c.last_name), '') AS contact_name, c.email AS contact_email,
    COALESCE(co.name, cc.name) AS company_name, d.name AS deal_name`;

async function redact(rows: MeetingIndexRow[], ctx: MeetingIndexContext): Promise<MeetingIndexRow[]> {
  if (!ctx.chatReader || !rows.length) return rows;
  const { redactChatTasks } = await import('./crm-chat-privacy');
  return redactChatTasks(ctx.workspaceId, rows, ctx.chatReader);
}

/** Una página de la lista (pestaña de fechas + filtros) y el total. */
export async function listMeetings(
  f: MeetingFilter,
  ctx: MeetingIndexContext,
  page = 1,
  pageSize = MEETING_PAGE_SIZE,
): Promise<{ rows: MeetingIndexRow[]; total: number }> {
  const db = getDb();
  const { where, args } = await baseWhere(f, ctx);
  withBounds(where, args, rangeBoundsUtc(f.range, ctx.timeZone, ctx.now ?? new Date()));
  const size = Math.min(Math.max(pageSize, 1), 200);
  const offset = (Math.max(page, 1) - 1) * size;
  const order = await orderFor(f.sort, ctx);
  const [rows, count] = await Promise.all([
    db
      .prepare(`${SELECT} ${joins(ctx.ownerScope)} WHERE ${where.join(' AND ')} ORDER BY ${order.sql} LIMIT ? OFFSET ?`)
      .all(...args, ...order.args, size, offset) as Promise<MeetingIndexRow[]>,
    db.prepare(`SELECT COUNT(*) AS c ${joins(ctx.ownerScope)} WHERE ${where.join(' AND ')}`).get(...args) as Promise<{ c: number } | undefined>,
  ]);
  return { rows: await redact(rows, ctx), total: Number(count?.c ?? 0) };
}

/**
 * Cmd+K: reuniones por título, notas, contacto, empresa o deal, de todas las
 * fechas, las más recientes primero. Con las mismas reglas de la lista, así
 * también aparecen las que no tienen registro asociado (las otras se
 * encuentran además por su registro).
 */
export async function searchMeetings(q: string, ctx: MeetingIndexContext, limit = 8): Promise<MeetingIndexRow[]> {
  const term = q.trim().slice(0, 200);
  if (!term) return [];
  const filter: MeetingFilter = { view: 'list', range: 'all', q: term, sort: '-start', span: 'week' };
  return (await listMeetings(filter, ctx, 1, limit)).rows;
}

/**
 * Exportar: las reuniones de la lista (pestaña de fechas, filtros y orden),
 * hasta `cap`, y cuántas son en total. Con `ids`, solo esas (las elegidas en
 * la lista), sin mirar el rango de fechas. Las reglas de privacidad son las de
 * la lista: lo que quien exporta no ve no sale.
 */
export async function listMeetingsForExport(
  f: MeetingFilter,
  ctx: MeetingIndexContext,
  cap: number,
  ids?: string[],
): Promise<{ rows: MeetingIndexRow[]; total: number }> {
  const db = getDb();
  const { where, args } = await baseWhere(f, ctx);
  if (ids) {
    if (!ids.length) return { rows: [], total: 0 };
    where.push(`a.id IN (${ids.map(() => '?').join(', ')})`);
    args.push(...ids);
  } else {
    withBounds(where, args, rangeBoundsUtc(f.range, ctx.timeZone, ctx.now ?? new Date()));
  }
  const order = await orderFor(f.sort, ctx);
  const [rows, count] = await Promise.all([
    db
      .prepare(`${SELECT} ${joins(ctx.ownerScope)} WHERE ${where.join(' AND ')} ORDER BY ${order.sql} LIMIT ?`)
      .all(...args, ...order.args, Math.max(1, cap)) as Promise<MeetingIndexRow[]>,
    db.prepare(`SELECT COUNT(*) AS c ${joins(ctx.ownerScope)} WHERE ${where.join(' AND ')}`).get(...args) as Promise<{ c: number } | undefined>,
  ]);
  return { rows: await redact(rows, ctx), total: Number(count?.c ?? 0) };
}

/** Las reuniones de la semana que empieza en `monday` (días de la zona de quien mira), con los filtros. */
export function listMeetingsInWeek(
  f: MeetingFilter,
  ctx: MeetingIndexContext,
  monday: string,
): Promise<{ rows: MeetingIndexRow[]; truncated: boolean }> {
  return listMeetingsInDays(f, ctx, monday, 7);
}

/** Las reuniones de los días [from, from + days) de la zona de quien mira (el día, la semana o el mes del calendario), con los filtros. */
export async function listMeetingsInDays(
  f: MeetingFilter,
  ctx: MeetingIndexContext,
  from: string,
  days: number,
): Promise<{ rows: MeetingIndexRow[]; truncated: boolean }> {
  const db = getDb();
  const { where, args } = await baseWhere(f, ctx);
  withBounds(where, args, daysRangeUtc(from, Math.min(Math.max(days, 1), 42), ctx.timeZone));
  const rows = (await db
    .prepare(`${SELECT} ${joins(ctx.ownerScope)} WHERE ${where.join(' AND ')} ORDER BY ${START} ASC, a.id LIMIT ?`)
    .all(...args, MEETING_CALENDAR_LIMIT + 1)) as MeetingIndexRow[];
  const truncated = rows.length > MEETING_CALENDAR_LIMIT;
  return { rows: await redact(truncated ? rows.slice(0, MEETING_CALENDAR_LIMIT) : rows, ctx), truncated };
}
