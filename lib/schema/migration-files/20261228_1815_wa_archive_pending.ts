import type { Migration } from '../migrations';

/**
 * Inbox y Lines: un archivado que avisó el teléfono para un chat que todavía no estaba acá (o que llegó por un lid
 * sin teléfono conocido). Antes se perdía; ahora queda anotado y se aplica cuando el chat aparece, con reintentos
 * espaciados (lib/wa-archive-pending.ts). Vence a la semana.
 */
export default {
  id: '20261228_1815_wa_archive_pending',
  up: async (c) => {
    await c.execute(
      `CREATE TABLE IF NOT EXISTS wa_archive_pending (
         app TEXT NOT NULL,
         account_id TEXT NOT NULL,
         jid TEXT NOT NULL,
         archived INTEGER NOT NULL,
         at TEXT NOT NULL,
         attempts INTEGER NOT NULL DEFAULT 0,
         next_at TEXT NOT NULL,
         PRIMARY KEY (app, account_id, jid)
       )`,
    );
    await c.execute('CREATE INDEX IF NOT EXISTS idx_wa_archive_pending_next ON wa_archive_pending(next_at)');
  },
} satisfies Migration;
