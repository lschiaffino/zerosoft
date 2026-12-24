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
 * Lines e Inbox: fijar un mensaje por 24 horas, 7 días o 30 días, como en WhatsApp (lib/wa-pins.ts). pinned_until:
 * cuándo vence el pin (NULL: no vence; los fijados de antes quedan así). Idempotente con addColumn.
 */
export default {
  id: '20261223_0600_wa_pin_duration',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE groups_messages ADD COLUMN pinned_until TEXT');
    await addColumn(c, 'ALTER TABLE inbox_messages ADD COLUMN pinned_until TEXT');
  },
} satisfies Migration;
