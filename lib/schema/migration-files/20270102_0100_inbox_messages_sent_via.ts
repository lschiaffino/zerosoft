import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Desde dónde salió un mensaje propio de Inbox (lib/send-origin.ts): app, api, mcp, assistant, scheduled, phone o
 * device, y con qué credencial (id de la API key o "grant:<id>"). Lo leen los webhooks de "enviado"
 * (lib/inbox/webhooks.ts) para avisar una sola vez aunque el eco del teléfono llegue antes, y para que un bot
 * reconozca lo que mandó él. '' en lo de antes y en lo que entra.
 */
export default {
  id: '20270102_0100_inbox_messages_sent_via',
  up: async (c: Client) => {
    for (const sql of [
      "ALTER TABLE inbox_messages ADD COLUMN sent_via TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE inbox_messages ADD COLUMN sent_key TEXT NOT NULL DEFAULT ''",
    ]) {
      try {
        await c.execute(sql);
      } catch (err) {
        if (!/duplicate column/i.test(String(err))) throw err;
      }
    }
  },
} satisfies Migration;
