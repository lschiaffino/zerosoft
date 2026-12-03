import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Send: el resumen de avisos (los que pasaron el tope por hora) cuyo email no le salió a alguien y se puede reintentar
 * queda en el link (send_links.alert_digest_retry, JSON de lib/email-retry.ts: desde cuándo, a quiénes falta, cuántos
 * avisos resume y de qué hora). El cron de cada minuto manda solo esos emails, sin repetir la campana ni a quienes ya
 * les salió. Índice parcial: el cron solo mira los pendientes.
 *
 * Idempotente y tolera correr en paralelo: columna con addColumn, índice IF NOT EXISTS.
 */
async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

export default {
  id: '20261130_1510_send_digest_email_retry',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE send_links ADD COLUMN alert_digest_retry TEXT');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_send_links_digest_retry ON send_links(alert_digest_retry) WHERE alert_digest_retry IS NOT NULL');
  },
} satisfies Migration;
