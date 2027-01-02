/**
 * Inbox y Lines: historial de archivado. Cada vez que un chat entra o sale de Archivados queda una fila: cuándo, desde
 * dónde (la app, una acción en tanda, el asistente, el pospuesto, el teléfono, una regla automática, la API o el MCP)
 * y, si fue una persona del workspace, quién. Antes solo quedaba el estado actual del chat y el último pedido a
 * WhatsApp (wa_archive_push, una fila por chat), así que no había forma de ver lo que se archivó.
 *
 * `user_id` es el dueño del alcance: en Inbox, la persona dueña de la cuenta; en Lines, el workspace (groups_chats.user_id).
 * Con esa columna, lib/privacy.ts la exporta y la borra con la cuenta o el workspace (tests/unit/archive-events.test.ts).
 *
 * Escribir nunca rompe la acción que archiva: todo error se traga y queda en el log (sin datos del chat).
 * Server-only.
 */
import { getDb } from './db';

export type ArchiveHistoryApp = 'inbox' | 'lines';
export const ARCHIVE_SOURCES = ['app', 'bulk', 'assistant', 'snooze', 'phone', 'auto', 'api', 'mcp'] as const;
export type ArchiveSource = (typeof ARCHIVE_SOURCES)[number];

export function isArchiveSource(v: unknown): v is ArchiveSource {
  return typeof v === 'string' && (ARCHIVE_SOURCES as readonly string[]).includes(v);
}

const CHUNK = 100;

function newId(): string {
  return `are_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
}

/** Anota que estos chats se archivaron (o desarchivaron). En tandas de a CHUNK filas por INSERT. Nunca lanza. */
export async function recordArchiveEvents(
  app: ArchiveHistoryApp,
  scopeUserId: string,
  chatIds: string[],
  archived: boolean,
  source: ArchiveSource,
  actorId: string | null = null,
  now = new Date(),
): Promise<void> {
  const ids = [...new Set(chatIds.filter(Boolean))].slice(0, 1000);
  if (!ids.length || !scopeUserId) return;
  try {
    const db = getDb();
    const at = now.toISOString();
    for (let i = 0; i < ids.length; i += CHUNK) {
      const part = ids.slice(i, i + CHUNK);
      const args: Array<string | number | null> = [];
      for (const id of part) args.push(newId(), app, scopeUserId, id, actorId, archived ? 1 : 0, source, at);
      await db
        .prepare(
          `INSERT INTO archive_events (id, app, user_id, chat_id, actor_id, archived, source, created_at) VALUES ${part.map(() => '(?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}`,
        )
        .run(...args);
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[archive-events] record failed', app, source, (err as Error)?.name ?? 'error');
  }
}

/** Lo que pasó con el pedido a WhatsApp (solo en el evento más nuevo del chat, y no en los que vinieron del teléfono). */
export type DeliveryStatus = 'sent' | 'pending' | 'failed' | 'skipped';

export interface ArchiveHistoryItem {
  id: string;
  chatId: string;
  chatName: string;
  archived: boolean;
  source: ArchiveSource;
  actorId: string | null;
  at: string;
  delivery: DeliveryStatus | null;
  deliveryError: string;
}

export interface ArchiveHistoryPage {
  items: ArchiveHistoryItem[];
  next: string | null;
}

/** Motivos de wa_archive_push que no son fallas: no había nada que mandar. */
const SKIP_REASONS = new Set(['gone', 'superseded', 'unsupported', 'superseded_by_phone', 'by_send', 'no_reference']);

export function deliveryOf(p: { done_at: string | null; last_error: string; attempts: number } | null): { status: DeliveryStatus; error: string } | null {
  if (!p) return null;
  const err = String(p.last_error ?? '');
  if (p.done_at) {
    if (!err) return { status: 'sent', error: '' };
    return SKIP_REASONS.has(err) ? { status: 'skipped', error: err } : { status: 'failed', error: err };
  }
  if (err && !SKIP_REASONS.has(err) && Number(p.attempts) >= 2) return { status: 'failed', error: err };
  return { status: 'pending', error: '' };
}

function encodeCursor(at: string, id: string): string {
  return Buffer.from(`${at}|${id}`).toString('base64url');
}

