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
 * Track: recordatorios de update en las initiatives, como Linear. Cada
 * initiative tiene una frecuencia (weekly, biweekly u off) y un día (1 =
 * lunes); el tick horario avisa al responsable de las initiatives activas que
 * no publicaron un update en el período (lib/track-initiative-updates.ts,
 * claim por compare-and-set sobre next_reminder_at).
 *
 * Las initiatives que ya existían quedan en off: nadie recibe avisos que no
 * pidió. Las nuevas arrancan en weekly (lib/track-initiatives.ts).
 *
 * Idempotente: addColumn e IF NOT EXISTS.
 */
export default {
  id: '20261222_0910_track_initiative_update_reminders',
  up: async (c) => {
    await addColumn(
      c,
      "ALTER TABLE track_initiatives ADD COLUMN update_cadence TEXT NOT NULL DEFAULT 'off' CHECK (update_cadence IN ('weekly', 'biweekly', 'off'))",
    );
    await addColumn(c, 'ALTER TABLE track_initiatives ADD COLUMN update_day INTEGER NOT NULL DEFAULT 5 CHECK (update_day BETWEEN 1 AND 7)');
    await addColumn(c, 'ALTER TABLE track_initiatives ADD COLUMN next_reminder_at TEXT');
    await addColumn(c, 'ALTER TABLE track_initiatives ADD COLUMN reminder_claimed_at TEXT');
    await c.execute(
      'CREATE INDEX IF NOT EXISTS idx_track_initiatives_reminder ON track_initiatives(next_reminder_at) WHERE next_reminder_at IS NOT NULL',
    );
  },
} satisfies Migration;
