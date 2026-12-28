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
 * Pulse: excluir gente interna en los insights nuevos por defecto, como en
 * PostHog ("Enable this filter on all new insights").
 *
 * - analytics_projects.internal_default: 1 = un insight nuevo arranca con
 *   excludeInternal prendido. No cambia los insights guardados.
 *
 * Idempotente: addColumn.
 */
export default {
  id: '20261210_1339_pulse_internal_default',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE analytics_projects ADD COLUMN internal_default INTEGER NOT NULL DEFAULT 0');
  },
} satisfies Migration;
