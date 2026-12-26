/**
 * CRM, página de Llamadas (el índice de llamadas de HubSpot): las llamadas
 * registradas del equipo con filtros por fecha, responsable, resultado,
 * dirección, canal y texto, en una lista paginada. Server-only.
 *
 * Privacidad, igual que Reuniones (lib/crm-meetings-index.ts):
 * - workspace: todo va con `a.user_id = ?`;
 * - registros: solo llamadas cuyos registros asociados se ven (activityScopeSql);
 * - chats de Lines: una llamada de un chat que quien mira no ve sale con el
 *   marcador y sin notas, y su texto no cuenta para la búsqueda.
 */
import { getDb } from './db';
import { activityScopeSql, inlineScopeSql, type OwnerScope } from './crm-visibility';
import { escapeLike } from './crm-filters';
import type { ChatReader } from './crm-chat-privacy';
import type { CrmActivityRow } from './schema/types';
import { CALL_PAGE_SIZE, callRangeBoundsUtc, channelValues, type CallFilter } from './crm-calls-index-shared';

export interface CallIndexRow extends CrmActivityRow {
  /** Cuándo fue la llamada (due_at o, si se registró sin fecha, created_at). */
  starts_at: string;
  contact_name: string | null;
  contact_email: string | null;
  company_name: string | null;
  deal_name: string | null;
  chat_private?: 1;
}

export interface CallIndexContext {
  workspaceId: string;
  /** Persona que mira (para "Mías"). */
  personId: string;
  ownerScope: OwnerScope | undefined;
  chatReader?: ChatReader | null;
  timeZone: string;
  now?: Date;
}

const START = 'COALESCE(a.due_at, a.created_at)';

/** `cc` es la empresa del contacto (para mostrarla y buscar por ella): solo si quien mira la ve. */
const joins = (scope: OwnerScope | undefined) => `
  FROM crm_activities a
  LEFT JOIN crm_contacts c ON c.id = a.contact_id
  LEFT JOIN crm_companies co ON co.id = a.company_id
  LEFT JOIN crm_companies cc ON cc.id = c.company_id AND cc.user_id = a.user_id AND ${inlineScopeSql('cc', scope)}
  LEFT JOIN crm_deals d ON d.id = a.deal_id`;

async function where(f: CallFilter, ctx: CallIndexContext, ids?: string[]): Promise<{ where: string[]; args: Array<string | number> }> {
  const where: string[] = ['a.user_id = ?', "a.type = 'call'"];
  const args: Array<string | number> = [ctx.workspaceId];
  const channels = channelValues(f.channel);
  if (channels) {
    where.push(`COALESCE(a.channel, '') IN (${channels.map(() => '?').join(', ')})`);
    args.push(...channels);
  }
  if (f.owner === 'unassigned') where.push('a.owner_id IS NULL');
  else if (f.owner) {
    const person = f.owner === 'me' ? ctx.personId : f.owner;
    // Sin owner, la llamada es del dueño del workspace (como las tareas y las reuniones).
    where.push(person === ctx.workspaceId ? 'COALESCE(a.owner_id, a.user_id) = ?' : 'a.owner_id = ?');
    args.push(person);
  }
  if (f.outcome === 'none') where.push("COALESCE(a.outcome, '') = ''");
  else if (f.outcome) {
    where.push('a.outcome = ?');
    args.push(f.outcome);
  }
  if (f.direction) {
    where.push('a.direction = ?');
    args.push(f.direction);
  }
  if (f.q) {
    const like = `%${escapeLike(f.q)}%`;
    const hidden = ctx.chatReader ? (await import('./crm-chat-privacy')).chatHiddenSql('a', ctx.chatReader) : null;
    where.push(`(((a.subject LIKE ? ESCAPE '\\' OR a.body LIKE ? ESCAPE '\\')${hidden ? ` AND NOT ${hidden.sql}` : ''})
      OR c.first_name LIKE ? ESCAPE '\\' OR c.last_name LIKE ? ESCAPE '\\' OR c.email LIKE ? ESCAPE '\\' OR c.phone LIKE ? ESCAPE '\\'
      OR co.name LIKE ? ESCAPE '\\' OR cc.name LIKE ? ESCAPE '\\' OR d.name LIKE ? ESCAPE '\\')`);
    args.push(like, like, ...(hidden?.args ?? []), like, like, like, like, like, like, like);
  }
  const vis = activityScopeSql('a', ctx.ownerScope);
  if (vis.sql) {
    where.push(vis.sql);
    args.push(...vis.args);
  }
  // Las elegidas en la lista: esas, sin mirar la pestaña de fechas.
  if (ids) {
    where.push(`a.id IN (${ids.map(() => '?').join(', ')})`);
    args.push(...ids);
    return { where, args };
  }
  const bounds = callRangeBoundsUtc(f.range, ctx.timeZone, ctx.now ?? new Date());
  if (bounds.start) {
    where.push(`${START} >= ?`);
    args.push(bounds.start);
  }
  if (bounds.end) {
    where.push(`${START} <= ?`);
    args.push(bounds.end);
  }
  return { where, args };
}

