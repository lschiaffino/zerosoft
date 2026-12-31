import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Webhooks personales de Inbox (lib/inbox/webhooks.ts): `scope` = '' para los del workspace (Ajustes › API) e
 * 'inbox' para los de una persona, que solo ve y maneja quien los creó. Las consultas del workspace piden scope = ''.
 */
export default {
  id: '20261230_0330_inbox_webhooks_scope',
  up: async (c: Client) => {
    try {
      await c.execute("ALTER TABLE webhooks ADD COLUMN scope TEXT NOT NULL DEFAULT ''");
    } catch (err) {
      if (!/duplicate column/i.test(String(err))) throw err;
    }
    await c.execute('CREATE INDEX IF NOT EXISTS idx_webhooks_scope_creator ON webhooks(scope, created_by, active)');
  },
} satisfies Migration;
