import type { Migration } from '../migrations';

/**
 * Lines e Inbox: exportaciones programadas (lib/chat-exports.ts). Un CSV que sale por mail cada día, semana o mes.
 * - app: 'lines' (scope_id = el workspace) o 'inbox' (scope_id = la persona).
 * - recipients: JSON con ids de personas (Lines); en Inbox, vacío.
 * - next_run_at: el cron de cada minuto la reclama con compare-and-set sobre este valor, así sale una vez por turno.
 *
 * Idempotente: IF NOT EXISTS.
 */
export default {
  id: '20261223_1356_chat_scheduled_exports',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS chat_scheduled_exports (
        id TEXT PRIMARY KEY,
        app TEXT NOT NULL,
        scope_id TEXT NOT NULL,
        created_by TEXT NOT NULL,
        kind TEXT NOT NULL,
        freq TEXT NOT NULL,
        time TEXT NOT NULL,
        weekday INTEGER NOT NULL DEFAULT 1,
        day_of_month INTEGER NOT NULL DEFAULT 1,
        timezone TEXT NOT NULL DEFAULT 'UTC',
        recipients TEXT NOT NULL DEFAULT '[]',
        next_run_at TEXT,
        last_run_at TEXT,
        last_status TEXT NOT NULL DEFAULT '',
        last_rows INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_chat_scheduled_exports_scope ON chat_scheduled_exports(app, scope_id)');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_chat_scheduled_exports_due ON chat_scheduled_exports(next_run_at)');
  },
} satisfies Migration;
