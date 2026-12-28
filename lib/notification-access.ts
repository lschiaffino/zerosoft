/**
 * Quién puede ver hoy lo que nombra un aviso guardado.
 *
 * Los avisos guardan el título del issue, project o iniciativa del momento en
 * que se crearon. Si la persona después pierde el acceso (dejó el workspace,
 * el team pasó a privado, es invitada de Track sin ese team), el aviso no se
 * muestra en ningún lado: la bandeja, la campana y su contador, la app de
 * escritorio, los emails de Track y las herramientas MCP (que usan las rutas).
 *
 * La regla es la de la bandeja (lib/notification-inbox.ts):
 * - issue: su team es de un workspace de la persona (dueña o miembro, o
 *   propio) y lo ve según lib/track-access (privado, invitado);
 * - project o iniciativa: la persona es del workspace y no es invitada (los
 *   invitados no ven projects ni iniciativas).
 * - y en los tres: la persona tiene Track en ese workspace hoy (Miembros, Apps
 *   del workspace, dos pasos; lib/workspace-apps personCanUseApp).
 * - chat de Lines (o un ticket o una tarea de ese chat): la persona sigue en el
 *   workspace del chat, con Lines abierta, y ve esa línea y ese chat (líneas,
 *   etiquetas; lib/groups-access).
 * - resumen de updates de Track (Pulse, source_type 'track_pulse'): la persona
 *   sigue teniendo Track en ese workspace y no es invitada.
 * Un aviso de algo que ya no existe se deja como está.
 */
import { getDb } from './db';
import type { NotificationRow } from './db';
import { trackVisibleExpr } from './track-access';
import { ownerSpaceSql } from './workspace';
import { countUnreadNotifications, hidePathsSql, listNotifications, type NotificationListOptions } from './notifications';

/** Lo que hace falta de un aviso para saber si se ve (source_* pueden faltar en filas viejas). */
export interface AccessRow {
  id: string;
  source_type: string | null;
  source_id: string | null;
  href: string | null;
}
type Source = Omit<AccessRow, 'id'>;

/** El issue que nombra el aviso, tal como está hoy (título y status actuales). */
export interface VisibleIssue {
  id: string;
  identifier: string;
  title: string;
  statusName: string | null;
  statusColor: string | null;
  statusCategory: string | null;
}

/** Id del issue de Track al que apunta un aviso (por su origen o por el link). */
const ISSUE_SOURCES = new Set(['track_issue', 'track_triage', 'track_sla', 'track_agent']);

export function issueIdOf(n: Source): string | null {
  if (n.source_type && ISSUE_SOURCES.has(n.source_type) && n.source_id) return n.source_id;
  const m = /\/app\/track\/issues\/([A-Za-z0-9_-]+)/.exec(n.href ?? '');
  return m ? m[1] : null;
}

/** Id del project (track_plans) que nombra el aviso, si no es de un issue. */
export function planIdOf(n: Source): string | null {
  if (n.source_type === 'track_plan' && n.source_id) return n.source_id;
  const m = /\/app\/track\/projects\/([A-Za-z0-9_-]+)/.exec(n.href ?? '');
  return m ? m[1] : null;
}

/** Id de la iniciativa que nombra el aviso. */
export function initiativeIdOf(n: Source): string | null {
  if (n.source_type === 'track_initiative' && n.source_id) return n.source_id;
  const m = /\/app\/track\/initiatives\/([A-Za-z0-9_-]+)/.exec(n.href ?? '');
  return m ? m[1] : null;
}

/** Id del chat de Lines que nombra el aviso (por su origen o por el link). */
export function linesChatIdOf(n: Source): string | null {
  if (n.source_type === 'groups_chat' && n.source_id) return n.source_id;
  const m = /\/app\/lines\/inbox\/([A-Za-z0-9_%-]+)/.exec(n.href ?? '');
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}

