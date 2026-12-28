import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Cuentas suspendidas por el staff (lib/account-suspension.ts).
 *
 * - `users.suspended_at`: ISO de cuándo se suspendió (NULL = activa). Una cuenta suspendida no entra por ningún
 *   método, sus sesiones, API keys y conexiones dejan de valer y sus páginas públicas no se sirven.
 * - `users.suspended_reason`: nota interna del staff (nunca se le muestra a nadie más).
 *
 * Idempotente y tolera correr en paralelo (addColumn).
 */
async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

export default {
  id: '20261217_0407_account_suspension',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE users ADD COLUMN suspended_at TEXT');
    await addColumn(c, 'ALTER TABLE users ADD COLUMN suspended_reason TEXT');
  },
} satisfies Migration;
