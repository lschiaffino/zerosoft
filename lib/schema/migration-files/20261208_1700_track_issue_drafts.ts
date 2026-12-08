import type { Migration } from '../migrations';

/**
 * Track: borradores de issues guardados en el servidor, por persona y
 * workspace, como en Linear (se ven desde cualquier dispositivo). Cerrar el
 * composer con algo escrito guarda o actualiza uno; crear el issue o
 * descartarlo lo borra (lib/track-drafts.ts). `data` es el estado del composer
 * (team, título, descripción y chips) en JSON; `title` y `project_id` van
 * aparte para listar sin abrir el JSON.
 *
 * Idempotente: CREATE ... IF NOT EXISTS.
 */
export default {
  id: '20261208_1700_track_issue_drafts',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS track_issue_drafts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      scope_id TEXT NOT NULL DEFAULT '',
      project_id TEXT,
      title TEXT NOT NULL DEFAULT '',
      data TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_track_issue_drafts_user ON track_issue_drafts(user_id, scope_id, updated_at DESC)');
  },
} satisfies Migration;
