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
 * Track: track_issue_due_notices, los avisos de vencimiento ya mandados
 * (lib/track-due-notices.ts). Una fila por issue, persona, clase ("due": vence
 * mañana u hoy; "overdue": vencido) y fecha: el INSERT OR IGNORE es el reclamo
 * del tick, y si la fecha cambia hay avisos nuevos para la nueva. El índice
 * parcial sobre due_date deja al tick leer solo los issues con fecha y
 * persona asignada. track_notify_prefs.due_notices: si la persona quiere
 * esos avisos (1 por defecto, como en Linear; Ajustes de Track › Avisos).
 *
 * Idempotente: IF NOT EXISTS y addColumn.
 */
export default {
  id: '20261221_0440_track_due_notices',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS track_issue_due_notices (
        issue_id TEXT NOT NULL REFERENCES track_issues(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        slot TEXT NOT NULL CHECK (slot IN ('due', 'overdue')),
        due_date TEXT NOT NULL,
        kind TEXT NOT NULL,
        sent_at TEXT NOT NULL,
        PRIMARY KEY (issue_id, user_id, slot, due_date)
      )
    `);
    await addColumn(c, 'ALTER TABLE track_notify_prefs ADD COLUMN due_notices INTEGER NOT NULL DEFAULT 1');
    await c.execute(
      'CREATE INDEX IF NOT EXISTS idx_track_issues_due_assigned ON track_issues(due_date) WHERE due_date IS NOT NULL AND assignee_id IS NOT NULL',
    );
  },
} satisfies Migration;
