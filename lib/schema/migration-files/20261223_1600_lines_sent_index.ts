import type { Migration } from '../migrations';

/**
 * Lines, la vista Enviados (lib/groups-sent.ts): los chats donde una persona escribió, por su último mensaje. Índice
 * parcial sobre lo mandado con autor, para no recorrer todos los mensajes del workspace. Idempotente.
 */
export default {
  id: '20261223_1600_lines_sent_index',
  up: async (c) => {
    await c.execute(
      "CREATE INDEX IF NOT EXISTS idx_groups_messages_author_out ON groups_messages(user_id, author_id, chat_id, created_at) WHERE direction = 'out' AND author_id IS NOT NULL",
    );
  },
} satisfies Migration;
