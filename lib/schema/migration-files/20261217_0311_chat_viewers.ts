import type { Migration } from '../migrations';

/**
 * Lines e Inbox: quién más tiene abierto un chat compartido y si está escribiendo una respuesta (lib/chat-viewers.ts),
 * como la detección de colisiones de Front o Missive. Una fila por chat y por persona, que vence sola si no llega otro
 * latido. `scope` dice de qué app es el chat (`lines:<ws>:<clave>` o `inbox:<hilo>`).
 *
 * Idempotente y tolera correr en paralelo: IF NOT EXISTS.
 */
export default {
  id: '20261217_0311_chat_viewers',
  up: async (c) => {
    await c.execute(
      `CREATE TABLE IF NOT EXISTS chat_viewers (
        scope TEXT NOT NULL,
        user_id TEXT NOT NULL,
        typing INTEGER NOT NULL DEFAULT 0,
        expires_at TEXT NOT NULL,
        PRIMARY KEY (scope, user_id)
      )`,
    );
    await c.execute('CREATE INDEX IF NOT EXISTS chat_viewers_expires ON chat_viewers (expires_at)');
  },
} satisfies Migration;
