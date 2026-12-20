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
 * Un archivo (foto, video o documento) en una respuesta rápida de Lines (groups_quick_replies) y en un snippet de
 * Inbox (inbox_snippets), como las respuestas rápidas de WhatsApp Business. `media_url` es la URL de /api/files;
 * vacía, sin archivo. Aditiva e idempotente.
 */
export default {
  id: '20261219_1203_saved_reply_media',
  up: async (c) => {
    for (const table of ['groups_quick_replies', 'inbox_snippets']) {
      await addColumn(c, `ALTER TABLE ${table} ADD COLUMN media_url TEXT NOT NULL DEFAULT ''`);
      await addColumn(c, `ALTER TABLE ${table} ADD COLUMN media_name TEXT NOT NULL DEFAULT ''`);
      await addColumn(c, `ALTER TABLE ${table} ADD COLUMN media_type TEXT NOT NULL DEFAULT ''`);
      await addColumn(c, `ALTER TABLE ${table} ADD COLUMN media_size INTEGER NOT NULL DEFAULT 0`);
    }
  },
} satisfies Migration;
