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
 * CRM: "limitar quién edita deals en estas etapas" (lib/crm-pipeline-rules.ts),
 * como los permisos de edición por etapa de HubSpot. '' (sin regla) o un JSON
 * {stageIds, people}. Idempotente (addColumn).
 */
export default {
  id: '20261207_1133_crm_pipeline_edit_rule',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE crm_pipelines ADD COLUMN edit_rule TEXT NOT NULL DEFAULT ''");
  },
} satisfies Migration;
