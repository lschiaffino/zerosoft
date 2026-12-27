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
 * CRM: formato en el cuerpo de los emails 1:1 (negrita, cursiva, listas, links con texto).
 * crm_emails.body_md: el markdown del composer con formato, para mostrar el email con ese formato en el hilo.
 * Vacío en los emails en texto plano y en los sincronizados.
 * crm_scheduled_emails.body_format: 'md' cuando el cuerpo de un email programado es ese markdown.
 *
 * Aditiva e idempotente (addColumn tolera correr dos veces y en paralelo).
 */
export default {
  id: '20261224_1830_crm_email_body_format',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE crm_emails ADD COLUMN body_md TEXT NOT NULL DEFAULT ''");
    await addColumn(c, "ALTER TABLE crm_scheduled_emails ADD COLUMN body_format TEXT NOT NULL DEFAULT 'text'");
  },
} satisfies Migration;
