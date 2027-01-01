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
 * Lines e Inbox: mensajes temporales de WhatsApp. `expires_at` (ISO, UTC) es cuándo desaparece un mensaje que se
 * mandó o llegó con los mensajes temporales prendidos (contextInfo.expiration, o el temporizador del chat para lo
 * que sale de acá); el cron de cada minuto los borra (lib/wa-ephemeral.ts). NULL: no desaparece. Los índices son
 * parciales: solo entran los que vencen.
 *
 * Idempotente: addColumn e IF NOT EXISTS.
 */
export default {
  id: '20270101_2150_wa_message_expiry',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE groups_messages ADD COLUMN expires_at TEXT');
    await addColumn(c, 'ALTER TABLE inbox_messages ADD COLUMN expires_at TEXT');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_groups_messages_expires ON groups_messages(expires_at) WHERE expires_at IS NOT NULL');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_inbox_messages_expires ON inbox_messages(expires_at) WHERE expires_at IS NOT NULL');
  },
} satisfies Migration;
