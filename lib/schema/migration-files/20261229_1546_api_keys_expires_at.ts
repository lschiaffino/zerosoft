import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * API keys con vencimiento: las que se crean desde la tarjeta del asistente vencen (90 días por defecto). Una columna
 * nullable, sin valor por defecto: las keys que ya existen quedan sin vencimiento, como hasta ahora. Idempotente.
 */
export default {
  id: '20261229_1546_api_keys_expires_at',
  up: async (c: Client) => {
    try {
      await c.execute('ALTER TABLE api_keys ADD COLUMN expires_at TEXT');
    } catch (err) {
      if (!/duplicate column/i.test(String(err))) throw err;
    }
  },
} satisfies Migration;
