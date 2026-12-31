import type { Migration } from '../migrations';

/**
 * Inbox y Lines: historial de archivado (lib/archive-events.ts). Una fila por cada vez que un chat entra o sale de
 * Archivados. user_id es el dueño del alcance (la persona en Inbox, el workspace en Lines): con eso lib/privacy.ts la
 * exporta y la borra. Aditiva e idempotente.
 */
export default {
  id: '20261231_2300_archive_events',
  up: async (c) => {
    await c.executeMultiple(`
      CREATE TABLE IF NOT EXISTS archive_events (
        id TEXT PRIMARY KEY,
        app TEXT NOT NULL CHECK (app IN ('inbox', 'lines')),
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        chat_id TEXT NOT NULL,
        actor_id TEXT,
        archived INTEGER NOT NULL,
        source TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_archive_events_scope ON archive_events(app, user_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_archive_events_chat ON archive_events(chat_id, created_at);
    `);
  },
} satisfies Migration;
