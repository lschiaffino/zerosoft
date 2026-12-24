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
 * Inbox › Compartidos conmigo: el orden propio de quien recibe (lib/inbox/team.ts). `inbox_thread_shares.pinned_at`:
 * cuándo esa persona fijó para sí la conversación que le compartieron (NULL: sin fijar). Es suyo: no es el fijado de
 * la dueña (inbox_threads.pinned_at), que no se toca. Idempotente con addColumn.
 */
export default {
  id: '20261224_1409_inbox_share_own_pin',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE inbox_thread_shares ADD COLUMN pinned_at TEXT');
  },
} satisfies Migration;
