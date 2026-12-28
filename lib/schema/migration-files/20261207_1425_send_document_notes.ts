import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Send: nota interna de un documento (send_documents.notes). La ve el equipo que
 * ve el documento; nunca llega al visor público. Vacía = sin nota.
 *
 * Idempotente y tolera correr en paralelo: columna con addColumn.
 */
async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

export default {
  id: '20261207_1425_send_document_notes',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE send_documents ADD COLUMN notes TEXT NOT NULL DEFAULT ''");
  },
} satisfies Migration;
