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
 * Lines: "últ. vez hoy a las 14:05" en la cabecera de un 1:1, como WhatsApp Web y como Inbox
 * (inbox_threads.last_seen_at). last_seen_at: cuándo llegó el último aviso de que el contacto se fue
 * (presencia 'unavailable' por webhook).
 *
 * Aditiva e idempotente (addColumn tolera correr dos veces y en paralelo).
 */
export default {
  id: '20261219_1750_groups_chats_last_seen',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE groups_chats ADD COLUMN last_seen_at TEXT');
  },
} satisfies Migration;
