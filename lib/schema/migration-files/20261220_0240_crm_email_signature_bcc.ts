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
 * CRM: emails 1:1 con CC, CCO y firma.
 *
 * - crm_email_signatures: la firma de cada persona en un workspace
 *   (lib/crm-email-signature.ts). Una fila por persona y workspace.
 * - crm_emails.bcc_emails: a quién fue con copia oculta un email mandado desde
 *   el CRM (cc_emails ya existía). Solo se muestra en los emails salientes.
 *
 * Idempotente: IF NOT EXISTS y addColumn.
 */
export default {
  id: '20261220_0240_crm_email_signature_bcc',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_email_signatures (
      workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      person_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (workspace_id, person_id)
    )`);
    await addColumn(c, "ALTER TABLE crm_emails ADD COLUMN bcc_emails TEXT NOT NULL DEFAULT ''");
  },
} satisfies Migration;
