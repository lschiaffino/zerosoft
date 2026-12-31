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
 * Board: vencimiento opcional del link público de solo lectura (/b/<token>). NULL = no vence.
 * Aditiva e idempotente (addColumn tolera correr dos veces y en paralelo).
 */
export default {
  id: '20261231_1215_boards_share_expires_at',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE boards ADD COLUMN share_expires_at TEXT');
  },
} satisfies Migration;
