import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Send: el email de "alguien está leyendo" que no salió y se puede reintentar (Resend no contestó, sin red, 429, 5xx)
 * queda en la visita (send_visits.alert_email_retry, JSON de lib/email-retry.ts: desde cuándo y a quiénes falta) y el
 * cron de cada minuto manda solo el email, sin repetir el aviso en la campana. Índice parcial: el cron solo mira las
 * pendientes.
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
  id: '20261130_0400_send_reading_email_retry',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE send_visits ADD COLUMN alert_email_retry TEXT');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_send_visits_alert_email_retry ON send_visits(alert_email_retry) WHERE alert_email_retry IS NOT NULL');
  },
} satisfies Migration;
