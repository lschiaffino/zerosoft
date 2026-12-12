import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

async function addColumn(client: Client, sql: string): Promise<void> {
  try {
    await client.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

/**
 * Respuestas de correo programadas en Inbox: a quién van. `reply_all` 1 (lo de siempre) responde a todos los del
 * último correo; 0, solo a quien escribió (lo que se eligió con el botón de responder a todos al programarla).
 * Idempotente: columna con addColumn, 1 por defecto (los programados de antes siguen yendo a todos).
 */
export default {
  id: '20261212_1905_scheduled_reply_all',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE inbox_scheduled ADD COLUMN reply_all INTEGER NOT NULL DEFAULT 1');
  },
} satisfies Migration;
