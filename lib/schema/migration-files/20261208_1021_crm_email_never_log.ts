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
 * CRM: lista "Nunca registrar" del workspace (lib/crm-email-never-log.ts),
 * como la de HubSpot. JSON con direcciones y dominios; '[]' es la lista
 * vacía. Idempotente (addColumn).
 */
export default {
  id: '20261208_1021_crm_email_never_log',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE crm_email_settings ADD COLUMN never_log TEXT NOT NULL DEFAULT '[]'");
  },
} satisfies Migration;
