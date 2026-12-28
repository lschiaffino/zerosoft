import type { Migration } from '../migrations';

/**
 * Track: canales de Microsoft Teams que reciben los avisos de un team de Track
 * (lib/track-msteams.ts), cada uno con su webhook entrante.
 *
 * - workspace_id: el workspace de Track (team_id ?? owner_id).
 * - project_id: el team de Track (track_projects) cuyos issues se avisan.
 * - name: cómo lo llamó quien lo sumó (el canal de Teams no se puede leer).
 * - webhook_url: la URL del webhook, cifrada (lib/secret-box): es un secreto.
 * - events: JSON con issue_created, status_changed, issue_done, comment_created.
 * - locale: el idioma de quien lo sumó (en, es, pt): el de los mensajes.
 *
 * La entrada desde Teams (outgoing webhook) usa track_integrations con
 * provider = 'msteams'. Idempotente: CREATE ... IF NOT EXISTS.
 */
export default {
  id: '20261214_1504_track_msteams_channels',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS track_msteams_channels (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      project_id TEXT NOT NULL REFERENCES track_projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL DEFAULT '',
      webhook_url TEXT NOT NULL,
      events TEXT NOT NULL DEFAULT '[]',
      locale TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_track_msteams_channels_ws ON track_msteams_channels(workspace_id, project_id)');
  },
} satisfies Migration;
