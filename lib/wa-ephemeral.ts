/**
 * Mensajes temporales de WhatsApp en Lines e Inbox (chats 1:1 y grupos). Server-only.
 *
 * - Cuándo desaparece un mensaje: lo que llega (o sale desde el teléfono) trae su duración en
 *   `contextInfo.expiration` (lib/groups-provider-bridge.ts → `expiresIn`); lo que sale desde zerosoft toma el
 *   temporizador del chat en ese momento. Como WhatsApp, cuenta desde que se mandó.
 * - Lo del historial (importado o pedido al teléfono) también trae su duración: si ya venció, se borra en la
 *   próxima pasada.
 * - El cron de cada minuto borra lo vencido (purgeExpiredMessages), como WhatsApp en el teléfono. Los destacados se
 *   quedan (lo que la persona guardó a propósito, como "Conservar" en WhatsApp), y también las notas del equipo, que
 *   no son de WhatsApp.
 */
import { getDb } from './db';
import { pokeLive } from './wa-live';

export { EPHEMERAL_CHOICES, cleanExpiration, expiryAt, inboxThreadEphemeral, isExpired, nearestEphemeral } from './wa-ephemeral-core';

const STARRED_LINES = "(meta LIKE '%\"starred\":true%' AND json_valid(meta) AND json_extract(meta, '$.starred') = 1)";

/**
 * Borra los mensajes vencidos de Lines e Inbox (de a `limit` por tabla) y lo que dependía de ellos
 * (transcripciones), y rehace la vista previa de los chats tocados. Avisa a las pantallas abiertas. Borrar dos veces
 * lo mismo no hace nada: dos pasadas del cron a la vez no se pisan.
 */
export async function purgeExpiredMessages(opts: { now?: Date; limit?: number } = {}): Promise<{ lines: number; inbox: number }> {
  const db = getDb();
  const now = (opts.now ?? new Date()).toISOString();
  const limit = Math.max(1, Math.min(opts.limit ?? 500, 2000));

  const lines = (await db
    .prepare(
      `SELECT id, chat_id, user_id FROM groups_messages
        WHERE expires_at IS NOT NULL AND expires_at <= ? AND direction IN ('in', 'out') AND NOT ${STARRED_LINES}
        LIMIT ?`,
    )
    .all(now, limit)) as Array<{ id: string; chat_id: string; user_id: string }>;
  if (lines.length) {
    const ids = lines.map((r) => r.id);
    const marks = ids.map(() => '?').join(', ');
    await db.prepare(`DELETE FROM wa_transcripts WHERE scope = 'lines' AND message_id IN (${marks})`).run(...ids).catch(() => null);
    await db.prepare(`DELETE FROM groups_messages WHERE id IN (${marks})`).run(...ids);
    const chats = [...new Set(lines.map((r) => r.chat_id))];
    const cm = chats.map(() => '?').join(', ');
    // La vista previa pasa a lo más nuevo que quedó (como "Vaciar chat", lib/groups-clear.ts); el lugar en la lista no cambia.
    await db
      .prepare(
        `UPDATE groups_chats SET
           last_message_preview = COALESCE((SELECT m.body FROM groups_messages m WHERE m.chat_id = groups_chats.id AND m.direction IN ('in', 'out', 'system') ORDER BY m.created_at DESC LIMIT 1), ''),
           updated_at = ?
         WHERE id IN (${cm})`,
      )
      .run(now, ...chats);
    for (const ws of new Set(lines.map((r) => r.user_id))) pokeLive('lines', ws);
  }

  const inbox = (await db
    .prepare('SELECT id, thread_id, owner_id FROM inbox_messages WHERE expires_at IS NOT NULL AND expires_at <= ? AND starred_at IS NULL LIMIT ?')
    .all(now, limit)) as Array<{ id: string; thread_id: string; owner_id: string }>;
  if (inbox.length) {
    const ids = inbox.map((r) => r.id);
    const marks = ids.map(() => '?').join(', ');
    await db.prepare(`DELETE FROM wa_transcripts WHERE scope = 'inbox' AND message_id IN (${marks})`).run(...ids).catch(() => null);
    await db.prepare(`DELETE FROM inbox_messages WHERE id IN (${marks})`).run(...ids);
    const threads = [...new Set(inbox.map((r) => r.thread_id))];
    const tm = threads.map(() => '?').join(', ');
    await db
      .prepare(
        `UPDATE inbox_threads SET
           preview = COALESCE((SELECT m.body FROM inbox_messages m WHERE m.thread_id = inbox_threads.id ORDER BY m.sent_at DESC LIMIT 1), ''),
           rev = rev + 1, updated_at = ?
         WHERE id IN (${tm})`,
      )
      .run(now, ...threads);
    for (const owner of new Set(inbox.map((r) => r.owner_id))) pokeLive('inbox', owner);
  }
  return { lines: lines.length, inbox: inbox.length };
}
