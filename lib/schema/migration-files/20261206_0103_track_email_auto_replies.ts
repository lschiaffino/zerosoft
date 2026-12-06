import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Track: respuestas automáticas a quien pidió algo por la entrada de email (como Linear Asks: al crear el issue, al
 * completarlo y al cancelarlo). lib/track-email-reply.ts las manda.
 *
 * track_email_intake_addresses: cuáles manda cada dirección (auto_created, auto_done, auto_canceled; las direcciones
 * que ya existían quedan apagadas, las nuevas nacen prendidas) y el texto propio de cada una (NULL: el de siempre).
 * track_email_requesters: cuándo salió cada una, así cada aviso sale una sola vez por issue.
 *
 * Idempotente y tolera correr en paralelo: columnas con addColumn.
 */
async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

export default {
  id: '20261206_0103_track_email_auto_replies',
  up: async (c) => {
    for (const kind of ['created', 'done', 'canceled']) {
      await addColumn(c, `ALTER TABLE track_email_intake_addresses ADD COLUMN auto_${kind} INTEGER NOT NULL DEFAULT 0`);
      await addColumn(c, `ALTER TABLE track_email_intake_addresses ADD COLUMN auto_${kind}_text TEXT`);
      await addColumn(c, `ALTER TABLE track_email_requesters ADD COLUMN auto_${kind}_at TEXT`);
    }
  },
} satisfies Migration;
