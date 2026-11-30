import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Lines, Notes y Docs: el email de un aviso que no salió y se puede reintentar (Resend no contestó, sin red, 429,
 * 5xx) queda pendiente en la fila del aviso (email_retry, JSON de lib/email-retry.ts) y el cron lo intenta de nuevo
 * sin repetir el aviso en la app. Recordatorios de tareas de Lines (groups_tasks), vencimientos de SLA
 * (groups_tickets: a quiénes falta), recordatorios de notas (note_reminders) y de Docs (docs_reminders) y
 * verificaciones vencidas de Docs (docs_pages.verify_email_retry). En la cola de emails de Talk
 * (talk_email_queue.email_retry), cuántas veces falló y cuándo toca el próximo intento. Índices parciales: el cron solo
 * mira las pendientes.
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
  id: '20261130_0320_lines_docs_email_retry',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE groups_tasks ADD COLUMN email_retry TEXT');
    await addColumn(c, 'ALTER TABLE groups_tickets ADD COLUMN email_retry TEXT');
    await addColumn(c, 'ALTER TABLE note_reminders ADD COLUMN email_retry TEXT');
    await addColumn(c, 'ALTER TABLE docs_reminders ADD COLUMN email_retry TEXT');
    await addColumn(c, 'ALTER TABLE docs_pages ADD COLUMN verify_email_retry TEXT');
    await addColumn(c, 'ALTER TABLE talk_email_queue ADD COLUMN email_retry TEXT');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_groups_tasks_email_retry ON groups_tasks(email_retry) WHERE email_retry IS NOT NULL');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_groups_tickets_email_retry ON groups_tickets(email_retry) WHERE email_retry IS NOT NULL');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_note_reminders_email_retry ON note_reminders(email_retry) WHERE email_retry IS NOT NULL');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_docs_reminders_email_retry ON docs_reminders(email_retry) WHERE email_retry IS NOT NULL');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_docs_pages_verify_email_retry ON docs_pages(verify_email_retry) WHERE verify_email_retry IS NOT NULL');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_talk_email_queue_email_retry ON talk_email_queue(email_retry) WHERE email_retry IS NOT NULL');
  },
} satisfies Migration;
