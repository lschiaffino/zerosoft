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
 * Track: los vínculos de Slack de los avisos por DM hechos antes de que
 * existiera la confirmación (track_slack_links.confirmed_at NULL) se
 * confirman una vez desde Track (lib/track-slack-dm.ts). Mientras tanto no
 * sale ningún DM a esa cuenta; la fila queda para que Ajustes ofrezca
 * confirmarla.
 *
 * - track_slack_links.reconfirm_notice_at: cuándo el cron reclamó (con
 *   compare-and-set) el aviso en Track que le dice a la persona que sus
 *   mensajes de Slack están en pausa hasta que confirme. Uno por vínculo.
 * - Índice parcial: el cron solo mira los vínculos sin confirmar y sin aviso.
 *
 * No toca datos ni crea avisos (eso lo hace el cron). Idempotente: addColumn e
 * IF NOT EXISTS.
 */
export default {
  id: '20261130_1150_track_slack_reconfirm',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE track_slack_links ADD COLUMN reconfirm_notice_at TEXT');
    await c.execute(
      'CREATE INDEX IF NOT EXISTS idx_track_slack_links_unconfirmed ON track_slack_links(user_id) WHERE confirmed_at IS NULL AND reconfirm_notice_at IS NULL',
    );
  },
} satisfies Migration;
