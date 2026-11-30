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
 * Track: la cuenta de Slack de los avisos por DM se confirma desde Slack
 * (lib/track-slack-dm.ts). Al prenderlos, el vínculo queda `pending` y la
 * cuenta encontrada recibe un DM con un botón; recién al tocarlo pasa a
 * `active`. Solo los vínculos activos reciben avisos.
 *
 * - status: 'pending' o 'active'. Las filas de antes quedan activas (default).
 * - confirm_token_hash: SHA-256 (hex) del token de un solo uso del botón; el
 *   token en sí no se guarda.
 * - confirm_expires_at: hasta cuándo vale el botón (ISO).
 *
 * Idempotente: addColumn e IF NOT EXISTS.
 */
export default {
  id: '20261130_0314_track_slack_dm_confirm',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE track_slack_links ADD COLUMN status TEXT NOT NULL DEFAULT 'active'");
    await addColumn(c, 'ALTER TABLE track_slack_links ADD COLUMN confirm_token_hash TEXT');
    await addColumn(c, 'ALTER TABLE track_slack_links ADD COLUMN confirm_expires_at TEXT');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_track_slack_links_confirm ON track_slack_links(confirm_token_hash) WHERE confirm_token_hash IS NOT NULL');
  },
} satisfies Migration;
