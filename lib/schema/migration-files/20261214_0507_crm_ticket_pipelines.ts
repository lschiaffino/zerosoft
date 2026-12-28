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
 * CRM: más de un pipeline de tickets (como HubSpot). crm_ticket_pipelines son
 * los pipelines del workspace y crm_ticket_stages.pipeline_id cuelga cada
 * etapa de uno. El pipeline de un ticket es el de su etapa. Los workspaces que
 * ya tenían etapas quedan con un pipeline "Support" (id determinístico, el
 * mismo que siembra lib/crm-tickets.ts) que las agrupa. Idempotente.
 */
export default {
  id: '20261214_0507_crm_ticket_pipelines',
  up: async (c) => {
    await c.executeMultiple(`
      CREATE TABLE IF NOT EXISTS crm_ticket_pipelines (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        position INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_crm_ticket_pipelines_user ON crm_ticket_pipelines(user_id, position);
    `);
    await addColumn(c, 'ALTER TABLE crm_ticket_stages ADD COLUMN pipeline_id TEXT');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_ticket_stages_pipeline ON crm_ticket_stages(pipeline_id, position)');
    await c.execute(`
      INSERT OR IGNORE INTO crm_ticket_pipelines (id, user_id, name, position)
      SELECT DISTINCT user_id || ':ticket-pipeline:default', user_id, 'Support', 0
      FROM crm_ticket_stages WHERE pipeline_id IS NULL
    `);
    await c.execute(`UPDATE crm_ticket_stages SET pipeline_id = user_id || ':ticket-pipeline:default' WHERE pipeline_id IS NULL`);
  },
} satisfies Migration;
