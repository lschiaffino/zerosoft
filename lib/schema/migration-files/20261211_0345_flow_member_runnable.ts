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
 * Flow: flows que los miembros que no son admins pueden correr desde Track
 * (⌘K › Run flow… sobre issues elegidos), como los Loops de Linear que un
 * admin deja usar a todo el equipo.
 *
 * - flow_flows.member_runnable: 1 = lo marcó un admin en los ajustes del flow.
 *
 * Idempotente: addColumn.
 */
export default {
  id: '20261211_0345_flow_member_runnable',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE flow_flows ADD COLUMN member_runnable INTEGER NOT NULL DEFAULT 0');
  },
} satisfies Migration;
