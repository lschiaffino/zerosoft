import type { Migration } from '../migrations';

/**
 * CRM: horario laboral de los SLAs de tickets (como "Use business hours" en
 * HubSpot). Una fila por workspace: si está, el tiempo de los SLAs corre solo
 * dentro de ese horario. `days` es JSON con siete días (null = cerrado) y
 * `holidays` una lista de fechas. Idempotente.
 */
export default {
  id: '20270101_1030_crm_ticket_sla_hours',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS crm_ticket_sla_hours (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        timezone TEXT NOT NULL,
        days TEXT NOT NULL,
        holidays TEXT NOT NULL DEFAULT '[]',
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
  },
} satisfies Migration;
