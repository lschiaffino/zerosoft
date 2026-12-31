import type { Migration } from '../migrations';

/**
 * CRM: SLAs de tickets (como los de HubSpot). Por workspace y prioridad, los
 * minutos hasta la primera respuesta y hasta el cierre (null = sin esa meta).
 * Idempotente.
 */
export default {
  id: '20261231_2310_crm_ticket_slas',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS crm_ticket_slas (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        priority TEXT NOT NULL,
        response_minutes INTEGER,
        close_minutes INTEGER,
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (user_id, priority)
      )
    `);
  },
} satisfies Migration;
