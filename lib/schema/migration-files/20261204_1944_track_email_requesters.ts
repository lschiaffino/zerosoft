import type { Migration } from '../migrations';

/**
 * Track: contestarle por email a quien pidió algo por la entrada de email
 * (lib/track-email-reply.ts).
 *
 * track_email_requesters: una fila por issue creado por un email, con el
 * remitente (email y nombre tal como vinieron), el asunto, la dirección de
 * entrada que lo recibió y un token propio de respuesta (track+<token>@…, 128
 * bits, único): lo que el remitente contesta a esa dirección entra como
 * comentario del issue, y solo si viene de su mismo email. `thread` guarda
 * los Message-ID del hilo (JSON, los últimos 20) para In-Reply-To y
 * References. Los issues de antes no tienen fila: no se les puede contestar.
 *
 * Idempotente: IF NOT EXISTS.
 */
export default {
  id: '20261204_1944_track_email_requesters',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS track_email_requesters (
        issue_id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        address_id TEXT NOT NULL,
        email TEXT NOT NULL,
        name TEXT,
        subject TEXT NOT NULL DEFAULT '',
        reply_token TEXT NOT NULL,
        thread TEXT NOT NULL DEFAULT '[]',
        replies_sent INTEGER NOT NULL DEFAULT 0,
        last_sent_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
    await c.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_track_email_requesters_token ON track_email_requesters(reply_token)');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_track_email_requesters_ws ON track_email_requesters(workspace_id)');
  },
} satisfies Migration;
