import type { Migration } from '../migrations';

/**
 * Inbox: el HTML de los correos recibidos, aparte de los mensajes (que guardan el texto). Se muestra en un iframe
 * aislado (lib/inbox/email-html.ts); el texto sigue siendo lo que se busca, se resume y se cita. Cae con el mensaje.
 *
 * Idempotente: tabla con IF NOT EXISTS.
 */
export default {
  id: '20261130_0442_inbox_email_html',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS inbox_email_html (
        message_id TEXT PRIMARY KEY REFERENCES inbox_messages(id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        html TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
  },
} satisfies Migration;
