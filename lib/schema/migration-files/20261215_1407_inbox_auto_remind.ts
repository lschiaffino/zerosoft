import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Inbox: recordatorios automáticos (lib/inbox/auto-remind.ts). `inbox_accounts.auto_remind_days`: a los cuántos días
 * recordar un correo mandado desde esa cuenta que pide respuesta si nadie contestó. 0 (por defecto) = apagado.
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
  id: '20261215_1407_inbox_auto_remind',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE inbox_accounts ADD COLUMN auto_remind_days INTEGER NOT NULL DEFAULT 0');
  },
} satisfies Migration;
