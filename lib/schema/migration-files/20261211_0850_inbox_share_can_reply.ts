import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

async function addColumn(client: Client, sql: string): Promise<void> {
  try {
    await client.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

/**
 * Inbox: "puede responder" al compartir un hilo (lib/inbox/team.ts, lib/inbox/team-drafts.ts). Con 1, quien recibe
 * el hilo le responde al cliente desde la cuenta o la línea de la dueña; con 0 (lo de siempre) solo lee, comenta y deja
 * borradores. La dueña lo prende y lo apaga por persona; dejar de compartir borra la fila y con ella el permiso.
 * Idempotente (addColumn).
 */
export default {
  id: '20261211_0850_inbox_share_can_reply',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE inbox_thread_shares ADD COLUMN can_reply INTEGER NOT NULL DEFAULT 0');
  },
} satisfies Migration;
