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
 * Track: avisos personales por DM de Slack (como las notificaciones de Slack
 * de Linear, lib/track-slack-dm.ts).
 *
 * - track_slack_links: la cuenta de Slack de una persona en un workspace, que
 *   se encuentra con users.lookupByEmail usando el bot del workspace y el email
 *   de zerosoft de la persona. Una fila por persona y workspace; se borra al
 *   desconectar Slack del workspace o si la cuenta ya no está.
 * - track_notify_prefs: slack_enabled (prendido o no), slack_types (los tipos
 *   elegidos, JSON; NULL = todos) y slack_cursor_at, el cursor propio del cron
 *   de cada minuto (claim con compare-and-set, aparte del del email).
 *
 * Idempotente: IF NOT EXISTS y addColumn.
 */
export default {
  id: '20261129_1247_track_slack_dms',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS track_slack_links (
        user_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL,
        slack_team_id TEXT NOT NULL,
        slack_user_id TEXT NOT NULL,
        slack_handle TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (user_id, workspace_id)
      )
    `);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_track_slack_links_ws ON track_slack_links(workspace_id)');
    await addColumn(c, 'ALTER TABLE track_notify_prefs ADD COLUMN slack_enabled INTEGER NOT NULL DEFAULT 0');
    await addColumn(c, 'ALTER TABLE track_notify_prefs ADD COLUMN slack_types TEXT');
    await addColumn(c, 'ALTER TABLE track_notify_prefs ADD COLUMN slack_cursor_at TEXT');
  },
} satisfies Migration;
