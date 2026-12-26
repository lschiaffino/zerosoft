import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

async function addColumn(client: Client, sql: string): Promise<void> {
  try {
    await client.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

/**
 * Lines e Inbox: la última reacción del chat, para la fila de la lista como WhatsApp ("Reaccionaste con 👍 a …").
 * JSON de lib/wa-reaction-preview.ts; NULL = ninguna. Va aparte de la vista previa guardada, que no cambia.
 *
 * Cambiarla cambia la fila de la lista: avisa en vivo (wa_live_events) como los otros cambios de la fila
 * (lib/schema/wa-live-triggers.ts), con un trigger propio por tabla.
 *
 * OJO: un trigger vive con su tabla. Una migración que reconstruya inbox_threads o groups_chats tiene que recrearlos.
 * No toca filas existentes. Idempotente: addColumn tolera la columna repetida; IF NOT EXISTS en los triggers.
 */
export const LAST_REACTION_TRIGGERS: Array<[string, string]> = [
  [
    'inbox_last_reaction_live',
    `AFTER UPDATE OF last_reaction ON inbox_threads WHEN OLD.last_reaction IS NOT NEW.last_reaction
     BEGIN INSERT INTO wa_live_events (app, scope_id, chat_id) VALUES ('inbox', NEW.owner_id, NEW.id); END`,
  ],
  [
    'lines_last_reaction_live',
    `AFTER UPDATE OF last_reaction ON groups_chats WHEN OLD.last_reaction IS NOT NEW.last_reaction
     BEGIN INSERT INTO wa_live_events (app, scope_id, chat_id, number_id) VALUES ('lines', NEW.user_id, NEW.id, NEW.number_id); END`,
  ],
];

export default {
  id: '20261226_2010_wa_last_reaction',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE groups_chats ADD COLUMN last_reaction TEXT');
    await addColumn(c, 'ALTER TABLE inbox_threads ADD COLUMN last_reaction TEXT');
    for (const [name, body] of LAST_REACTION_TRIGGERS) await c.execute(`CREATE TRIGGER IF NOT EXISTS ${name} ${body}`);
  },
} satisfies Migration;