/** Id del ticket de Lines del aviso (el chat sale del ticket). */
function linesTicketIdOf(n: Source): string | null {
  return n.source_type === 'groups_ticket' && n.source_id ? n.source_id : null;
}

/**
 * El workspace (id de quien lo creó) de un aviso del resumen de updates de Track. Su source_id es
 * `<team>:<dueño>@<hasta>` (lib/track-updates-email pulseNoticeSource).
 */
export function pulseOwnerOf(n: Source): string | null {
  if (n.source_type !== 'track_pulse' || !n.source_id) return null;
  const key = n.source_id.split('@')[0];
  const at = key.indexOf(':');
  return at >= 0 && key.slice(at + 1) ? key.slice(at + 1) : null;
}

/** Workspaces (por id de dueño) de `owners` donde la persona hoy no tiene Track o es invitada. */
async function hiddenPulseWorkspaces(userId: string, owners: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (!owners.length) return out;
  const { personCanUseApp } = await import('./workspace-apps');
  for (const owner of new Set(owners)) {
    const access = await personCanUseApp(owner, userId, 'track').catch(() => null);
    if (!access || access.role === 'guest') out.add(owner);
  }
  return out;
}

export function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Condición "la persona es del workspace de `alias`" (project o iniciativa):
 * dueña o miembro del team, o, sin team, del espacio del owner (la dueña o
 * una persona de un workspace nuevo, lib/workspace ownerSpaceSql), y no
 * invitada (los invitados de Track no ven projects ni iniciativas,
 * lib/track-plans). Usa los 5 argumentos de memberArgs.
 */
export function memberSql(alias: string): string {
  return `((${alias}.team_id IN (SELECT team_id FROM team_members WHERE user_id = ?)
      OR ${alias}.team_id IN (SELECT id FROM teams WHERE owner_id = ?)
      OR (${alias}.team_id IS NULL AND ${ownerSpaceSql(`${alias}.owner_id`, '?')}))
    AND NOT EXISTS (SELECT 1 FROM track_guests g WHERE g.workspace_id = COALESCE(${alias}.team_id, ${alias}.owner_id)
      AND g.email = (SELECT lower(u0.email) FROM users u0 WHERE u0.id = ?)))`;
}

export function memberArgs(userId: string): string[] {
  return [userId, userId, userId, userId, userId];
}

/** El workspace (id del dueño) de una fila de Track con team_id / owner_id (alias). */
function trackWsSql(alias: string): string {
  return `COALESCE((SELECT tw.owner_id FROM teams tw WHERE tw.id = ${alias}.team_id), ${alias}.owner_id)`;
}

/** ¿La persona tiene Track hoy en el workspace `ws`? Una vez por workspace (en el cache, con la clave `track:<ws>`). */
async function trackAccessFor(userId: string, ws: string, cache: LinesAccessCache): Promise<boolean> {
  const key = `track:${ws}`;
  if (!cache.has(key)) {
    const { personCanUseApp } = await import('./workspace-apps');
    cache.set(key, (await personCanUseApp(ws, userId, 'track')) ? { sql: null } : null);
  }
  return cache.get(key) !== null;
}

/** Ids de `table` (track_plans o track_initiatives) que existen y la persona hoy no ve (o no tiene Track en su workspace). */
async function hiddenEntities(userId: string, table: 'track_plans' | 'track_initiatives', ids: string[], cache: LinesAccessCache): Promise<Set<string>> {
  const out = new Set<string>();
  for (const part of chunks([...new Set(ids)], 400)) {
    const rows = (await getDb()
      .prepare(`SELECT e.id, CASE WHEN ${memberSql('e')} THEN 1 ELSE 0 END AS can_see, ${trackWsSql('e')} AS ws FROM ${table} e WHERE e.id IN (${part.map(() => '?').join(', ')})`)
      .all(...memberArgs(userId), ...part)) as Array<{ id: string; can_see: number; ws: string | null }>;
    for (const r of rows) {
      if (!r.can_see || !r.ws || !(await trackAccessFor(userId, r.ws, cache))) out.add(r.id);
    }
  }
  return out;
}

