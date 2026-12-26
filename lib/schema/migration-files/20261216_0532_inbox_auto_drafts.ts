import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Inbox: borradores automáticos (lib/inbox/auto-drafts.ts). `inbox_accounts.auto_drafts`: 1 = la IA deja un borrador
 * de respuesta en los correos que llegan y piden respuesta (0, por defecto, apagado). `inbox_threads.auto_draft_msg`:
 * el mensaje al que ya se le hizo (o se descartó) el borrador, así cada correo se mira una vez.
 *
 * Idempotente y tolera correr en paralelo: columnas con addColumn e índice con IF NOT EXISTS.
 */
async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

export default {
  id: '20261216_0532_inbox_auto_drafts',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE inbox_accounts ADD COLUMN auto_drafts INTEGER NOT NULL DEFAULT 0');
    await addColumn(c, 'ALTER TABLE inbox_threads ADD COLUMN auto_draft_msg TEXT');
    // El cron arranca por las pocas cuentas con la opción prendida, sin recorrer todas.
    await c.execute('CREATE INDEX IF NOT EXISTS idx_inbox_accounts_auto_drafts ON inbox_accounts(auto_drafts) WHERE auto_drafts = 1');
  },
} satisfies Migration;
