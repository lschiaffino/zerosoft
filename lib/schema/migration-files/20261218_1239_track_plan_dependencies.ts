import type { Migration } from '../migrations';

/**
 * Track: dependencias entre projects (track_plans), como las "project
 * dependencies" de Linear: un project bloquea a otro (blocker_id → blocked_id).
 * El project bloqueado no debería empezar antes de que termine el que lo
 * bloquea; la página del project y el roadmap marcan cuando las fechas no lo
 * respetan (lib/track-plan-dependencies.ts).
 *
 * Idempotente: CREATE ... IF NOT EXISTS.
 */
export default {
  id: '20261218_1239_track_plan_dependencies',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS track_plan_dependencies (
      blocker_id TEXT NOT NULL REFERENCES track_plans(id) ON DELETE CASCADE,
      blocked_id TEXT NOT NULL REFERENCES track_plans(id) ON DELETE CASCADE,
      created_by TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (blocker_id, blocked_id)
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_track_plan_dependencies_blocked ON track_plan_dependencies(blocked_id)');
  },
} satisfies Migration;
