import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

/**
 * CRM: adjuntos en los emails 1:1 mandados desde una ficha (lib/crm-email-attachments.ts).
 * crm_emails.attachments: JSON con los archivos del registro que se adjuntaron (nombre, tipo, tamaño y URL
 * de /api/files), para mostrarlos en el hilo. Vacío en los emails sin adjuntos y en los sincronizados.
 *
 * crm_scheduled_emails.attachments: JSON con los ids de esos archivos en un email programado; se resuelven a la
 * hora de mandarlo.
 *
 * Aditiva e idempotente (addColumn tolera correr dos veces y en paralelo).
 */
export default {
  id: '20261224_1700_crm_email_attachments',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE crm_emails ADD COLUMN attachments TEXT NOT NULL DEFAULT ''");
    await addColumn(c, "ALTER TABLE crm_scheduled_emails ADD COLUMN attachments TEXT NOT NULL DEFAULT ''");
  },
} satisfies Migration;
