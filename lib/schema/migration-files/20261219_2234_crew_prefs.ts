import type { Migration } from '../migrations';

/**
 * Crew: preferencias de cada persona en un workspace. Por ahora, cuándo avisar que una tarea suya terminó:
 * 'all' (lista o falló, el valor sin fila), 'failed' (solo si falló) u 'off'. Se escribe solo cuando la persona lo
 * cambia en los ajustes de Crew.
 */
export default {
  id: '20261219_2234_crew_prefs',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS crew_prefs (
        workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        person_id TEXT NOT NULL,
        notify TEXT NOT NULL DEFAULT 'all',
        updated_at TEXT NOT NULL,
        PRIMARY KEY (workspace_id, person_id)
      )
    `);
  },
} satisfies Migration;
