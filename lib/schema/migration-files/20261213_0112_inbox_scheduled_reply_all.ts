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
 * Inbox, respuesta de correo programada (lib/inbox/schedule.ts): inbox_scheduled.reply_all recuerda si se eligió
 * responder a todos (1, como siempre) o solo a quien escribió (0), y así sale (lib/inbox/send.ts). Idempotente.
 */
export default {
  id: '20261213_0112_inbox_scheduled_reply_all',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE inbox_scheduled ADD COLUMN reply_all INTEGER NOT NULL DEFAULT 1');
  },
} satisfies Migration;
