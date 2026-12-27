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
 * Inbox, respuesta de correo programada (lib/inbox/schedule.ts): inbox_scheduled.reply_bcc guarda a quién se pasó a
 * Cco en el campo de respuesta (direcciones separadas por comas, '' si a nadie), para que salga igual a la hora elegida.
 */
export default {
  id: '20261215_0422_inbox_scheduled_reply_bcc',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE inbox_scheduled ADD COLUMN reply_bcc TEXT NOT NULL DEFAULT ''");
  },
} satisfies Migration;
