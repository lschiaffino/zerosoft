import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Inbox y Lines: salud del archivado con WhatsApp (lib/wa-archive-health.ts).
 * - `last_archive_event_at`: cuándo llegó el último aviso de archivado del teléfono, con una hora de resolución (se
 *   escribe como mucho una vez por hora por línea).
 * - `archive_health`: lo que vio el chequeo de cada hora ('' = bien; 'missing_key', 'sync_failed', 'push_failing',
 *   'no_events'). Se escribe solo cuando cambia; la bandeja lo avisa arriba de la lista.
 */
async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

export default {
  id: '20261228_1833_wa_archive_health',
  up: async (c) => {
    for (const table of ['inbox_accounts', 'groups_numbers']) {
      await addColumn(c, `ALTER TABLE ${table} ADD COLUMN last_archive_event_at TEXT`);
      await addColumn(c, `ALTER TABLE ${table} ADD COLUMN archive_health TEXT NOT NULL DEFAULT ''`);
    }
  },
} satisfies Migration;
