import type { Migration } from '../migrations';

/**
 * Inbox: borradores del equipo en un hilo compartido (lib/inbox/team-drafts.ts), como los borradores compartidos de
 * Front. Quien recibe el hilo deja un borrador de respuesta; la dueña lo ve, lo edita y lo manda desde su cuenta.
 *
 * - inbox_thread_drafts: una fila por borrador. `status` 'draft' (pendiente, uno por persona y hilo), 'sending'
 *   (reclamado al mandarlo: dos clics no lo mandan dos veces) o 'sent' (queda como registro de quién lo escribió y
 *   quién lo mandó). Vive aparte de inbox_threads.draft, que es el borrador propio de la dueña. Cae con el hilo.
 *
 * Idempotente y tolera correr en paralelo: tabla e índices IF NOT EXISTS.
 */
export default {
  id: '20261211_0843_inbox_thread_drafts',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS inbox_thread_drafts (
        id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL REFERENCES inbox_threads(id) ON DELETE CASCADE,
        author_id TEXT NOT NULL,
        body TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft',
        sent_by TEXT,
        sent_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_inbox_thread_drafts_thread ON inbox_thread_drafts (thread_id, status, updated_at)');
    // Un solo borrador pendiente por persona y hilo: guardar dos veces a la vez actualiza el mismo.
    await c.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_inbox_thread_drafts_pending ON inbox_thread_drafts (thread_id, author_id) WHERE status = 'draft'");
  },
} satisfies Migration;