/**
 * Issues que nombran los avisos: los que la persona ve hoy (con título y
 * status) y el conjunto de los que existen pero no ve.
 */
export async function issuesFor(userId: string, issueIds: string[], cache: LinesAccessCache = new Map()): Promise<{ visible: Map<string, VisibleIssue>; hidden: Set<string> }> {
  const visible = new Map<string, VisibleIssue>();
  const hidden = new Set<string>();
  if (!issueIds.length) return { visible, hidden };
  const db = getDb();
  for (const part of chunks([...new Set(issueIds)], 300)) {
    const marks = part.map(() => '?').join(', ');
    const rows = (await db
      .prepare(
        `SELECT i.id, i.identifier, i.title, s.name AS status_name, s.color AS status_color, s.category AS status_category,
                CASE WHEN (p.team_id IN (SELECT team_id FROM team_members WHERE user_id = ?)
                        OR p.team_id IN (SELECT id FROM teams WHERE owner_id = ?)
                        OR (p.team_id IS NULL AND ${ownerSpaceSql('p.owner_id', '?')}))
                      AND ${trackVisibleExpr('p', '?')} THEN 1 ELSE 0 END AS can_see,
                ${trackWsSql('p')} AS ws
           FROM track_issues_live i
           JOIN track_projects p ON p.id = i.project_id
           LEFT JOIN track_statuses s ON s.id = i.status_id
          WHERE i.id IN (${marks})`,
      )
      .all(userId, userId, userId, userId, userId, userId, userId, ...part)) as Array<{
      id: string;
      identifier: string;
      title: string;
      status_name: string | null;
      status_color: string | null;
      status_category: string | null;
      can_see: number;
      ws: string | null;
    }>;
    for (const r of rows) {
      if (!r.can_see || !r.ws || !(await trackAccessFor(userId, r.ws, cache))) {
        hidden.add(r.id);
        continue;
      }
      visible.set(r.id, {
        id: r.id,
        identifier: r.identifier,
        title: r.title,
        statusName: r.status_name,
        statusColor: r.status_color,
        statusCategory: r.status_category,
      });
    }
  }
  return { visible, hidden };
}

/**
 * Lo que se calcula una vez por workspace al mirar avisos (la campana pide de
 * a tandas). Clave `<ws>`: si la persona tiene Lines ahí y su filtro de chats
 * (null = sin Lines, no ve ningún chat; `sql` null = ve todos). Clave
 * `track:<ws>`: si tiene Track ahí (null = no).
 */
export type LinesAccessCache = Map<string, { sql: { sql: string; args: string[] } | null } | null>;

async function linesAccessFor(userId: string, ws: string, cache: LinesAccessCache): Promise<{ sql: { sql: string; args: string[] } | null } | null> {
  if (cache.has(ws)) return cache.get(ws)!;
  const { personCanUseApp } = await import('./workspace-apps');
  const { chatAccessSql, groupsViewer } = await import('./groups-access');
  const access = await personCanUseApp(ws, userId, 'groups');
  const out = access ? { sql: chatAccessSql(await groupsViewer(ws, userId, access.role), 'c') } : null;
  cache.set(ws, out);
  return out;
}

/**
 * Chats de Lines (por id) que existen y la persona hoy no ve: dejó el
 * workspace del chat, no tiene Lines (Miembros o Apps del workspace) o no ve
 * esa línea o ese chat (etiquetas).
 */
