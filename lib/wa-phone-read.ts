/**
 * Lines e Inbox: lo que se lee en el teléfono queda leído acá, como entre el teléfono y WhatsApp Web.
 *
 * WhatsApp avisa a los otros dispositivos de la cuenta de dos maneras, y las dos llegan por el webhook:
 *
 * - Abrir un chat 1:1 en el teléfono manda el recibo "leído" de cada mensaje recibido (el mismo aviso de estado que
 *   usan las tildes, pero sobre un mensaje que no es propio). Con eso el chat queda con los no leídos que llegaron
 *   después de ese mensaje: casi siempre cero.
 * - "Marcar como leído" o "Marcar como no leído" en el teléfono (1:1 o grupo) llega como el estado del chat
 *   (Evolution: CHATS_UPDATE con `unreadCount` 0 o -1; el evento `read` de lib/groups-provider.ts).
 *
 * Leer un grupo en el teléfono sin marcarlo no avisa por ninguna de las dos vías: ese chat sigue sin leer acá
 * hasta abrirlo o responderlo.
 *
 * Nada de esto manda recibos a WhatsApp (el teléfono ya lo hizo). Cada función escribe solo si cambia algo: el
 * mismo aviso repetido no toca la base. Server-only.
 */
import { getDb } from './db';

/** No leídos que quedan en un chat de Lines después del mensaje recibido de la fecha `?`. */
const LINES_LEFT = "(SELECT COUNT(*) FROM groups_messages m WHERE m.chat_id = groups_chats.id AND m.direction = 'in' AND m.created_at > ?)";

/** Lines: "marcar como leído / no leído" hecho en el teléfono. Devuelve si cambió algo. */
export async function linesPhoneRead(chatId: string, read: boolean, now = new Date().toISOString()): Promise<boolean> {
  const db = getDb();
  const res = read
    ? await db.prepare('UPDATE groups_chats SET unread_count = 0, marked_unread = 0, updated_at = ? WHERE id = ? AND (unread_count > 0 OR marked_unread = 1)').run(now, chatId)
    : await db.prepare('UPDATE groups_chats SET unread_count = 1, marked_unread = 1, updated_at = ? WHERE id = ? AND unread_count = 0').run(now, chatId);
  return res.changes > 0;
}

/**
 * Lines: el teléfono leyó el mensaje recibido de la fecha `at`. Quedan sin leer los que llegaron después.
 * Nunca sube la cuenta (un recibo viejo o repetido no cambia nada).
 */
export async function linesPhoneReadUpTo(chatId: string, at: string, now = new Date().toISOString()): Promise<boolean> {
  const res = await getDb()
    .prepare(`UPDATE groups_chats SET unread_count = ${LINES_LEFT}, marked_unread = 0, updated_at = ? WHERE id = ? AND unread_count > ${LINES_LEFT}`)
    .run(at, now, chatId, at);
  return res.changes > 0;
}

/** Inbox: "marcar como leído / no leído" hecho en el teléfono. Devuelve si cambió algo. */
export async function inboxPhoneRead(threadId: string, read: boolean): Promise<boolean> {
  const db = getDb();
  const res = read
    ? await db.prepare('UPDATE inbox_threads SET unread = 0 WHERE id = ? AND unread > 0').run(threadId)
    : await db.prepare('UPDATE inbox_threads SET unread = 1 WHERE id = ? AND unread = 0').run(threadId);
  return res.changes > 0;
}

/** El mensaje recibido con ese id de WhatsApp, en una conversación de Inbox. */
const INBOX_READ_MSG = '(SELECT r.sent_at FROM inbox_messages r WHERE r.owner_id = inbox_threads.owner_id AND r.external_id = ? AND r.from_me = 0 AND r.thread_id = inbox_threads.id)';
const INBOX_LEFT = `(SELECT COUNT(*) FROM inbox_messages n WHERE n.thread_id = inbox_threads.id AND n.from_me = 0 AND (n.media_type IS NULL OR n.media_type <> 'system') AND n.sent_at > ${INBOX_READ_MSG})`;

/**
 * Inbox: el teléfono leyó el mensaje recibido `externalId` (el id de WhatsApp). Quedan sin leer los que llegaron
 * después. Una sola sentencia, que no toca nada si el id es de un mensaje propio, de otra cuenta o ya estaba leído.
 * Busca el mensaje por dueño e id (idx_inbox_messages_owner_ext): no recorre la conversación.
 */
export async function inboxPhoneReadUpTo(account: { id: string; owner_id: string }, externalId: string): Promise<boolean> {
  const res = await getDb()
    .prepare(
      `UPDATE inbox_threads SET unread = ${INBOX_LEFT}
       WHERE account_id = ? AND unread > 0
         AND id IN (SELECT m.thread_id FROM inbox_messages m WHERE m.owner_id = ? AND m.external_id = ? AND m.from_me = 0)
         AND unread > ${INBOX_LEFT}`,
    )
    .run(externalId, account.id, account.owner_id, externalId, externalId);
  return res.changes > 0;
}
