import type { Migration } from '../migrations';

/**
 * CRM Dashboards: mandar un dashboard por email cada día, semana o mes, como
 * el "Email this dashboard" recurrente de HubSpot.
 *
 * crm_dashboard_schedules: `user_id` es el workspace; `recipients` es un JSON
 * con ids de personas del workspace; cada una recibe los números con su
 * propia visibilidad al momento del envío. `next_run_at` en UTC;
 * `claimed_until` reclama la fila (compare-and-set) para que dos corridas del
 * cron no manden dos veces.
 *
 * Idempotente: IF NOT EXISTS en la tabla y los índices.
 */
export default {
  id: '20261128_2058_crm_dashboard_schedules',
  up: async (c) => {
    await c.execute(
      `CREATE TABLE IF NOT EXISTS crm_dashboard_schedules (
         id TEXT PRIMARY KEY,
         user_id TEXT NOT NULL,
         dashboard_id TEXT NOT NULL,
         created_by TEXT NOT NULL,
         frequency TEXT NOT NULL CHECK (frequency IN ('daily', 'weekly', 'monthly')),
         hour INTEGER NOT NULL DEFAULT 8,
         weekday INTEGER NOT NULL DEFAULT 1,
         monthday INTEGER NOT NULL DEFAULT 1,
         timezone TEXT NOT NULL DEFAULT 'UTC',
         recipients TEXT NOT NULL DEFAULT '[]',
         note TEXT NOT NULL DEFAULT '',
         next_run_at TEXT NOT NULL,
         claimed_until TEXT,
         last_sent_at TEXT,
         last_error TEXT,
         created_at TEXT NOT NULL DEFAULT (datetime('now'))
       )`,
    );
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_dashboard_schedules_due ON crm_dashboard_schedules(next_run_at)');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_dashboard_schedules_dash ON crm_dashboard_schedules(user_id, dashboard_id)');
  },
} satisfies Migration;
