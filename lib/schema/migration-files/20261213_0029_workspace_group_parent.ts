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
 * Equipos anidados (como HubSpot): workspace_groups.parent_id apunta al equipo
 * padre del mismo workspace (NULL = de primer nivel). El CRM lo usa para la
 * visibilidad "del equipo": quien está en un equipo ve también lo de sus
 * subequipos (lib/crm-team-tree.ts). Idempotente.
 */
export default {
  id: '20261213_0029_workspace_group_parent',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE workspace_groups ADD COLUMN parent_id TEXT');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_workspace_groups_parent ON workspace_groups(workspace_id, parent_id)');
  },
} satisfies Migration;
