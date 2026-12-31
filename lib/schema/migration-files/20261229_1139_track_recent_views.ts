import type { Migration } from '../migrations';

/**
 * Track: issues vistos hace poco guardados en el servidor (lib/track-recent.ts), así la lista sigue a la persona entre
 * dispositivos como "Recently viewed" de Linear. Una fila por persona, workspace e issue, con la hora de la última
 * vez que lo abrió; se recorta a las 12 más nuevas al anotar. `workspace` es el id del team o, en los workspaces nuevos, el del dueño.
 * Idempotente.
 */
export default {
  id: '20261229_1139_track_recent_views',
  async up(client) {
    await client.execute(`CREATE TABLE IF NOT EXISTS track_recent_views (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      workspace TEXT NOT NULL DEFAULT '',
      issue_id TEXT NOT NULL,
      viewed_at TEXT NOT NULL,
      PRIMARY KEY (user_id, workspace, issue_id)
    )`);
    await client.execute('CREATE INDEX IF NOT EXISTS idx_track_recent_views_user ON track_recent_views(user_id, workspace, viewed_at DESC)');
  },
} satisfies Migration;
