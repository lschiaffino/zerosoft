import type { Migration } from '../migrations';

/**
 * Lines e Inbox: el pulso del cron de cada minuto (lib/wa-outage-resync.ts). Una sola fila: cuándo corrió bien por
 * última vez y lo que hizo el último sync después de una caída. Aditiva e idempotente.
 */
export default {
  id: '20261231_1500_wa_outage_watch',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS wa_outage_watch (
      id INTEGER PRIMARY KEY,
      last_ok_at INTEGER NOT NULL DEFAULT 0,
      last_resync_at INTEGER NOT NULL DEFAULT 0,
      last_gap_from INTEGER,
      last_gap_to INTEGER,
      lines_queued INTEGER NOT NULL DEFAULT 0,
      inbox_queued INTEGER NOT NULL DEFAULT 0
    )`);
  },
} satisfies Migration;
