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
 * Marcar un duplicado pasa también sus adjuntos de afuera (hilo de Slack,
 * ticket de Zendesk o Intercom, issue de Sentry, link de Figma) al original,
 * como Linear. moved_refs guarda cuáles, así deshacer la marca los devuelve.
 */
export default {
  id: '20261128_2030_track_duplicate_moved_refs',
  up: async (c) => {
    const exists = await c.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'track_issue_duplicates'");
    if (!exists.rows.length) return;
    await addColumn(c, "ALTER TABLE track_issue_duplicates ADD COLUMN moved_refs TEXT NOT NULL DEFAULT '[]'");
  },
} satisfies Migration;
