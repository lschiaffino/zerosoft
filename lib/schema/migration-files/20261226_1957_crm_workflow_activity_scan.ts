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
 * CRM workflows: criterios de actividad ("sin llamadas en los últimos 30
 * días") que se cumplen con el paso del tiempo, sin que el registro cambie.
 * El cron de cada hora revisa los registros de esos workflows por tandas
 * (lib/crm-workflows.ts recheckActivityCriteria):
 * - activity_scan_at: cuándo arrancó la última pasada (claim: una por hora).
 * - activity_scan_cursor: por dónde sigue la próxima ('' = desde el principio).
 * Solo agrega columnas. Idempotente y segura en paralelo (addColumn).
 */
export default {
  id: '20261226_1957_crm_workflow_activity_scan',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE crm_workflows ADD COLUMN activity_scan_at TEXT');
    await addColumn(c, "ALTER TABLE crm_workflows ADD COLUMN activity_scan_cursor TEXT NOT NULL DEFAULT ''");
  },
} satisfies Migration;
