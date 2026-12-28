import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Inbox y Lines: una línea de WhatsApp que recibe con demora (lib/wa-delivery-delay.ts).
 * - `wa_delay`: el episodio en curso como JSON ('' = la línea recibe bien). Se escribe solo cuando cambia: al llegar
 *   una tanda atrasada, al reiniciar el socket, al recuperarse.
 * - `wa_last_inbound_at`: cuándo llegó en vivo el último mensaje de otra persona, con 15 minutos de resolución (se
 *   escribe como mucho cada 15 minutos por línea). Lo resume el chequeo interno de estado, sin identificar líneas.
 * El índice parcial deja que el cron mire solo las líneas con un episodio abierto.
 */
async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

export default {
  id: '20261215_1842_wa_delivery_delay',
  up: async (c) => {
    for (const table of ['inbox_accounts', 'groups_numbers']) {
      await addColumn(c, `ALTER TABLE ${table} ADD COLUMN wa_delay TEXT NOT NULL DEFAULT ''`);
      await addColumn(c, `ALTER TABLE ${table} ADD COLUMN wa_last_inbound_at TEXT`);
    }
    await c.execute("CREATE INDEX IF NOT EXISTS idx_inbox_accounts_wa_delay ON inbox_accounts(id) WHERE wa_delay <> ''");
    await c.execute("CREATE INDEX IF NOT EXISTS idx_groups_numbers_wa_delay ON groups_numbers(id) WHERE wa_delay <> ''");
  },
} satisfies Migration;
