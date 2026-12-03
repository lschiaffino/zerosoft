import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Invitaciones hechas por una capacidad delegada (`<app>.invite`, docs/permissions-model.md), no por el rol:
 * al aceptarlas se vuelve a mirar que quien invitó todavía pueda hacerlas. Las de siempre quedan en 0.
 *
 * Idempotente y tolera correr en paralelo: columna con addColumn.
 */
async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

export default {
  id: '20261130_0001_invite_delegated',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE team_invites ADD COLUMN delegated INTEGER NOT NULL DEFAULT 0');
  },
} satisfies Migration;
