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
 * CRM: reglas de pipeline (lib/crm-pipeline-rules.ts), como "Restrict skipping
 * stages" y "Restrict moving backwards" de HubSpot. Cada columna vale '' (sin
 * regla), 'all' (todas las etapas) o un JSON con los ids de las etapas
 * elegidas. Idempotente (addColumn).
 */
export default {
  id: '20261207_0512_crm_pipeline_rules',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE crm_pipelines ADD COLUMN skip_rule TEXT NOT NULL DEFAULT ''");
    await addColumn(c, "ALTER TABLE crm_pipelines ADD COLUMN back_rule TEXT NOT NULL DEFAULT ''");
  },
} satisfies Migration;
