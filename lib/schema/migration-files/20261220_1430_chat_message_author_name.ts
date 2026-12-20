import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

/**
 * Chat: chat_messages.author_name, el nombre de quien escribió un mensaje del
 * equipo cuando no es una persona del workspace (lo importado desde Intercom o
 * Crisp, lib/chat-import.ts). La bandeja lo muestra si no hay user_id.
 *
 * Idempotente: addColumn.
 */
export default {
  id: '20261220_1430_chat_message_author_name',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE chat_messages ADD COLUMN author_name TEXT');
  },
} satisfies Migration;
