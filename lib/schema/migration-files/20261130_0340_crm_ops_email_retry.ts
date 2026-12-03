import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * CRM, Hiring y Status: el email de un aviso que no salió y se puede reintentar (Resend no contestó, sin red, 429,
 * 5xx) queda pendiente en la fila del aviso y el cron lo intenta de nuevo sin repetir el aviso en la app.
 * Recordatorios de tareas del CRM (crm_activities.reminder_email_retry) y de scorecards de Hiring
 * (hiring_evaluators.email_retry), JSON de lib/email-retry.ts; alertas de incidentes de Status
 * (status_incidents.notify_retry, JSON de lib/status/notify.ts); el aviso de la lista de espera guarda cuándo falló por
 * primera vez (app_waitlist.notify_failed_at), para reintentar hasta un día. Índices parciales: el cron solo mira las
 * pendientes.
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
  id: '20261130_0340_crm_ops_email_retry',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE crm_activities ADD COLUMN reminder_email_retry TEXT');
    await addColumn(c, 'ALTER TABLE hiring_evaluators ADD COLUMN email_retry TEXT');
    await addColumn(c, 'ALTER TABLE status_incidents ADD COLUMN notify_retry TEXT');
    await addColumn(c, 'ALTER TABLE app_waitlist ADD COLUMN notify_failed_at TEXT');
    await c.execute(
      'CREATE INDEX IF NOT EXISTS idx_crm_activities_reminder_email_retry ON crm_activities(reminder_email_retry) WHERE reminder_email_retry IS NOT NULL',
    );
    await c.execute('CREATE INDEX IF NOT EXISTS idx_hiring_evaluators_email_retry ON hiring_evaluators(email_retry) WHERE email_retry IS NOT NULL');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_status_incidents_notify_retry ON status_incidents(notify_retry) WHERE notify_retry IS NOT NULL');
  },
} satisfies Migration;