async function orderFor(sort: CallFilter['sort'], ctx: CallIndexContext): Promise<{ sql: string; args: string[] }> {
  if (sort === 'start') return { sql: `${START} ASC, a.id`, args: [] };
  if (sort === '-start') return { sql: `${START} DESC, a.id`, args: [] };
  // Sin duración, al final en los dos sentidos.
  if (sort === 'duration') return { sql: `a.duration_min IS NULL, a.duration_min ASC, ${START} DESC, a.id`, args: [] };
  if (sort === '-duration') return { sql: `a.duration_min IS NULL, a.duration_min DESC, ${START} DESC, a.id`, args: [] };
  const dir = sort === 'subject' ? 'ASC' : 'DESC';
  // Una llamada de un chat que quien mira no ve se ordena como sin título: su lugar no deja adivinar el texto.
  if (ctx.chatReader) {
    const hidden = (await import('./crm-chat-privacy')).chatHiddenSql('a', ctx.chatReader);
    if (hidden) return { sql: `CASE WHEN ${hidden.sql} THEN '' ELSE a.subject END COLLATE NOCASE ${dir}, ${START} DESC, a.id`, args: hidden.args };
  }
  return { sql: `a.subject COLLATE NOCASE ${dir}, ${START} DESC, a.id`, args: [] };
}

const SELECT = `SELECT a.*, ${START} AS starts_at,
    NULLIF(trim(c.first_name || ' ' || c.last_name), '') AS contact_name, c.email AS contact_email,
    COALESCE(co.name, cc.name) AS company_name, d.name AS deal_name`;

/** Una página de la lista (pestaña de fechas + filtros) y el total. */
export function listCalls(
  f: CallFilter,
  ctx: CallIndexContext,
  page = 1,
  pageSize = CALL_PAGE_SIZE,
): Promise<{ rows: CallIndexRow[]; total: number }> {
  const size = Math.min(Math.max(pageSize, 1), 200);
  return query(f, ctx, size, (Math.max(page, 1) - 1) * size);
}

/**
 * Exportar: las llamadas de la lista (pestaña de fechas, filtros y orden),
 * hasta `cap`, y cuántas son en total. Con `ids`, solo esas (las elegidas en
 * la lista). Las reglas de privacidad son las de la lista.
 */
export function listCallsForExport(f: CallFilter, ctx: CallIndexContext, cap: number, ids?: string[]): Promise<{ rows: CallIndexRow[]; total: number }> {
  if (ids && !ids.length) return Promise.resolve({ rows: [], total: 0 });
  return query(f, ctx, Math.max(1, cap), 0, ids);
}

/**
 * Cmd+K: las llamadas de cualquier canal y fecha cuyo texto coincide, con las
 * mismas reglas de privacidad que la lista (las de un chat oculto no se
 * encuentran por su texto).
 */
export async function searchCrmCalls(q: string, ctx: CallIndexContext, limit = 8): Promise<CallIndexRow[]> {
  const term = q.trim().slice(0, 200);
  if (!term) return [];
  return (await query({ range: 'all', channel: 'any', q: term, sort: '-start' }, ctx, Math.min(Math.max(limit, 1), 20), 0)).rows;
}

/**
 * Una sola llamada (la de `?call=`, desde Cmd+K o un link), de cualquier canal
 * y fecha, si quien mira la ve. Null si no existe o no la ve.
 */
export async function getCallForIndex(id: string, ctx: CallIndexContext): Promise<CallIndexRow | null> {
  const { rows } = await query({ range: 'all', channel: 'any', sort: '-start' }, ctx, 1, 0, [id]);
  return rows[0] ?? null;
}

/**
 * Las grabaciones de las llamadas hechas desde el navegador, por actividad: el
 * id de la llamada (para `/api/crm/voice/calls/<id>/recording`). Solo de las
 * actividades que se le pasan, que ya salieron de la lista con su privacidad.
 */
export async function recordingsByActivity(workspaceId: string, activityIds: string[]): Promise<Map<string, string>> {
  if (!activityIds.length) return new Map();
  const rows = (await getDb()
    .prepare(
      `SELECT id, activity_id FROM crm_calls
       WHERE user_id = ? AND recording_sid IS NOT NULL AND recording_sid != ''
         AND activity_id IN (${activityIds.map(() => '?').join(', ')})`,
    )
    .all(workspaceId, ...activityIds)) as Array<{ id: string; activity_id: string }>;
  return new Map(rows.map((r) => [r.activity_id, r.id]));
}

async function query(
  f: CallFilter,
  ctx: CallIndexContext,
  size: number,
  offset: number,
  ids?: string[],
): Promise<{ rows: CallIndexRow[]; total: number }> {
  const db = getDb();
  const w = await where(f, ctx, ids);
  const order = await orderFor(f.sort, ctx);
  const sqlWhere = w.where.join(' AND ');
  const [rows, count] = await Promise.all([
    db
      .prepare(`${SELECT} ${joins(ctx.ownerScope)} WHERE ${sqlWhere} ORDER BY ${order.sql} LIMIT ? OFFSET ?`)
      .all(...w.args, ...order.args, size, offset) as Promise<CallIndexRow[]>,
    db.prepare(`SELECT COUNT(*) AS c ${joins(ctx.ownerScope)} WHERE ${sqlWhere}`).get(...w.args) as Promise<{ c: number } | undefined>,
  ]);
  let out = rows;
  if (ctx.chatReader && rows.length) {
    const { redactChatTasks } = await import('./crm-chat-privacy');
    out = await redactChatTasks(ctx.workspaceId, rows, ctx.chatReader);
  }
  return { rows: out, total: Number(count?.c ?? 0) };
}
