import { getDb } from './db';
import { chatAccessSql, maskChatName, maskPhoneText, type GroupsViewer } from './groups-access';
import type { StarredItem } from './wa-starred';

/** Cuántos destacados trae la lista de todos los chats (como WhatsApp Web, lo más nuevo primero). */
export const STARRED_LIMIT = 200;

/**
 * Los mensajes destacados de todos los chats que quien mira ve (Lines; meta.starred, lib/groups-inbox.ts), lo más
 * nuevo primero: la lista "Mensajes destacados" de WhatsApp Web. Sin los borrados para todos. Con los teléfonos
 * ocultos, el nombre del chat, el de quien lo mandó y el texto salen enmascarados (como en la conversación).
 */
export async function starredMessages(viewer: GroupsViewer): Promise<StarredItem[]> {
  const access = chatAccessSql(viewer);
  const rows = (await getDb()
    .prepare(
      `SELECT m.id, m.chat_id, m.direction, m.body, m.media_type, m.media_name, m.sender_name, m.created_at, c.name AS chat_name, c.kind AS chat_kind
       FROM groups_messages m JOIN groups_chats c ON c.id = m.chat_id AND c.user_id = m.user_id
       WHERE m.user_id = ? AND m.direction IN ('in', 'out') AND m.deleted_at IS NULL
         AND m.meta LIKE '%"starred":true%' AND json_valid(m.meta) AND json_extract(m.meta, '$.starred') = 1
         ${access ? `AND ${access.sql}` : ''}
       ORDER BY m.created_at DESC LIMIT ${STARRED_LIMIT}`,
    )
    .all(viewer.ws, ...(access?.args ?? []))) as Array<{
    id: string;
    chat_id: string;
    direction: string;
    body: string;
    media_type: string;
    media_name: string;
    sender_name: string;
    created_at: string;
    chat_name: string;
    chat_kind: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    chatId: r.chat_id,
    chatName: maskChatName(viewer, r.chat_name),
    group: r.chat_kind === 'group',
    fromMe: r.direction === 'out',
    senderName: maskChatName(viewer, r.sender_name),
    body: (viewer.mask ? maskPhoneText(r.body) : r.body).slice(0, 500),
    mediaType: r.media_type,
    mediaName: r.media_name,
    sentAt: r.created_at,
  }));
}
