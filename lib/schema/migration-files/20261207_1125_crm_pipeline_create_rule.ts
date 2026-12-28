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
 * CRM: "limitar la creación de deals a etapas elegidas" (lib/crm-pipeline-rules.ts),
 * como la regla de pipeline de HubSpot. '' (cualquier etapa) o un JSON con los
 * ids de las etapas donde se puede crear. Idempotente (addColumn).
 */
export default {
  id: '20261207_1125_crm_pipeline_create_rule',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE crm_pipelines ADD COLUMN create_rule TEXT NOT NULL DEFAULT ''");
  },
} satisfies Migration;
