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
 * Plantillas de issue con sub-issues (como en Linear): al crear un issue con
 * la plantilla se crean también sus sub-issues, cada uno con título,
 * descripción, prioridad, asignado y estimación propios.
 *
 * - track_issue_templates.sub_issues: JSON con la lista ('[]' = sin sub-issues).
 */
export default {
  id: '20261219_2343_track_template_sub_issues',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE track_issue_templates ADD COLUMN sub_issues TEXT NOT NULL DEFAULT '[]'");
  },
} satisfies Migration;
