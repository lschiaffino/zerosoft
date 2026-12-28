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
 * Track: sub-teams (como Linear). track_projects.parent_id es el team padre
 * de un team del mismo workspace (null = sin padre). Un sub-team sin estados
 * de project propios usa los del padre más cercano que tenga y, si ninguno,
 * los del workspace (lib/track-plan-status-core). Sin datos que mover: todos
 * los teams quedan sin padre, como estaban.
 *
 * Idempotente: addColumn y CREATE INDEX IF NOT EXISTS.
 */
export default {
  id: '20261211_1440_track_team_parent',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE track_projects ADD COLUMN parent_id TEXT REFERENCES track_projects(id) ON DELETE SET NULL');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_track_projects_parent ON track_projects(parent_id)');
  },
} satisfies Migration;
