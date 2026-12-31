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
 * Crew › Cambios › "Última ronda" (lib/crew/last-round.ts): el patch de antes de la última ronda, guardado en la misma
 * escritura de siempre al cerrar la ronda (lib/crew/core.ts settleTask), y la ronda que dejó el patch de ahora. Las
 * filas viejas quedan con NULL y no muestran "Última ronda" hasta su próximo seguimiento.
 *
 * Aditiva e idempotente (addColumn tolera correr dos veces y en paralelo).
 */
export default {
  id: '20261231_0620_crew_results_prev_patch',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE crew_task_results ADD COLUMN prev_patch TEXT');
    await addColumn(c, 'ALTER TABLE crew_task_results ADD COLUMN prev_truncated INTEGER');
    await addColumn(c, 'ALTER TABLE crew_task_results ADD COLUMN patch_round INTEGER');
  },
} satisfies Migration;
