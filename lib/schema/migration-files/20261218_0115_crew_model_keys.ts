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
 * Crew: la clave propia del modelo de cada workspace (Anthropic para Claude Code, OpenAI para Codex), cifrada con
 * secret-box. Con una guardada, las tareas del workspace corren con ella en lugar de la del servidor. La tarea guarda
 * con qué clave arrancó su última ronda (key_source: 'workspace' o 'server').
 */
export default {
  id: '20261218_0115_crew_model_keys',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS crew_model_keys (
        workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        provider TEXT NOT NULL,
        secret TEXT NOT NULL,
        hint TEXT NOT NULL DEFAULT '',
        updated_by TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL,
        PRIMARY KEY (workspace_id, provider)
      )
    `);
    await addColumn(c, "ALTER TABLE crew_tasks ADD COLUMN key_source TEXT NOT NULL DEFAULT ''");
  },
} satisfies Migration;
