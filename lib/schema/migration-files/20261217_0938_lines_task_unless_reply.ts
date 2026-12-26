import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Lines: "Recordame si no responde" en las tareas de un chat (como "Remind me if no reply" de Front y el
 * recordatorio de Inbox). Si el chat escribe después de crear la tarea, la tarea se completa sola y no avisa.
 *
 * - `groups_tasks.unless_reply`: 1 = la tarea se cierra sola si el chat responde.
 * - `groups_tasks.replied_at`: cuándo se cerró por la respuesta (NULL = no se cerró así). También es el claim:
 *   el UPDATE compara contra NULL, así dos corridas no la cierran dos veces.
 * - `idx_groups_tasks_unless_reply`: el cron de cada minuto busca solo las abiertas que esperan respuesta, sin
 *   recorrer la tabla (tests/unit/fewer-reads.test.ts).
 *
 * Idempotente y tolera correr en paralelo: columnas con addColumn.
 */
async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

export default {
  id: '20261217_0938_lines_task_unless_reply',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE groups_tasks ADD COLUMN unless_reply INTEGER NOT NULL DEFAULT 0');
    await addColumn(c, 'ALTER TABLE groups_tasks ADD COLUMN replied_at TEXT');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_groups_tasks_unless_reply ON groups_tasks(chat_id) WHERE unless_reply = 1 AND replied_at IS NULL');
  },
} satisfies Migration;
