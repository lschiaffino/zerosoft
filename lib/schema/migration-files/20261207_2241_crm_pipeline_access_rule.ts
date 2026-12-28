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
 * CRM: "limitar el pipeline a algunas personas o equipos"
 * (lib/crm-pipeline-rules.ts → accessRuleOf), como el acceso a pipelines de
 * HubSpot. '' (todos lo ven) o un JSON {people, teams}. Idempotente (addColumn).
 */
export default {
  id: '20261207_2241_crm_pipeline_access_rule',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE crm_pipelines ADD COLUMN access_rule TEXT NOT NULL DEFAULT ''");
  },
} satisfies Migration;
