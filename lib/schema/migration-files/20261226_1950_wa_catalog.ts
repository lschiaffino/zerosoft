import type { Migration } from '../migrations';

/**
 * Catálogo de productos para mandar en un chat, como el de WhatsApp Business (lib/wa-catalog.ts). `app`: 'groups'
 * (Lines: uno por workspace, owner_id = el workspace) o 'inbox' (Inbox: el de cada persona, owner_id = la persona).
 * `media_*`: la foto, guardada como el archivo de una respuesta rápida (lib/saved-reply-media.ts). Idempotente.
 */
export default {
  id: '20261226_1950_wa_catalog',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS wa_catalog_products (
      id TEXT PRIMARY KEY,
      app TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL,
      price TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      link TEXT NOT NULL DEFAULT '',
      media_url TEXT NOT NULL DEFAULT '',
      media_name TEXT NOT NULL DEFAULT '',
      media_type TEXT NOT NULL DEFAULT '',
      media_size INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_wa_catalog_owner ON wa_catalog_products (app, owner_id, name)');
  },
} satisfies Migration;
