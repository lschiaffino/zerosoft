import type { Migration } from '../migrations';

/**
 * Send: tarjeta de contacto de cada persona (el "Contact Card" de DocSend). Una
 * fila por persona y workspace; el visor la muestra en los links que esa
 * persona armó si está prendida. Idempotente.
 */
export default {
  id: '20270101_1334_send_contact_cards',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS send_contact_cards (
        workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 0,
        tagline TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        linkedin_url TEXT NOT NULL DEFAULT '',
        show_email INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (workspace_id, user_id)
      )
    `);
  },
} satisfies Migration;
