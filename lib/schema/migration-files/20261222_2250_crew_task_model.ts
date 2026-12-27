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
 * Crew, modelo por tarea: el modelo de Claude Code (opus, sonnet, haiku) o el nivel de razonamiento de Codex (low,
 * medium, high) con que corre la ronda actual; '' = el que traiga el agente. Se escribe al crear la tarea y con cada
 * seguimiento (en la misma escritura que ya hacía), nunca por tick. El de cada ronda anterior queda en `turns`.
 */
export default {
  id: '20261222_2250_crew_task_model',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE crew_tasks ADD COLUMN model TEXT NOT NULL DEFAULT ''");
  },
} satisfies Migration;
