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
 * CRM: direcciones BCC y de reenvío (lib/crm-bcc.ts), como las de HubSpot.
 *
 * - crm_bcc_addresses: una dirección crm+<token>@<dominio de entrada> por
 *   persona y workspace. El token es la credencial (se rota).
 * - crm_bcc_received: cada email del webhook se reclama por su id de Resend,
 *   así un reintento no lo registra dos veces.
 * - crm_email_settings.bcc_unknown: qué hacer con destinatarios que no son
 *   contactos ('create' o 'ignore').
 * - idx_crm_emails_message: buscar por Message-ID (dedupe con el sync de
 *   Gmail y Outlook).
 *
 * Idempotente: IF NOT EXISTS y addColumn.
 */
export default {
  id: '20261211_2025_crm_bcc_logging',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_bcc_addresses (
      workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      person_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (workspace_id, person_id)
    )`);
    await c.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_bcc_addresses_token ON crm_bcc_addresses(token)');
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_bcc_received (
      email_id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await addColumn(c, "ALTER TABLE crm_email_settings ADD COLUMN bcc_unknown TEXT NOT NULL DEFAULT 'create'");
    await c.execute("CREATE INDEX IF NOT EXISTS idx_crm_emails_message ON crm_emails(user_id, message_id) WHERE message_id != ''");
  },
} satisfies Migration;
