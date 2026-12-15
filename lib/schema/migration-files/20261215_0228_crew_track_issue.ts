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
 * Crew desde Track: la tarea recuerda el issue del que salió ('' si no salió de uno). El issue muestra sus tareas
 * (panel Crew) y el PR lleva "Fixes <id>" para que la integración de GitHub de Track lo cierre.
 */
export default {
  id: '20261215_0228_crew_track_issue',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE crew_tasks ADD COLUMN track_issue_id TEXT NOT NULL DEFAULT ''");
    await c.execute("CREATE INDEX IF NOT EXISTS idx_crew_tasks_track_issue ON crew_tasks (workspace_id, track_issue_id) WHERE track_issue_id <> ''");
  },
} satisfies Migration;
