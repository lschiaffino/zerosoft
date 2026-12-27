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
 * Track: como Linear, los issues sin cycle que pasan a empezado
 * (track_projects.cycle_add_started) o a terminado (cycle_add_completed)
 * entran al cycle en curso. Apagados por defecto. Lo usa updateIssue en
 * lib/track-data.ts.
 *
 * Idempotente: addColumn.
 */
export default {
  id: '20261221_2015_track_cycle_auto_add',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE track_projects ADD COLUMN cycle_add_started INTEGER NOT NULL DEFAULT 0');
    await addColumn(c, 'ALTER TABLE track_projects ADD COLUMN cycle_add_completed INTEGER NOT NULL DEFAULT 0');
  },
} satisfies Migration;
