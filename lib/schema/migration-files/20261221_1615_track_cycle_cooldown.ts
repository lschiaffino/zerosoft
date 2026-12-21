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
 * Track: cycles automáticos como en Linear. track_projects.cycle_cooldown:
 * semanas de enfriamiento entre un cycle y el siguiente (0 = ninguno);
 * track_projects.cycle_upcoming: cuántos cycles próximos tener ya creados
 * (1 por defecto, lo de antes). Los usa lib/track-auto-cycles.ts.
 *
 * Idempotente: addColumn.
 */
export default {
  id: '20261221_1615_track_cycle_cooldown',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE track_projects ADD COLUMN cycle_cooldown INTEGER NOT NULL DEFAULT 0');
    await addColumn(c, 'ALTER TABLE track_projects ADD COLUMN cycle_upcoming INTEGER NOT NULL DEFAULT 1');
  },
} satisfies Migration;
