/**
 * "Vaciar chat" de Inbox, como WhatsApp (lo mismo que lib/groups-clear.ts en Lines): borra los mensajes de un chat de
 * WhatsApp y lo deja en la bandeja, leído. Con `keepStarred`, los destacados se quedan. Solo acá: el teléfono y la otra
 * persona los siguen teniendo (WhatsApp no deja vaciar un chat desde un dispositivo vinculado por el gateway). Las
 * notas del chat se quedan. Solo chats de WhatsApp: un correo no se vacía. Server-only.
 */
import { getDb } from '../db';
import { pokeLive } from '../wa-live';
import { InboxError } from './types';

export async function clearThreads(owner: string, ids: string[], opts: { keepStarred?: boolean } = {}): Promise<{ removed: number }> {
  if (!ids.length) return { removed: 0 };
  const db = getDb();
  const m = ids.map(() => '?').join(', ');
  const own = (await db.prepare(`SELECT id FROM inbox_threads WHERE owner_id = ? AND channel = 'whatsapp' AND id IN (${m})`).all(owner, ...ids)) as Array<{ id: string }>;
  if (!own.length) throw new InboxError('not_found', 404);
  const list = own.map((r) => r.id);
  const mm = list.map(() => '?').join(', ');
  const where = `owner_id = ? AND thread_id IN (${mm})${opts.keepStarred ? ' AND starred_at IS NULL' : ''}`;
  await db
    .prepare(`DELETE FROM wa_transcripts WHERE scope = 'inbox' AND owner_id = ? AND message_id IN (SELECT id FROM inbox_messages WHERE ${where})`)
    .run(owner, owner, ...list)
    .catch(() => null);
  const r = await db.prepare(`DELETE FROM inbox_messages WHERE ${where}`).run(owner, ...list);
  // La fila: sin vista previa de lo borrado (la del destacado más nuevo, si se conservó) y leída. Sigue en su lugar.
  await db
    .prepare(
      `UPDATE inbox_threads SET
         preview = COALESCE((SELECT m.body FROM inbox_messages m WHERE m.thread_id = inbox_threads.id ORDER BY m.sent_at DESC LIMIT 1), ''),
         unread = 0, updated_at = ?
       WHERE owner_id = ? AND id IN (${mm})`,
    )
    .run(new Date().toISOString(), owner, ...list);
  pokeLive('inbox', owner);
  return { removed: Number(r.changes ?? 0) };
}
