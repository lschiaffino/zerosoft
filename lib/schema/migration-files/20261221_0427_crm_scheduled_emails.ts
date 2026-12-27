import type { Migration } from '../migrations';

/**
 * CRM: emails 1:1 programados ("Send later" de HubSpot, lib/crm-email-scheduled.ts).
 *
 * Una fila por email que alguien programó desde la ficha de un contacto, una empresa o un deal. El cron de cada
 * minuto toma las vencidas (compare-and-set de status 'scheduled' → 'sending') y las manda como si se hubieran
 * mandado en ese momento. status: scheduled | sending | sent | failed. email_id: el email que salió.
 *
 * Idempotente: IF NOT EXISTS.
 */
export default {
  id: '20261221_0427_crm_scheduled_emails',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_scheduled_emails (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL,
      from_email TEXT NOT NULL DEFAULT '',
      record_type TEXT NOT NULL,
      record_id TEXT NOT NULL,
      to_emails TEXT NOT NULL DEFAULT '',
      cc_emails TEXT NOT NULL DEFAULT '',
      bcc_emails TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      signature INTEGER NOT NULL DEFAULT 0,
      tracking INTEGER,
      thread_id TEXT,
      send_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'scheduled',
      error TEXT,
      email_id TEXT,
      claimed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_scheduled_emails_due ON crm_scheduled_emails(status, send_at)');
    await c.execute(
      'CREATE INDEX IF NOT EXISTS idx_crm_scheduled_emails_record ON crm_scheduled_emails(user_id, record_type, record_id, sender_id)',
    );
  },
} satisfies Migration;
