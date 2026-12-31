/**
 * Quién más tiene abierto un chat compartido y si está escribiendo una respuesta (detección de colisiones, como Front
 * o Missive), para Lines y para los hilos compartidos de Inbox.
 *
 * Cada pantalla con el chat abierto manda un latido cada pocos segundos ({ typing }); la marca vence sola a los
 * VIEWER_TTL_MS sin otro latido, así una pestaña que se cierra sin avisar desaparece igual. La tabla es
 * `chat_viewers` (migración 20261217_0311_chat_viewers): una fila por chat (`scope`) y persona. Solo ids y el
 * nombre de quien mira: nada del contenido del chat.
 */
import { getDb } from './db';
import { sortViewers, VIEWER_TTL_MS, type ChatViewer } from './chat-viewers-shared';

export { parseBeat, sortViewers, TYPING_FRESH_MS, VIEWER_BEAT_MS, VIEWER_TTL_MS, type ChatViewer } from './chat-viewers-shared';

/** El scope de un chat de Lines: por clave del mismo chat (el mismo grupo o contacto en otra línea cuenta igual). */
export function linesViewerScope(ws: string, key: string, chatId: string): string {
  return key ? `lines:${ws}:${key}` : `lines:${ws}:c|${chatId}`;
}

/** El scope de un hilo de Inbox: el id del hilo de la dueña (quien lo recibió compartido mira el mismo). */
export function inboxViewerScope(threadId: string): string {
  return `inbox:${threadId}`;
}

/** Marca a la persona en el chat hasta dentro de VIEWER_TTL_MS. A veces barre las marcas vencidas hace rato. */
export async function touchViewer(scope: string, userId: string, typing: boolean, now = Date.now()): Promise<void> {
  const db = getDb();
  await db
    .prepare(
      `INSERT INTO chat_viewers (scope, user_id, typing, expires_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (scope, user_id) DO UPDATE SET typing = excluded.typing, expires_at = excluded.expires_at`,
    )
    .run(scope, userId, typing ? 1 : 0, new Date(now + VIEWER_TTL_MS).toISOString());
  // Las filas de chats que nadie volvió a abrir: una de cada cincuenta veces, las vencidas hace más de una hora.
  if (Math.random() < 0.02) {
    await db
      .prepare('DELETE FROM chat_viewers WHERE expires_at < ?')
      .run(new Date(now - 3_600_000).toISOString())
      .catch(() => {});
  }
}

/** Al cerrar el chat (o pasar a otro): deja de figurar en el acto. */
export async function leaveViewer(scope: string, userId: string): Promise<void> {
  await getDb().prepare('DELETE FROM chat_viewers WHERE scope = ? AND user_id = ?').run(scope, userId);
}

/**
 * Los demás con el chat abierto ahora, primero los que escriben. `allowed` deja afuera a quien ya no puede verlo
 * (salió del workspace, le sacaron el acceso o el hilo dejó de estar compartido con esa persona).
 */
export async function listViewers(scope: string, exceptUserId: string, allowed?: (userId: string) => boolean, now = Date.now()): Promise<ChatViewer[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT v.user_id, v.typing, u.name, u.email FROM chat_viewers v JOIN users u ON u.id = v.user_id
       WHERE v.scope = ? AND v.user_id != ? AND v.expires_at > ?`,
    )
    .all(scope, exceptUserId, new Date(now).toISOString())) as Array<{ user_id: string; typing: number; name: string | null; email: string }>;
  return sortViewers(
    rows
      .filter((r) => !allowed || allowed(r.user_id))
      .map((r) => ({ id: r.user_id, name: (r.name || '').trim() || r.email, typing: Number(r.typing) === 1 })),
  );
}