async function hiddenChats(userId: string, chatIds: string[], cache: LinesAccessCache): Promise<Set<string>> {
  const out = new Set<string>();
  if (!chatIds.length) return out;
  const db = getDb();
  const byWs = new Map<string, string[]>();
  for (const part of chunks([...new Set(chatIds)], 400)) {
    const rows = (await db
      .prepare(`SELECT id, user_id FROM groups_chats WHERE id IN (${part.map(() => '?').join(', ')})`)
      .all(...part)) as Array<{ id: string; user_id: string }>;
    for (const r of rows) {
      const list = byWs.get(r.user_id);
      if (list) list.push(r.id);
      else byWs.set(r.user_id, [r.id]);
    }
  }
  for (const [ws, ids] of byWs) {
    const access = await linesAccessFor(userId, ws, cache);
    if (!access) {
      for (const id of ids) out.add(id);
      continue;
    }
    const sql = access.sql;
    if (!sql) continue;
    for (const part of chunks(ids, 400)) {
      const seen = (await db
        .prepare(`SELECT c.id FROM groups_chats c WHERE c.user_id = ? AND c.id IN (${part.map(() => '?').join(', ')}) AND ${sql.sql}`)
        .all(ws, ...part, ...sql.args)) as Array<{ id: string }>;
      const visible = new Set(seen.map((r) => r.id));
      for (const id of part) if (!visible.has(id)) out.add(id);
    }
  }
  return out;
}

/**
 * Tickets de Lines: el chat de cada uno y los que la persona no ve. Uno sin
 * chat (manual, o el chat se borró) se ve si tiene Lines en ese workspace.
 */
async function ticketChats(userId: string, ticketIds: string[], cache: LinesAccessCache): Promise<{ chats: Map<string, string>; hidden: Set<string> }> {
  const chats = new Map<string, string>();
  const hidden = new Set<string>();
  for (const part of chunks([...new Set(ticketIds)], 400)) {
    const rows = (await getDb()
      .prepare(`SELECT id, user_id, chat_id FROM groups_tickets WHERE id IN (${part.map(() => '?').join(', ')})`)
      .all(...part)) as Array<{ id: string; user_id: string; chat_id: string | null }>;
    for (const r of rows) {
      if (r.chat_id) chats.set(r.id, r.chat_id);
      else if (!(await linesAccessFor(userId, r.user_id, cache))) hidden.add(r.id);
    }
  }
  return { chats, hidden };
}

export interface NotificationAccess {
  /** Avisos que la persona hoy no puede ver. */
  hidden: Set<string>;
  /** Issues que nombran los avisos y la persona ve hoy. */
  issues: Map<string, VisibleIssue>;
}

/** Qué avisos de `rows` (todos de `userId`) no se muestran y los issues que sí. `cache`: el acceso a Lines entre tandas. */
export async function notificationAccess(userId: string, rows: readonly AccessRow[], cache: LinesAccessCache = new Map()): Promise<NotificationAccess> {
  const issueIds = rows.map(issueIdOf);
  const planIds = rows.map((n, i) => (issueIds[i] ? null : planIdOf(n)));
  const initiativeIds = rows.map((n, i) => (issueIds[i] || planIds[i] ? null : initiativeIdOf(n)));
  const present = (xs: Array<string | null>) => xs.filter((v): v is string => Boolean(v));
  const tracked = (i: number) => Boolean(issueIds[i] || planIds[i] || initiativeIds[i]);
  const ticketIds = rows.map((n, i) => (tracked(i) ? null : linesTicketIdOf(n)));
  const tickets = await ticketChats(userId, present(ticketIds), cache);
  const chatIds = rows.map((n, i) => (tracked(i) ? null : ticketIds[i] ? (tickets.chats.get(ticketIds[i]!) ?? null) : linesChatIdOf(n)));
  const pulseOwners = rows.map(pulseOwnerOf);
  const [issues, hiddenPlans, hiddenInitiatives, chatsHidden, pulseHidden] = await Promise.all([
    issuesFor(userId, present(issueIds), cache),
    hiddenEntities(userId, 'track_plans', present(planIds), cache),
    hiddenEntities(userId, 'track_initiatives', present(initiativeIds), cache),
    hiddenChats(userId, present(chatIds), cache),
    hiddenPulseWorkspaces(userId, present(pulseOwners)),
  ]);
  const hidden = new Set<string>();
  rows.forEach((n, i) => {
    const issueId = issueIds[i];
    const planId = planIds[i];
    const initiativeId = initiativeIds[i];
    const chatId = chatIds[i];
    if (
      (issueId && issues.hidden.has(issueId)) ||
      (planId && hiddenPlans.has(planId)) ||
      (initiativeId && hiddenInitiatives.has(initiativeId)) ||
      (chatId && chatsHidden.has(chatId)) ||
      (pulseOwners[i] && pulseHidden.has(pulseOwners[i]!)) ||
      // Un resumen sin workspace que se pueda leer no se muestra.
      (n.source_type === 'track_pulse' && !pulseOwners[i]) ||
      (ticketIds[i] && tickets.hidden.has(ticketIds[i]!))
    ) {
      hidden.add(n.id);
    }
  });
  return { hidden, issues: issues.visible };
}

