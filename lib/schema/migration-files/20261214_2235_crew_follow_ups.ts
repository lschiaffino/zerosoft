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
 * Crew: pedidos de seguimiento sobre la misma tarea y la misma rama.
 *
 * - round: cuántos seguimientos lleva la tarea (0 = el pedido original).
 * - follow_up: el pedido de la ronda actual ('' en la ronda 0, que usa `prompt`).
 * - turns: JSON con las rondas anteriores (pedido, estado, error y el final de su salida), para mostrarlas y para
 *   que el agente sepa qué se le pidió antes. Se escribe una vez por seguimiento, al pedirlo.
 * - pr_round / pr_sha: la ronda cuyos cambios están en el pull request y el commit que subimos, para ofrecer subir
 *   los cambios nuevos y no pisar commits que alguien haya hecho a mano en la rama.
 */
export default {
  id: '20261214_2235_crew_follow_ups',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE crew_tasks ADD COLUMN round INTEGER NOT NULL DEFAULT 0');
    await addColumn(c, "ALTER TABLE crew_tasks ADD COLUMN follow_up TEXT NOT NULL DEFAULT ''");
    await addColumn(c, "ALTER TABLE crew_tasks ADD COLUMN turns TEXT NOT NULL DEFAULT '[]'");
    await addColumn(c, 'ALTER TABLE crew_tasks ADD COLUMN pr_round INTEGER NOT NULL DEFAULT 0');
    await addColumn(c, "ALTER TABLE crew_tasks ADD COLUMN pr_sha TEXT NOT NULL DEFAULT ''");
  },
} satisfies Migration;
