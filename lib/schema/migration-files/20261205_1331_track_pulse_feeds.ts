import type { Migration } from '../migrations';

/**
 * Track › Updates: feeds propios (los "custom feeds" del Pulse de Linear; lib/track-pulse-feeds.ts). Cada fila es un
 * feed de una persona en un workspace (`workspace_key` = `<team>:<dueño>`), con los equipos, projects e iniciativas
 * elegidos como listas JSON de ids.
 *
 * Idempotente y tolera correr en paralelo: tabla e índice IF NOT EXISTS.
 */
export default {
  id: '20261205_1331_track_pulse_feeds',
  up: async (c) => {
    await c.execute(
      "CREATE TABLE IF NOT EXISTS track_pulse_feeds (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, workspace_key TEXT NOT NULL, name TEXT NOT NULL, teams TEXT NOT NULL DEFAULT '[]', plans TEXT NOT NULL DEFAULT '[]', initiatives TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
    );
    await c.execute('CREATE INDEX IF NOT EXISTS track_pulse_feeds_user ON track_pulse_feeds (user_id, workspace_key, created_at)');
  },
} satisfies Migration;
