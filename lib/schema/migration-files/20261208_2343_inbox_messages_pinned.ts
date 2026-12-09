import type { Migration } from '../migrations';

/**
 * Inbox: los mensajes fijados de un chat (la franja de arriba, como en WhatsApp) se leen en cada apertura de un
 * chat de WhatsApp. Sin un índice propio, SQLite usaba el de la persona (owner_id) y recorría todos sus mensajes.
 * Parcial: solo los fijados (pocos), así no pesa en las escrituras (lib/inbox/core.ts, listPinnedMessages).
 *
 * Idempotente: CREATE INDEX IF NOT EXISTS.
 */
export default {
  id: '20261208_2343_inbox_messages_pinned',
  up: async (c) => {
    await c.execute('CREATE INDEX IF NOT EXISTS idx_inbox_messages_pinned ON inbox_messages(thread_id, pinned_at) WHERE pinned_at IS NOT NULL');
  },
} satisfies Migration;
