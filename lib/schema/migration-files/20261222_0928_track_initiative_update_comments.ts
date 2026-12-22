import type { Migration } from '../migrations';

/**
 * Track: comentarios y reacciones en los updates de initiatives, como en
 * Linear y como ya tienen los updates de projects (track_plan_update_comments
 * y track_plan_update_reactions). Una reacción va al update (target_id = id
 * del update) o a uno de sus comentarios (target_id = id del comentario).
 * Lo usa lib/track-initiative-updates.ts.
 *
 * Idempotente: IF NOT EXISTS.
 */
export default {
  id: '20261222_0928_track_initiative_update_comments',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS track_initiative_update_comments (
      id TEXT PRIMARY KEY,
      update_id TEXT NOT NULL REFERENCES track_initiative_updates(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await c.execute(
      'CREATE INDEX IF NOT EXISTS idx_track_initiative_update_comments ON track_initiative_update_comments(update_id, created_at)',
    );
    await c.execute(`CREATE TABLE IF NOT EXISTS track_initiative_update_reactions (
      target_id TEXT NOT NULL,
      update_id TEXT NOT NULL REFERENCES track_initiative_updates(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (target_id, user_id, emoji)
    )`);
    await c.execute(
      'CREATE INDEX IF NOT EXISTS idx_track_initiative_update_reactions_update ON track_initiative_update_reactions(update_id)',
    );
  },
} satisfies Migration;
