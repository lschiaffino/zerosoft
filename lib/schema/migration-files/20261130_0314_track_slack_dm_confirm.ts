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
 * Track: la cuenta de Slack de los avisos por DM se confirma desde Track
 * (lib/track-slack-dm.ts). Al prenderlos se guarda un pedido y la cuenta
 * encontrada recibe un DM con un link a Ajustes; el vínculo se crea recién
 * cuando la persona, con su sesión, confirma ahí.
 *
 * - track_slack_link_requests: un pedido por persona y workspace, con la
 *   cuenta encontrada, el SHA-256 (hex) del token de un solo uso (el token no
 *   se guarda), hasta cuándo vale y dónde quedó el DM (para cambiarlo por
 *   "Confirmed"). Aparte de track_slack_links: un vínculo que ya existía sigue
 *   andando mientras tanto. Índice por expires_at para borrar los vencidos.
 * - track_slack_links.confirmed_at: cuándo se confirmó la cuenta (los DMs
 *   encolados antes de un cambio de cuenta no salen). Las filas de antes
 *   quedan como están (NULL: cuenta su created_at).
 *
 * Idempotente: IF NOT EXISTS y addColumn.
 */
export default {
  id: '20261130_0314_track_slack_dm_confirm',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS track_slack_link_requests (
        user_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL,
        slack_team_id TEXT NOT NULL,
        slack_user_id TEXT NOT NULL,
        slack_handle TEXT NOT NULL DEFAULT '',
        token_hash TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        dm_channel TEXT,
        dm_ts TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (user_id, workspace_id)
      )
    `);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_track_slack_link_requests_expires ON track_slack_link_requests(expires_at)');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_track_slack_link_requests_ws ON track_slack_link_requests(workspace_id)');
    await addColumn(c, 'ALTER TABLE track_slack_links ADD COLUMN confirmed_at TEXT');
  },
} satisfies Migration;
