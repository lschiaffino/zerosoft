import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Inbox: la firma de cada cuenta de Gmail (texto, con el mismo formato liviano que el correo: negrita, cursiva,
 * links). Se agrega al final de las respuestas y los correos nuevos de esa cuenta (lib/inbox/email-format.ts).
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
  id: '20261129_1545_inbox_email_signature',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE inbox_accounts ADD COLUMN signature TEXT NOT NULL DEFAULT ''");
  },
} satisfies Migration;
