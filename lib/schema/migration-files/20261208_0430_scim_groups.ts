import type { Migration } from '../migrations';

/**
 * SCIM 2.0 Groups (ee/scim/groups): cada grupo que manda el IdP es un team de
 * Track del workspace. La fila solo vincula el team (su id es el id SCIM del
 * grupo) y guarda el externalId del IdP; el nombre vive en track_projects y la
 * pertenencia en track_project_access. Borrar el grupo borra solo esta fila.
 * Idempotente.
 */
export default {
  id: '20261208_0430_scim_groups',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS scim_groups (
      project_id TEXT PRIMARY KEY,
      team_id TEXT NOT NULL,
      external_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_scim_groups_team ON scim_groups(team_id)');
  },
} satisfies Migration;
