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
 * Books: asientos manuales con fecha de reversa automática (como "Auto
 * reversing date" de Xero). `auto_reverse_on` queda escrita al crear el
 * asiento; el cron la usa para postear la reversa ese día. El trigger de
 * inmutabilidad solo mira date, number, source_type, source_id y
 * reversal_of, así que la columna nueva no lo toca. Idempotente.
 */
export default {
  id: '20261129_1215_books_auto_reverse',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE books_journals ADD COLUMN auto_reverse_on TEXT');
    await c.execute(
      'CREATE INDEX IF NOT EXISTS idx_books_journals_auto_reverse ON books_journals (auto_reverse_on) WHERE auto_reverse_on IS NOT NULL AND reversed_by IS NULL',
    );
  },
} satisfies Migration;