function decodeCursor(raw: string | null | undefined): { at: string; id: string } | null {
  if (!raw) return null;
  try {
    const [at, id] = Buffer.from(raw, 'base64url').toString('utf8').split('|');
    return at && id ? { at, id } : null;
  } catch {
    return null;
  }
}

export interface HistoryQuery {
  source?: ArchiveSource | null;
  cursor?: string | null;
  limit?: number;
  /** Lines: el filtro de los chats que la persona puede ver (chatAccessSql de lib/groups-access.ts, alias c). */
  access?: { sql: string; args: Array<string | number> } | null;
}

/**
 * El historial de un alcance, lo más nuevo primero. Inbox: solo chats de la persona dueña (inbox_threads.owner_id).
 * Lines: solo chats del workspace (groups_chats.user_id) y, con `access`, solo los que la persona ve.
 */
export async function listArchiveHistory(app: ArchiveHistoryApp, scopeUserId: string, q: HistoryQuery = {}): Promise<ArchiveHistoryPage> {
  const limit = Math.min(Math.max(Math.floor(q.limit ?? 50), 1), 200);
  const cur = decodeCursor(q.cursor);
  const chats = app === 'inbox' ? 'inbox_threads' : 'groups_chats';
  const owner = app === 'inbox' ? 'c.owner_id' : 'c.user_id';
  const name = app === 'inbox' ? "COALESCE(NULLIF(c.title, ''), c.handle, '')" : "COALESCE(c.name, '')";
  // Los chats borrados (Inbox: removed_at; Lines: "Eliminar chat", hidden_at) no salen, como en la lista.
  const where: string[] = ['e.app = ?', 'e.user_id = ?', `${owner} = ?`, app === 'inbox' ? 'c.removed_at IS NULL' : 'c.hidden_at IS NULL'];
  const args: Array<string | number> = [app, scopeUserId, scopeUserId];
  if (q.source) {
    where.push('e.source = ?');
    args.push(q.source);
  }
  if (q.access) {
    where.push(`(${q.access.sql})`);
    args.push(...q.access.args);
  }
  if (cur) {
    where.push('(e.created_at < ? OR (e.created_at = ? AND e.id < ?))');
    args.push(cur.at, cur.at, cur.id);
  }
  const rows = (await getDb()
    .prepare(
      `SELECT e.id, e.chat_id, e.archived, e.source, e.actor_id, e.created_at, ${name} AS chat_name,
         p.done_at AS p_done, p.last_error AS p_error, p.attempts AS p_attempts, p.archived AS p_archived,
         (SELECT e2.id FROM archive_events e2 WHERE e2.app = e.app AND e2.chat_id = e.chat_id ORDER BY e2.created_at DESC, e2.id DESC LIMIT 1) AS newest
       FROM archive_events e
       JOIN ${chats} c ON c.id = e.chat_id
       LEFT JOIN wa_archive_push p ON p.app = e.app AND p.chat_id = e.chat_id
       WHERE ${where.join(' AND ')}
       ORDER BY e.created_at DESC, e.id DESC
       LIMIT ?`,
    )
    .all(...args, limit + 1)) as Array<{
    id: string;
    chat_id: string;
    archived: number;
    source: string;
    actor_id: string | null;
    created_at: string;
    chat_name: string;
    p_done: string | null;
    p_error: string | null;
    p_attempts: number | null;
    p_archived: number | null;
    newest: string | null;
  }>;
  const items = rows.slice(0, limit).map((r): ArchiveHistoryItem => {
    // El estado del pedido a WhatsApp es del último cambio del chat, y solo si salió de acá.
    const own = r.newest === r.id && r.source !== 'phone' && r.p_archived !== null && Number(r.p_archived) === Number(r.archived);
    const d = own ? deliveryOf({ done_at: r.p_done, last_error: r.p_error ?? '', attempts: Number(r.p_attempts ?? 0) }) : null;
    return {
      id: r.id,
      chatId: r.chat_id,
      chatName: r.chat_name,
      archived: Number(r.archived) === 1,
      source: isArchiveSource(r.source) ? r.source : 'app',
      actorId: r.actor_id,
      at: r.created_at,
      delivery: d?.status ?? null,
      deliveryError: d?.error ?? '',
    };
  });
  const last = items[items.length - 1];
  return { items, next: rows.length > limit && last ? encodeCursor(last.at, last.id) : null };
}
