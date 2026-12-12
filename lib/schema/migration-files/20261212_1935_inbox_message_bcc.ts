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
 * Correos de Inbox: la copia oculta (Cco/Bcc) de un correo que mandé, para verla en mi propio hilo como en Gmail.
 * Solo en los míos (from_me = 1); nunca sale en lo que reciben los demás (Gmail saca el encabezado Bcc y Graph lo
 * manda aparte) ni en un hilo compartido con el equipo. Idempotente: columna con addColumn, vacía por defecto.
 */
export default {
  id: '20261212_1935_inbox_message_bcc',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE inbox_messages ADD COLUMN email_bcc TEXT NOT NULL DEFAULT ''");
  },
} satisfies Migration;
