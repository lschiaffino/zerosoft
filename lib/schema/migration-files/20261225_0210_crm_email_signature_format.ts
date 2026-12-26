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
 * CRM: firma de email con formato. `body_format` dice cómo se lee la firma: 'text' (las que ya existían, texto
 * plano) o 'md' (markdown del editor con formato: negrita, cursiva, links con texto).
 *
 * Aditiva e idempotente (addColumn tolera correr dos veces y en paralelo).
 */
export default {
  id: '20261225_0210_crm_email_signature_format',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE crm_email_signatures ADD COLUMN body_format TEXT NOT NULL DEFAULT 'text'");
  },
} satisfies Migration;
