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
 * Track: avisos push en el navegador y en la app instalada (lib/track-push.ts).
 * track_notify_prefs: push_enabled (apagado por defecto), push_types (los
 * tipos elegidos, JSON; NULL = todos) y push_cursor_at, el cursor propio del
 * cron de cada minuto (compare-and-set, como slack_cursor_at).
 *
 * Idempotente: addColumn.
 */
export default {
  id: '20261221_1018_track_push',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE track_notify_prefs ADD COLUMN push_enabled INTEGER NOT NULL DEFAULT 0');
    await addColumn(c, 'ALTER TABLE track_notify_prefs ADD COLUMN push_types TEXT');
    await addColumn(c, 'ALTER TABLE track_notify_prefs ADD COLUMN push_cursor_at TEXT');
  },
} satisfies Migration;
