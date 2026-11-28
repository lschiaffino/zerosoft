import type { Migration } from '../migrations';

/**
 * CRM Dashboards: compartir con personas o equipos de ventas puntuales, como
 * el "Specific users and teams" de HubSpot.
 *
 * crm_dashboard_shares: con quién se comparte un dashboard de visibilidad
 * 'people' (una persona del workspace o un equipo de ventas) y qué puede
 * hacer (`access` 'view' o 'edit'). `user_id` es el workspace.
 *
 * Idempotente: IF NOT EXISTS en la tabla y el índice.
 */
export default {
  id: '20261128_2043_crm_dashboard_shares',
  up: async (c) => {
    await c.execute(
      `CREATE TABLE IF NOT EXISTS crm_dashboard_shares (
         dashboard_id TEXT NOT NULL,
         user_id TEXT NOT NULL,
         kind TEXT NOT NULL CHECK (kind IN ('person', 'team')),
         target_id TEXT NOT NULL,
         access TEXT NOT NULL DEFAULT 'view' CHECK (access IN ('view', 'edit')),
         created_at TEXT NOT NULL DEFAULT (datetime('now')),
         PRIMARY KEY (dashboard_id, kind, target_id)
       )`,
    );
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_dashboard_shares_ws ON crm_dashboard_shares(user_id, dashboard_id)');
  },
} satisfies Migration;
