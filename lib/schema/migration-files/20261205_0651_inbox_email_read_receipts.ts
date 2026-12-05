import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Inbox: confirmación de lectura en los correos que se mandan (lib/inbox/read-receipts.ts).
 *
 * - `inbox_accounts.email_receipts`: 1 si la cuenta de Gmail manda los correos con el pixel. Apagado por defecto.
 * - inbox_email_opens: una fila por correo mandado con pixel. `token` es lo único que viaja en la URL del pixel (al
 *   azar, sin nada de la persona ni del workspace). Guarda cuándo se abrió por primera vez, la última y cuántas veces.
 *   `sender_ip` es el hash de la IP desde la que se mandó (para no contar a quien lo mandó si lo abre desde ahí).
 *   Cae con el mensaje.
 *
 * Idempotente y tolera correr en paralelo: columna con addColumn, tabla e índice IF NOT EXISTS.
 */
async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

export default {
  id: '20261205_0651_inbox_email_read_receipts',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE inbox_accounts ADD COLUMN email_receipts INTEGER NOT NULL DEFAULT 0');
    await c.execute(`
      CREATE TABLE IF NOT EXISTS inbox_email_opens (
        token TEXT PRIMARY KEY,
        message_id TEXT NOT NULL UNIQUE REFERENCES inbox_messages(id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        sent_at TEXT NOT NULL,
        sender_ip TEXT NOT NULL DEFAULT '',
        open_count INTEGER NOT NULL DEFAULT 0,
        first_open_at TEXT,
        last_open_at TEXT
      )
    `);
    await c.execute('CREATE INDEX IF NOT EXISTS inbox_email_opens_owner ON inbox_email_opens (owner_id)');
  },
} satisfies Migration;
