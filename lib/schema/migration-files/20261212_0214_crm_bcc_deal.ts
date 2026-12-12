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
 * CRM, dirección BCC (lib/crm-bcc.ts): crm_email_settings.bcc_deal elige a qué
 * negocio se asocia el email registrado ('recent_open': el abierto más
 * reciente del contacto, como HubSpot; 'none': a ninguno). Idempotente.
 */
export default {
  id: '20261212_0214_crm_bcc_deal',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE crm_email_settings ADD COLUMN bcc_deal TEXT NOT NULL DEFAULT 'recent_open'");
  },
} satisfies Migration;
