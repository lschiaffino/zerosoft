/**
 * "Vaciar chat" de Lines, como WhatsApp: borra los mensajes del chat y deja el chat en la lista, sin leídos y sin
 * esperar respuesta. Con `keepStarred`, los destacados se quedan (como "Conservar mensajes destacados"). Las notas
 * internas del equipo no son mensajes de WhatsApp y se quedan. Solo acá: el teléfono y la otra persona los siguen
 * teniendo (WhatsApp no deja vaciar un chat desde un dispositivo vinculado por el gateway), así que "Cargar mensajes
 * anteriores" a pedido los puede traer de nuevo. Server-only.
 */
import { getDb } from './db';
import { pokeLive } from './wa-live';

/** Lo que se borra al vaciar: lo de WhatsApp (recibido, mandado y avisos), no las notas del equipo. */
const CLEARED = "direction IN ('in', 'out', 'system')";
const STARRED = "(meta LIKE '%\"starred\":true%' AND json_valid(meta) AND json_extract(meta, '$.starred') = 1)";

export async function clearChat(ws: string, id: string, opts: { keepStarred?: boolean } = {}): Promise<{ removed: number } | null> {
  const db = getDb();
  const chat = (await db.prepare('SELECT id FROM groups_chats WHERE id = ? AND user_id = ?').get(id, ws)) as { id: string } | undefined;
  if (!chat) return null;
  const where = `chat_id = ? AND user_id = ? AND ${CLEARED}${opts.keepStarred ? ` AND NOT ${STARRED}` : ''}`;
  // Los archivos que llegaron y guardamos nosotros (como al sacar el chat, lib/groups.ts deleteChat).
  const files = (await db
    .prepare(
      `SELECT DISTINCT media_url FROM groups_messages WHERE ${where} AND direction = 'in'
         AND (media_url LIKE '/api/files/%' OR media_url LIKE '/uploads/chat/%' OR media_url LIKE 'https://%.public.blob.vercel-storage.com/chat/%')`,
    )
    .all(id, ws)) as Array<{ media_url: string }>;
  await db
    .prepare(`DELETE FROM wa_transcripts WHERE scope = 'lines' AND message_id IN (SELECT id FROM groups_messages WHERE ${where})`)
    .run(id, ws)
    .catch(() => null);
  const r = await db.prepare(`DELETE FROM groups_messages WHERE ${where}`).run(id, ws);
  // La fila del chat: sin vista previa de lo borrado (queda la del destacado más nuevo, si se conservó), sin leídos,
  // sin esperar respuesta ni fijados. Sigue en la lista en su lugar (last_message_at no cambia), como WhatsApp.
  await db
    .prepare(
      `UPDATE groups_chats SET
         last_message_preview = COALESCE((SELECT m.body FROM groups_messages m WHERE m.chat_id = groups_chats.id AND m.direction IN ('in', 'out') ORDER BY m.created_at DESC LIMIT 1), ''),
         unread_count = 0, marked_unread = 0, awaiting_since = NULL, flagged_at = NULL, updated_at = ?
       WHERE id = ? AND user_id = ?`,
    )
    .run(new Date().toISOString(), id, ws);
  if (files.length) {
    const { deleteUploads } = await import('./uploads');
    await deleteUploads(files.map((f) => f.media_url)).catch(() => null);
  }
  pokeLive('lines', ws);
  return { removed: Number(r.changes ?? 0) };
}
