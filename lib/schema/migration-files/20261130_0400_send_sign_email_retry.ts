import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Send y Sign: emails que no salieron y se reintentan.
 * - Send: el email de "alguien está leyendo" que no salió y se puede reintentar (Resend no contestó, sin red, 429,
 *   5xx) queda en la visita (send_visits.alert_email_retry, JSON de lib/email-retry.ts: desde cuándo y a quiénes
 *   falta) y el cron de cada minuto manda solo el email, sin repetir el aviso en la campana.
 * - Sign: una invitación que no salió marca cuándo falló por primera vez (sign_recipients.invite_failed_at); el cron
 *   reintenta solo esas, de la más vieja a la más nueva.
 * Índices parciales: los crons solo miran las pendientes.
 *
 * Idempotente y tolera correr en paralelo: columnas con addColumn, índices IF NOT EXISTS.
 */
async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

export default {
  id: '20261130_0400_send_sign_email_retry',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE send_visits ADD COLUMN alert_email_retry TEXT');
    await addColumn(c, 'ALTER TABLE sign_recipients ADD COLUMN invite_failed_at TEXT');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_send_visits_alert_email_retry ON send_visits(alert_email_retry) WHERE alert_email_retry IS NOT NULL');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_sign_recipients_invite_failed ON sign_recipients(invite_failed_at) WHERE invite_failed_at IS NOT NULL');
  },
} satisfies Migration;
