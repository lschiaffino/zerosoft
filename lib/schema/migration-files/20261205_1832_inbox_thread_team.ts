import type { Migration } from '../migrations';

/**
 * Inbox: compartir un hilo con compañeros del workspace y comentarlo (lib/inbox/team.ts).
 *
 * - inbox_thread_shares: con quién compartió su dueña un hilo (correo o chat de WhatsApp). Una fila por persona;
 *   `workspace_id` es el workspace activo de quien compartió: la persona ve el hilo mientras las dos sigan en él.
 *   Dejar de compartir borra la fila. Cae con el hilo.
 * - inbox_thread_comments: los comentarios internos del hilo. Viven aparte de inbox_messages: nunca se mandan, no
 *   entran en la IA ni en las respuestas. `mentions` son los ids mencionados (JSON). Caen con el hilo.
 *
 * Idempotente y tolera correr en paralelo: tablas e índices IF NOT EXISTS.
 */
export default {
  id: '20261205_1832_inbox_thread_team',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS inbox_thread_shares (
        thread_id TEXT NOT NULL REFERENCES inbox_threads(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL,
        shared_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (thread_id, user_id)
      )
    `);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_inbox_thread_shares_user ON inbox_thread_shares (user_id, created_at)');
    await c.execute(`
      CREATE TABLE IF NOT EXISTS inbox_thread_comments (
        id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL REFERENCES inbox_threads(id) ON DELETE CASCADE,
        author_id TEXT NOT NULL,
        body TEXT NOT NULL,
        mentions TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      )
    `);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_inbox_thread_comments_thread ON inbox_thread_comments (thread_id, created_at)');
  },
} satisfies Migration;
