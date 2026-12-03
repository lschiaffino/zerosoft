import type { Migration } from '../migrations';

/**
 * Conjuntos de permisos (docs/permissions-model.md): un nombre y una lista de capacidades
 * (lib/capabilities.ts) que un admin asigna a personas y a equipos del workspace. Las capacidades
 * de un member son las suyas más las de sus conjuntos (lib/workspace.ts getMembership).
 *
 * Idempotente y tolera correr en paralelo: IF NOT EXISTS.
 */
export default {
  id: '20261130_0045_permission_sets',
  up: async (c) => {
    await c.executeMultiple(`
      CREATE TABLE IF NOT EXISTS workspace_permission_sets (
        id TEXT PRIMARY KEY,
        team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        caps TEXT NOT NULL DEFAULT '[]',
        created_by TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_permission_sets_team ON workspace_permission_sets(team_id, name);
      CREATE TABLE IF NOT EXISTS workspace_permission_set_members (
        set_id TEXT NOT NULL REFERENCES workspace_permission_sets(id) ON DELETE CASCADE,
        team_id TEXT NOT NULL,
        subject_type TEXT NOT NULL,
        subject_id TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (set_id, subject_type, subject_id)
      );
      CREATE INDEX IF NOT EXISTS idx_permission_set_members_subject ON workspace_permission_set_members(team_id, subject_type, subject_id);
    `);
  },
} satisfies Migration;
