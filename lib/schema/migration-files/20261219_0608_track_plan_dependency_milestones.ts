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
 * Track: dependencias entre projects ancladas a un milestone, como Linear. Del
 * lado del que bloquea, un milestone suyo en lugar del final del project; del
 * lado del bloqueado, un milestone suyo en lugar del inicio. NULL = el project
 * entero (lo de antes). Un milestone borrado deja la punta en el project
 * (lib/track-plans deletePlanMilestone, y la lectura cruza con el plan).
 *
 * Aditiva e idempotente (addColumn tolera correr dos veces y en paralelo).
 */
export default {
  id: '20261219_0608_track_plan_dependency_milestones',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE track_plan_dependencies ADD COLUMN blocker_milestone_id TEXT');
    await addColumn(c, 'ALTER TABLE track_plan_dependencies ADD COLUMN blocked_milestone_id TEXT');
  },
} satisfies Migration;
