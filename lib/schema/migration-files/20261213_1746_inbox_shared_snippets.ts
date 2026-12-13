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
 * Inbox, snippets del equipo (lib/inbox/core.ts): un snippet compartido (`shared` = 1) lo ven y usan las personas del
 * workspace donde se compartió (`workspace_id`); solo quien lo creó lo edita. Aditiva e idempotente.
 */
export default {
  id: '20261213_1746_inbox_shared_snippets',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE inbox_snippets ADD COLUMN shared INTEGER NOT NULL DEFAULT 0');
    await addColumn(c, "ALTER TABLE inbox_snippets ADD COLUMN workspace_id TEXT NOT NULL DEFAULT ''");
    await c.execute('CREATE INDEX IF NOT EXISTS idx_inbox_snippets_shared ON inbox_snippets(workspace_id, shared)');
  },
} satisfies Migration;
