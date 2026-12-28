import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * "Cancelar si responde" en los mensajes programados de Inbox y de Lines (como las secuencias de Front y
 * Missive, que se cortan cuando la otra persona contesta).
 *
 * - `inbox_scheduled.stop_on_reply_since`: desde cuándo cuenta una respuesta (ISO). NULL = sale igual.
 *   Si la otra persona escribe después de esa hora, lo que falta de la secuencia se cancela.
 * - `groups_broadcasts.stop_on_reply`: 1 = a cada chat que haya escrito desde que se programó
 *   (created_at) no le sale; a los demás, sí.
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
  id: '20261217_0900_stop_on_reply',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE inbox_scheduled ADD COLUMN stop_on_reply_since TEXT');
    await addColumn(c, 'ALTER TABLE groups_broadcasts ADD COLUMN stop_on_reply INTEGER NOT NULL DEFAULT 0');
  },
} satisfies Migration;
