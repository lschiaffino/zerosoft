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
 * Flow: corrida en seco ("Dry run"), como la prueba de los Loops de Linear.
 *
 * - flow_runs.dry_run: 1 = la corrida muestra qué haría cada acción sin
 *   ejecutarla (lib/flow-engine). La lista de corridas la marca y sus salidas
 *   no se usan como datos de ejemplo.
 *
 * Idempotente: addColumn.
 */
export default {
  id: '20261211_0310_flow_runs_dry_run',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE flow_runs ADD COLUMN dry_run INTEGER NOT NULL DEFAULT 0');
  },
} satisfies Migration;
