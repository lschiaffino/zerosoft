import type { Migration } from '../migrations';

/**
 * Cuándo la libreta de WhatsApp (wa_contacts) aprendió un par lid ↔ teléfono nuevo, por app y por dueño (Lines: el
 * workspace; Inbox: la persona). Va en la versión de lo interno (lib/internal-contacts.ts internalVersion): un lid
 * que se une a un teléfono interno cambia qué chats son internos, y las listas que responden 304 y las cachés de
 * los reportes lo tienen que ver.
 */
export default {
  id: '20261128_2100_wa_lid_stamps',
  async up(client) {
    await client.execute('CREATE TABLE IF NOT EXISTS wa_lid_stamps (app TEXT NOT NULL, scope TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (app, scope))');
  },
} satisfies Migration;
