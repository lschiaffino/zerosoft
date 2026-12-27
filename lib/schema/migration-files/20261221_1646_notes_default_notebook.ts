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
 * Notes: libreta por defecto de cada persona (note_prefs.default_notebook_id).
 * Ahí caen las notas nuevas sin libreta abierta, los recortes y las notas por
 * email sin @libreta (lib/notes-prefs.ts). NULL = sin libreta, como hasta ahora.
 *
 * Idempotente: addColumn.
 */
export default {
  id: '20261221_1646_notes_default_notebook',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE note_prefs ADD COLUMN default_notebook_id TEXT');
  },
} satisfies Migration;
