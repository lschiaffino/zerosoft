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
 * Track: SLAs en días hábiles, como Linear. Con `sla_business_days` prendido,
 * sábado y domingo (en `sla_timezone`, IANA) no cuentan para el plazo de los
 * SLAs del equipo. Apagado por defecto. Lo usan lib/track-triage.ts y
 * lib/track-sla.ts.
 *
 * Idempotente: addColumn.
 */
export default {
  id: '20261222_0347_track_sla_business_days',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE track_triage_settings ADD COLUMN sla_business_days INTEGER NOT NULL DEFAULT 0');
    await addColumn(c, 'ALTER TABLE track_triage_settings ADD COLUMN sla_timezone TEXT');
  },
} satisfies Migration;
