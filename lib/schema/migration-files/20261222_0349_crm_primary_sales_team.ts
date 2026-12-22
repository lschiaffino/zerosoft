import type { Migration } from '../migrations';

/**
 * CRM: equipo principal de cada persona (como "Main team" de HubSpot). Quien
 * está en varios equipos de venta tiene uno principal; los demás son equipos
 * extra: le dan acceso a los registros de ese equipo, pero en los reportes
 * por equipo (dashboards y forecast) cuenta solo en el principal. Una fila por
 * persona; sin fila, o si ya no está en ese equipo, el principal es el primero
 * que se creó de los suyos (lib/crm-visibility.ts, primaryTeamMap).
 *
 * Idempotente: IF NOT EXISTS.
 */
export default {
  id: '20261222_0349_crm_primary_sales_team',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_sales_team_primary (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      person_id TEXT NOT NULL,
      team_id TEXT NOT NULL REFERENCES crm_sales_teams(id) ON DELETE CASCADE,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, person_id)
    )`);
  },
} satisfies Migration;
