import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Lines e Inbox: las ediciones anteriores de un mensaje de WhatsApp (lib/wa-edit-history.ts). `edit_history` (JSON,
 * solo se agrega) en los mensajes de las dos apps, y `edited_at` en los de Inbox (la hora de la última edición; una
 * más vieja que llega tarde no la pisa, como en Lines). Columnas nullable sin valor por defecto: los mensajes que ya
 * existen quedan sin versiones guardadas. Idempotente.
 */
export default {
  id: '20261228_1855_wa_edit_history',
  up: async (c: Client) => {
    for (const sql of [
      'ALTER TABLE groups_messages ADD COLUMN edit_history TEXT',
      'ALTER TABLE inbox_messages ADD COLUMN edit_history TEXT',
      'ALTER TABLE inbox_messages ADD COLUMN edited_at TEXT',
    ]) {
      try {
        await c.execute(sql);
      } catch (err) {
        if (!/duplicate column/i.test(String(err))) throw err;
      }
    }
  },
} satisfies Migration;
