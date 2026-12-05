import type { Migration } from '../migrations';

/**
 * CRM: seguir un registro (contacto, empresa, deal o lead) para recibir sus
 * avisos, como en HubSpot. Una fila por persona y registro con lo que eligió:
 * 'follow' (lo sigue) o 'unfollow' (el owner dejó de seguir el suyo). Sin
 * fila, lo sigue solo el owner del registro (lib/crm-follows.ts). Idempotente.
 */
export default {
  id: '20261205_1832_crm_record_follows',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_record_follows (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      person_id TEXT NOT NULL,
      entity TEXT NOT NULL CHECK (entity IN ('contact', 'company', 'deal', 'lead')),
      record_id TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'follow' CHECK (state IN ('follow', 'unfollow')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, entity, record_id, person_id)
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_record_follows_person ON crm_record_follows(user_id, person_id, entity, state)');
  },
} satisfies Migration;
