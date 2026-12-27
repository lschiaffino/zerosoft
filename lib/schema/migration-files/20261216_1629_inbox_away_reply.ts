import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Inbox: respuesta automática de ausencia de una cuenta de correo (lib/inbox/away.ts).
 *
 * - `inbox_accounts`: `away_on` (1 = prendida), `away_text` (lo que se contesta), `away_from` y `away_until` (ISO,
 *   desde y hasta cuándo; NULL = sin límite) y `away_since` (ISO, cuándo se guardó: solo se contestan los correos que
 *   llegan después).
 * - `inbox_threads.away_msg`: el último mensaje recibido que ya se miró (la traba para que dos corridas del cron no
 *   contesten dos veces).
 * - `inbox_away_replies`: a quién se le contestó y cuándo (una vez por persona cada 4 días, como Gmail).
 *
 * Idempotente y tolera correr en paralelo: columnas con addColumn y tabla con IF NOT EXISTS.
 */
async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

export default {
  id: '20261216_1629_inbox_away_reply',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE inbox_accounts ADD COLUMN away_on INTEGER NOT NULL DEFAULT 0');
    await addColumn(c, "ALTER TABLE inbox_accounts ADD COLUMN away_text TEXT NOT NULL DEFAULT ''");
    await addColumn(c, 'ALTER TABLE inbox_accounts ADD COLUMN away_from TEXT');
    await addColumn(c, 'ALTER TABLE inbox_accounts ADD COLUMN away_until TEXT');
    await addColumn(c, 'ALTER TABLE inbox_accounts ADD COLUMN away_since TEXT');
    await addColumn(c, 'ALTER TABLE inbox_threads ADD COLUMN away_msg TEXT');
    await c.execute(
      'CREATE TABLE IF NOT EXISTS inbox_away_replies (account_id TEXT NOT NULL, address TEXT NOT NULL, sent_at TEXT NOT NULL, PRIMARY KEY (account_id, address))',
    );
  },
} satisfies Migration;
