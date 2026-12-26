import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

async function addColumn(client: Client, sql: string): Promise<void> {
  try {
    await client.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

/**
 * Crew: el coordinador reparte un pedido grande en varias tareas en paralelo. Cada parte guarda el id del grupo, el
 * título del pedido completo, qué parte es y de cuántas. Se escriben una sola vez, al crear la tarea. Idempotente.
 */
export default {
  id: '20261225_2300_crew_task_group',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE crew_tasks ADD COLUMN group_id TEXT NOT NULL DEFAULT ''");
    await addColumn(c, "ALTER TABLE crew_tasks ADD COLUMN group_title TEXT NOT NULL DEFAULT ''");
    await addColumn(c, 'ALTER TABLE crew_tasks ADD COLUMN group_part INTEGER NOT NULL DEFAULT 0');
    await addColumn(c, 'ALTER TABLE crew_tasks ADD COLUMN group_parts INTEGER NOT NULL DEFAULT 0');
    await c.execute("CREATE INDEX IF NOT EXISTS idx_crew_tasks_group ON crew_tasks(workspace_id, group_id) WHERE group_id <> ''");
  },
} satisfies Migration;
