import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Track: día de inicio de los cycles automáticos, como el "start day" de
 * Linear. track_projects.cycle_start_day: día de la semana (0 domingo a 6
 * sábado) en que empiezan; NULL = cualquiera (lo de antes). Lo usa
 * lib/track-recurrence.ts (planAutoCycles).
 *
 * Idempotente: ignora la columna si ya existe.
 */
export default {
  id: '20261221_1930_track_cycle_start_day',
  up: async (c: Client) => {
    try {
      await c.execute('ALTER TABLE track_projects ADD COLUMN cycle_start_day INTEGER');
    } catch (err) {
      if (!/duplicate column/i.test(String(err))) throw err;
    }
  },
} satisfies Migration;
