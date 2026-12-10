import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

const CATEGORIES = ['backlog', 'planned', 'in_progress', 'paused', 'completed', 'canceled'];

/**
 * Track: estados de project propios y team líder (como Linear).
 *
 * - track_plan_statuses: estados de project de un workspace (workspace_id =
 *   team_id ?? owner_id, como trackWorkspaceId). project_id null = del
 *   workspace; con project_id, de ese team (proyecto de Track), que entonces
 *   los usa en vez de los del workspace. category es una de las seis fijas;
 *   name '' y color null = los de fábrica de la categoría (traducidos y del
 *   tema). Archivar deja el estado fuera de los selectores.
 * - track_plans.status_id: el estado propio del project. track_plans.status
 *   sigue siendo la categoría, que es lo que usan progreso, salud, roadmap,
 *   insights y el sync con Linear.
 * - track_plans.lead_team_id: el team líder del project (uno de sus teams).
 *
 * Siembra los seis estados de fábrica (ids fijos: ps_<categoría>_<workspace>)
 * de cada workspace con projects o teams de Track y apunta cada project al de
 * su categoría, así nada cambia para quien no los toque. Los workspaces nuevos
 * se siembran solos al usarlos (lib/track-plan-statuses.ts).
 *
 * Idempotente: IF NOT EXISTS, addColumn, INSERT OR IGNORE y UPDATE solo de lo
 * que sigue sin estado.
 */
export default {
  id: '20261210_0339_track_plan_statuses',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS track_plan_statuses (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      project_id TEXT REFERENCES track_projects(id) ON DELETE CASCADE,
      category TEXT NOT NULL CHECK (category IN ('backlog', 'planned', 'in_progress', 'paused', 'completed', 'canceled')),
      name TEXT NOT NULL DEFAULT '',
      color TEXT,
      position INTEGER NOT NULL DEFAULT 0,
      archived_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_track_plan_statuses_ws ON track_plan_statuses(workspace_id, project_id)');
    await addColumn(c, 'ALTER TABLE track_plans ADD COLUMN status_id TEXT');
    await addColumn(c, 'ALTER TABLE track_plans ADD COLUMN lead_team_id TEXT REFERENCES track_projects(id) ON DELETE SET NULL');
    const cats = CATEGORIES.map((cat) => `SELECT '${cat}' AS cat`).join(' UNION ALL ');
    await c.execute(`INSERT OR IGNORE INTO track_plan_statuses (id, workspace_id, project_id, category, name, color, position, created_at)
      SELECT 'ps_' || k.cat || '_' || w.ws, w.ws, NULL, k.cat, '', NULL, 0, datetime('now')
      FROM (
        SELECT DISTINCT COALESCE(team_id, owner_id) AS ws FROM track_plans WHERE COALESCE(team_id, owner_id) IS NOT NULL
        UNION SELECT DISTINCT COALESCE(team_id, owner_id) AS ws FROM track_projects WHERE COALESCE(team_id, owner_id) IS NOT NULL
      ) w, (${cats}) k`);
    await c.execute(`UPDATE track_plans SET status_id = 'ps_' || status || '_' || COALESCE(team_id, owner_id)
      WHERE status_id IS NULL AND COALESCE(team_id, owner_id) IS NOT NULL`);
  },
} satisfies Migration;
