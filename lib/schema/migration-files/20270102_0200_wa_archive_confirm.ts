import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Inbox y Lines: ¿el teléfono tomó el archivado que mandamos? (lib/wa-archive-sync.ts, verifyArchivePushes)
 * - `confirmed_at`: cuándo llegó del teléfono el mismo estado que pedimos (el "ya está así" después del envío).
 * - `verify_step`: cuántas veces se volvió a mandar con otra forma porque no llegó la confirmación (0, 1, 2).
 */
async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

export default {
  id: '20270102_0200_wa_archive_confirm',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE wa_archive_push ADD COLUMN confirmed_at TEXT');
    await addColumn(c, 'ALTER TABLE wa_archive_push ADD COLUMN verify_step INTEGER NOT NULL DEFAULT 0');
  },
} satisfies Migration;
