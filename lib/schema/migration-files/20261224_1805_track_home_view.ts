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
 * Track: en qué vista abre Track para cada persona, como "Default home view" de las preferencias de Linear
 * (lib/track-home.ts). `track_user_prefs.home_view`: 'overview' (como hasta ahora), 'my-issues', 'inbox' o
 * 'issues'. Por defecto 'overview': nada cambia para quien no lo elige. Idempotente con addColumn.
 */
export default {
  id: '20261224_1805_track_home_view',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE track_user_prefs ADD COLUMN home_view TEXT NOT NULL DEFAULT 'overview'");
  },
} satisfies Migration;
