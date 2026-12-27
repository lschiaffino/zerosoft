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
 * CRM: formato en las plantillas y los snippets de email. `body_format` dice cómo se lee el cuerpo: 'text' (los que
 * ya existían, texto plano) o 'md' (markdown del editor con formato: negrita, cursiva, listas, links).
 *
 * Aditiva e idempotente (addColumn tolera correr dos veces y en paralelo).
 */
export default {
  id: '20261225_0115_crm_email_template_format',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE crm_email_templates ADD COLUMN body_format TEXT NOT NULL DEFAULT 'text'");
  },
} satisfies Migration;
