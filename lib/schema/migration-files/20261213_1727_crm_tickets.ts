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
 * CRM: objeto Tickets con su propio pipeline (como los tickets de HubSpot
 * Service Hub). crm_ticket_stages es el pipeline de tickets del workspace
 * (etapas abiertas o cerradas, editables); crm_tickets los tickets con
 * owner, prioridad, fuente, contacto, empresa y negocio asociados;
 * crm_activities.ticket_id cuelga notas, tareas y llamadas de un ticket.
 * Idempotente.
 */
export default {
  id: '20261213_1727_crm_tickets',
  up: async (c) => {
    await c.executeMultiple(`
      CREATE TABLE IF NOT EXISTS crm_ticket_stages (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        position INTEGER NOT NULL DEFAULT 0,
        kind TEXT NOT NULL DEFAULT 'open' CHECK (kind IN ('open', 'closed'))
      );
      CREATE INDEX IF NOT EXISTS idx_crm_ticket_stages_user ON crm_ticket_stages(user_id, position);

      CREATE TABLE IF NOT EXISTS crm_tickets (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        owner_id TEXT,
        name TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        stage_id TEXT NOT NULL,
        position REAL NOT NULL DEFAULT 0,
        priority TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL DEFAULT '',
        contact_id TEXT,
        company_id TEXT,
        deal_id TEXT,
        custom TEXT NOT NULL DEFAULT '{}',
        closed_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_crm_tickets_user ON crm_tickets(user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_crm_tickets_stage ON crm_tickets(stage_id, position);
      CREATE INDEX IF NOT EXISTS idx_crm_tickets_contact ON crm_tickets(contact_id) WHERE contact_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_crm_tickets_company ON crm_tickets(company_id) WHERE company_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_crm_tickets_deal ON crm_tickets(deal_id) WHERE deal_id IS NOT NULL;
    `);
    await addColumn(c, 'ALTER TABLE crm_activities ADD COLUMN ticket_id TEXT');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_activities_ticket ON crm_activities(ticket_id) WHERE ticket_id IS NOT NULL');
  },
} satisfies Migration;
