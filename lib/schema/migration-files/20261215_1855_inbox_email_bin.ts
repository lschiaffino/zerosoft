import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Inbox: papelera y spam de correo (lib/inbox/email-bin.ts). `inbox_threads.email_bin`: 'trash' o 'spam' cuando el
 * hilo salió de Inbox porque se mandó a la papelera o se reportó como spam en Gmail u Outlook; NULL en el resto.
 * Recuperarlo (Deshacer o Sacados de Inbox) lo saca de la papelera o del spam en el proveedor.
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
  id: '20261215_1855_inbox_email_bin',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE inbox_threads ADD COLUMN email_bin TEXT');
  },
} satisfies Migration;
