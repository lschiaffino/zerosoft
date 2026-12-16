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
 * Crew: entornos por repo. Cada workspace guarda para un repo el comando que prepara la VM antes de que corra el
 * agente (instalar dependencias, generar archivos). La tarea guarda el comando con el que arrancó su ronda.
 */
export default {
  id: '20261216_0526_crew_repo_envs',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS crew_repo_envs (
        workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        repo_key TEXT NOT NULL,
        repo TEXT NOT NULL,
        setup TEXT NOT NULL DEFAULT '',
        updated_by TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL,
        PRIMARY KEY (workspace_id, repo_key)
      )
    `);
    await addColumn(c, "ALTER TABLE crew_tasks ADD COLUMN setup TEXT NOT NULL DEFAULT ''");
  },
} satisfies Migration;
