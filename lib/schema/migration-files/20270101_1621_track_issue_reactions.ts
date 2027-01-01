import type { Migration } from '../migrations';

/**
 * Track: reacciones con emoji en el issue mismo (debajo de la descripción), como en Linear; las de los comentarios
 * siguen en track_comment_reactions. Lo usa lib/track-ux.ts (listIssueOwnReactions, toggleIssueReaction).
 *
 * Idempotente: IF NOT EXISTS.
 */
export default {
  id: '20270101_1621_track_issue_reactions',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS track_issue_reactions (
      issue_id TEXT NOT NULL REFERENCES track_issues(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (issue_id, user_id, emoji)
    )`);
  },
} satisfies Migration;
