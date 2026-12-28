import type { Migration } from '../migrations';

/**
 * Lines: "Borrar para mí", como en WhatsApp Web (y como Inbox). El mensaje deja de verse solo para esa persona en el
 * hilo y en la búsqueda del chat; el resto del equipo lo sigue viendo y en WhatsApp no cambia nada.
 *
 * - groups_message_hidden: una fila por persona y mensaje. `user_id` es el workspace (como groups_messages) y
 *   `member_id` quien lo borró para sí.
 * Idempotente (IF NOT EXISTS).
 */
export default {
  id: '20261211_2017_groups_message_hidden',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS groups_message_hidden (
      member_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      message_id TEXT NOT NULL REFERENCES groups_messages(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      hidden_at TEXT NOT NULL,
      PRIMARY KEY (member_id, message_id)
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_groups_message_hidden_message ON groups_message_hidden(message_id)');
  },
} satisfies Migration;
