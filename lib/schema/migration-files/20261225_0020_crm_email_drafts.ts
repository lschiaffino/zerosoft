import type { Migration } from '../migrations';

/**
 * CRM: borradores de email guardados (lib/crm-email-drafts.ts). Un borrador por persona y por registro: lo que
 * estaba escribiendo en el composer de esa ficha (para, copias, asunto, cuerpo en markdown, hilo que respondía y
 * los ids de los archivos del registro adjuntos). Es de quien lo escribió: nadie más lo ve.
 *
 * Idempotente: IF NOT EXISTS.
 */
export default {
  id: '20261225_0020_crm_email_drafts',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_email_drafts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL,
      record_type TEXT NOT NULL,
      record_id TEXT NOT NULL,
      to_emails TEXT NOT NULL DEFAULT '',
      cc_emails TEXT NOT NULL DEFAULT '',
      bcc_emails TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      thread_id TEXT,
      attachments TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await c.execute(
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_email_drafts_owner ON crm_email_drafts(user_id, sender_id, record_type, record_id)',
    );
  },
} satisfies Migration;
