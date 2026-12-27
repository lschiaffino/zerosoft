/**
 * Inbox: los CSV de la persona. Los chats (todos los canales, con en qué estado están) y los mensajes de un período.
 * Los arman la descarga (/api/inbox/export) y las exportaciones programadas (lib/chat-exports.ts). Inbox es personal:
 * solo lo de `owner`, sin los chats que sacó de la bandeja ni los mensajes que borró para sí. Server-only.
 */
import { getDb } from '../db';
import { toCsv, type CsvResult } from '../groups-export';

/** Tope de filas por archivo y de texto por mensaje: el CSV viaja adjunto en un mail. */
export const INBOX_EXPORT_MAX_CHATS = 5000;
export const INBOX_EXPORT_MAX_MESSAGES = 5000;
export const INBOX_EXPORT_BODY_CHARS = 2000;

interface ThreadRow {
  id: string;
  channel: string;
  kind: string;
  title: string;
  handle: string;
  unread: number;
  pinned_at: string | null;
  done_at: string | null;
  snoozed_until: string | null;
  archived_at: string | null;
  last_message_at: string | null;
  last_inbound_at: string | null;
  last_outbound_at: string | null;
  created_at: string;
}

/** En qué lista está el chat, como lo muestra Inbox. */
export function inboxThreadState(t: Pick<ThreadRow, 'done_at' | 'snoozed_until' | 'archived_at'>): 'snoozed' | 'done' | 'archived' | 'inbox' {
  if (t.snoozed_until) return 'snoozed';
  if (t.done_at) return 'done';
  if (t.archived_at) return 'archived';
  return 'inbox';
}

export async function inboxChatsCsv(owner: string): Promise<CsvResult> {
  const rows = (await getDb()
    .prepare(
      `SELECT id, channel, kind, title, handle, unread, pinned_at, done_at, snoozed_until, archived_at, last_message_at, last_inbound_at, last_outbound_at, created_at
       FROM inbox_threads WHERE owner_id = ? AND removed_at IS NULL ORDER BY COALESCE(last_message_at, created_at) DESC, id LIMIT ?`,
    )
    .all(owner, INBOX_EXPORT_MAX_CHATS)) as ThreadRow[];
  return {
    rows: rows.length,
    csv: toCsv([
      ['id', 'channel', 'kind', 'name', 'handle', 'state', 'unread', 'pinned', 'last_message_at', 'last_inbound_at', 'last_outbound_at', 'created_at'],
      ...rows.map((t) => [
        t.id,
        t.channel,
        t.kind,
        t.title,
        t.handle,
        inboxThreadState(t),
        t.unread ? 'yes' : 'no',
        t.pinned_at ? 'yes' : 'no',
        t.last_message_at,
        t.last_inbound_at,
        t.last_outbound_at,
        t.created_at,
      ]),
    ]),
  };
}

/** Los mensajes enviados o recibidos entre `since` (incluido) y `until` (excluido), del más viejo al más nuevo. */
export async function inboxMessagesCsv(owner: string, since: Date, until: Date): Promise<CsvResult> {
  const rows = (await getDb()
    .prepare(
      `SELECT m.sent_at, t.title, t.channel, m.from_me, m.sender_name, m.sender_handle, m.subject, m.body, m.media_type, m.media_name
       FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id
       WHERE m.owner_id = ? AND t.owner_id = ? AND t.removed_at IS NULL AND m.hidden_at IS NULL AND m.sent_at >= ? AND m.sent_at < ?
       ORDER BY m.sent_at, m.id LIMIT ?`,
    )
    .all(owner, owner, since.toISOString(), until.toISOString(), INBOX_EXPORT_MAX_MESSAGES)) as Array<{
    sent_at: string;
    title: string;
    channel: string;
    from_me: number;
    sender_name: string;
    sender_handle: string;
    subject: string;
    body: string;
    media_type: string;
    media_name: string;
  }>;
  return {
    rows: rows.length,
    csv: toCsv([
      ['sent_at', 'chat', 'channel', 'direction', 'sender_name', 'sender_handle', 'subject', 'body', 'media_type', 'media_name'],
      ...rows.map((m) => [
        m.sent_at,
        m.title,
        m.channel,
        m.from_me ? 'out' : 'in',
        m.sender_name,
        m.sender_handle,
        m.subject,
        (m.body ?? '').slice(0, INBOX_EXPORT_BODY_CHARS),
        m.media_type,
        m.media_name,
      ]),
    ]),
  };
}
