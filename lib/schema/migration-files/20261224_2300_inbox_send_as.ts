import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Inbox: elegir desde qué dirección sale una respuesta de correo (los alias "Enviar como" de Gmail; lib/inbox/send-as.ts).
 *
 * - `inbox_accounts.send_as`: JSON con las direcciones de la cuenta y cuándo se leyeron ('' = sin leer todavía).
 * - `inbox_scheduled.reply_from`: la dirección elegida para una respuesta programada ('' = la de la cuenta).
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
  id: '20261224_2300_inbox_send_as',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE inbox_accounts ADD COLUMN send_as TEXT NOT NULL DEFAULT ''");
    await addColumn(c, "ALTER TABLE inbox_scheduled ADD COLUMN reply_from TEXT NOT NULL DEFAULT ''");
  },
} satisfies Migration;
