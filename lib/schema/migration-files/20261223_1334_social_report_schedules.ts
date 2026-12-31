import type { Migration } from '../migrations';

/**
 * Social: reporte de métricas por email cada semana o cada mes, como los
 * reportes programados de Hootsuite.
 *
 * social_report_schedules: `workspace_id` es el workspace; `recipients` es un
 * JSON con ids de personas del workspace; cada una recibe los números de las
 * cuentas que ve al momento del envío. `next_run_at` en UTC; `claimed_until`
 * reclama la fila (compare-and-set) para que dos corridas del cron no manden
 * dos veces.
 *
 * Idempotente: IF NOT EXISTS en la tabla y los índices.
 */
export default {
  id: '20261223_1334_social_report_schedules',
  up: async (c) => {
    await c.execute(
      `CREATE TABLE IF NOT EXISTS social_report_schedules (
         id TEXT PRIMARY KEY,
         workspace_id TEXT NOT NULL,
         created_by TEXT NOT NULL,
         frequency TEXT NOT NULL CHECK (frequency IN ('weekly', 'monthly')),
         hour INTEGER NOT NULL DEFAULT 8,
         weekday INTEGER NOT NULL DEFAULT 1,
         monthday INTEGER NOT NULL DEFAULT 1,
         timezone TEXT NOT NULL DEFAULT 'UTC',
         recipients TEXT NOT NULL DEFAULT '[]',
         next_run_at TEXT NOT NULL,
         claimed_until TEXT,
         last_sent_at TEXT,
         last_error TEXT,
         created_at TEXT NOT NULL
       )`,
    );
    await c.execute('CREATE INDEX IF NOT EXISTS idx_social_report_schedules_due ON social_report_schedules(next_run_at)');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_social_report_schedules_ws ON social_report_schedules(workspace_id)');
  },
} satisfies Migration;
