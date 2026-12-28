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
 * CRM: estado de la tarea entre abierta y hecha, como el hs_task_status de
 * HubSpot (No empezada, En curso, Esperando, Postergada, Hecha).
 *
 * crm_activities.task_status guarda solo el estado de una tarea abierta:
 * '' = no empezada, 'in_progress', 'waiting' o 'deferred'. Hecha sigue siendo
 * `done = 1` (el check, los eventos, la repetición y la cola no cambian), y al
 * completarse el estado vuelve a '' (lib/tasks-shared.ts taskStatusOf).
 *
 * Idempotente: addColumn y el índice IF NOT EXISTS.
 */
export default {
  id: '20261206_0020_crm_task_status',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE crm_activities ADD COLUMN task_status TEXT NOT NULL DEFAULT ''");
    await c.execute("CREATE INDEX IF NOT EXISTS idx_crm_activities_task_status ON crm_activities(user_id, task_status) WHERE type = 'task' AND done = 0");
  },
} satisfies Migration;
