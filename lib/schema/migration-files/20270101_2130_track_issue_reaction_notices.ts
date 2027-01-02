import type { Migration } from '../migrations';

/**
 * Track: qué reacciones al issue ya se avisaron a quien lo creó (lib/track-reaction-notify.ts). Una fila por
 * issue, persona que reacciona y emoji: la misma persona que saca y vuelve a poner el mismo emoji después de que
 * el creador lo vio no genera otro aviso, como en Linear.
 *
 * Idempotente: IF NOT EXISTS.
 */
export default {
  id: '20270101_2130_track_issue_reaction_notices',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS track_issue_reaction_notices (
      issue_id TEXT NOT NULL REFERENCES track_issues(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      notified_at TEXT NOT NULL,
      PRIMARY KEY (issue_id, user_id, emoji)
    )`);
  },
} satisfies Migration;
