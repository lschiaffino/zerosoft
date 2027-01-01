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
 * Send: watermark por defecto de la cuenta (como el default de DocSend). Con
 * send_settings.default_watermark = 1, un link nuevo nace con watermark salvo
 * que quien lo arma lo apague. Idempotente.
 */
export default {
  id: '20270101_1415_send_default_watermark',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE send_settings ADD COLUMN default_watermark INTEGER NOT NULL DEFAULT 0');
  },
} satisfies Migration;
