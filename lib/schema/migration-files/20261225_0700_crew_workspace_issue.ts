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
 * Crew: un workspace que arranca desde un issue. `gh_issue` es el número del issue de GitHub del repo (el PR lleva
 * `Fixes #n`); `seed_prompt` es el pedido armado desde el issue (de GitHub o de Track) hasta que la persona lo manda a
 * la terminal del agente, y ahí se vacía. Dos escrituras como mucho: al crear y al mandarlo. Idempotente.
 */
export default {
  id: '20261225_0700_crew_workspace_issue',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE crew_workspaces ADD COLUMN gh_issue INTEGER');
    await addColumn(c, "ALTER TABLE crew_workspaces ADD COLUMN seed_prompt TEXT NOT NULL DEFAULT ''");
  },
} satisfies Migration;
