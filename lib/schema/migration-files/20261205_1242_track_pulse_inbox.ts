import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Track › Updates: el resumen de updates (Pulse) también como aviso en la bandeja de Track, como Linear
 * (lib/track-updates-email.ts). Por dónde le llega a cada persona: `inbox` (un aviso en la bandeja que abre el feed)
 * y `email` (el email de siempre). Quien ya lo tenía prendido por email sigue igual y además lo ve en la bandeja.
 *
 * Idempotente y tolera correr en paralelo: columnas con addColumn.
 */
async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

export default {
  id: '20261205_1242_track_pulse_inbox',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE track_updates_email_prefs ADD COLUMN inbox INTEGER NOT NULL DEFAULT 1');
    await addColumn(c, 'ALTER TABLE track_updates_email_prefs ADD COLUMN email INTEGER NOT NULL DEFAULT 1');
  },
} satisfies Migration;