/** Solo los avisos que la persona puede ver hoy. */
export async function visibleNotifications<T extends AccessRow>(userId: string, rows: readonly T[], cache?: LinesAccessCache): Promise<T[]> {
  if (!rows.length) return [];
  const { hidden } = await notificationAccess(userId, rows, cache);
  return rows.filter((n) => !hidden.has(n.id));
}

/** Avisos que pueden nombrar algo de Track o un chat de Lines (los únicos que se filtran por acceso). */
const TRACK_ROWS_SQL =
  "(source_type LIKE 'track\\_%' ESCAPE '\\' OR href LIKE '%/app/track/%' OR source_type LIKE 'groups\\_%' ESCAPE '\\' OR href LIKE '%/app/lines/%')";

/** Tope de avisos que se miran para armar una página. */
const LIST_SCAN_LIMIT = 2000;

/**
 * listNotifications sin los avisos que la persona hoy no ve (y sin los que
 * `keep` descarta). Pagina sobre lo que queda: lee de a tandas desde el
 * principio hasta llenar la página pedida.
 */
export async function listVisibleNotifications(
  userId: string,
  options: NotificationListOptions = {},
  keep?: (n: NotificationRow) => boolean,
): Promise<NotificationRow[]> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
  const page = Math.max(options.page ?? 1, 1);
  const want = page * limit;
  // Tandas chicas para la campana (5 avisos), de hasta 100 para páginas grandes.
  const size = Math.min(100, Math.max(want * 2, 20));
  const out: NotificationRow[] = [];
  const cache: LinesAccessCache = new Map();
  for (let batch = 1; batch * size <= LIST_SCAN_LIMIT; batch++) {
    const rows = await listNotifications(userId, { ...options, limit: size, page: batch });
    const shown = await visibleNotifications(userId, keep ? rows.filter(keep) : rows, cache);
    out.push(...shown);
    if (out.length >= want || rows.length < size) break;
  }
  return out.slice((page - 1) * limit, want);
}

/**
 * Sin leer para la campana: countUnreadNotifications menos los avisos sin leer
 * de cosas que la persona hoy no ve.
 */
export async function countVisibleUnread(userId: string, opts: { hidePaths?: readonly string[] } = {}): Promise<number> {
  const total = await countUnreadNotifications(userId, opts);
  if (!total) return 0;
  const hide = hidePathsSql(opts.hidePaths);
  const rows = (await getDb()
    .prepare(
      `SELECT id, source_type, source_id, href FROM notifications
        WHERE user_id = ? AND read_at IS NULL AND (snoozed_until IS NULL OR snoozed_until <= ?) AND ${TRACK_ROWS_SQL}${hide.sql}
        ORDER BY created_at DESC LIMIT ?`,
    )
    .all(userId, new Date().toISOString(), ...hide.args, LIST_SCAN_LIMIT)) as AccessRow[];
  if (!rows.length) return total;
  const { hidden } = await notificationAccess(userId, rows);
  return Math.max(total - hidden.size, 0);
}
