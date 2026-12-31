import { getDb } from '../db';
import type { StarredItem } from '../wa-starred';

/** Cuántos destacados trae la lista de todos los chats (como en Lines). */
export const INBOX_STARRED_LIMIT = 200;

/**
 * Los mensajes destacados de todos los chats de la persona (Inbox; inbox_messages.starred_at), lo último destacado
 * primero: la lista "Mensajes destacados" de WhatsApp Web, con la misma forma que la de Lines (lib/groups-starred.ts).
 * Sin los chats sacados de Inbox ni los mensajes ocultos o borrados para todos. Usa idx_inbox_messages_starred.
 */
export async function inboxStarred(owner: string): Promise<StarredItem[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT m.id, m.thread_id, m.from_me, m.body, m.media_type, m.media_name, m.sender_name, m.sender_handle, m.sent_at,
              t.title AS thread_title, t.handle AS thread_handle, t.kind AS thread_kind
       FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id AND t.owner_id = m.owner_id
       WHERE m.owner_id = ? AND m.starred_at IS NOT NULL AND m.hidden_at IS NULL AND m.revoked_at IS NULL AND t.removed_at IS NULL
       ORDER BY m.starred_at DESC LIMIT ${INBOX_STARRED_LIMIT}`,
    )
    .all(owner)) as Array<{
    id: string;
    thread_id: string;
    from_me: number;
    body: string;
    media_type: string;
    media_name: string;
    sender_name: string;
    sender_handle: string;
    sent_at: string;
    thread_title: string;
    thread_handle: string;
    thread_kind: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    chatId: r.thread_id,
    chatName: r.thread_title || r.thread_handle,
    group: r.thread_kind === 'group',
    fromMe: r.from_me === 1,
    senderName: r.sender_name || r.sender_handle,
    body: (r.body ?? '').slice(0, 500),
    mediaType: r.media_type ?? '',
    mediaName: r.media_name ?? '',
    sentAt: r.sent_at,
  }));
}
