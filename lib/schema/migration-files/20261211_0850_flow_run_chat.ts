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
 * Flow: seguir una corrida como un chat con su agente (como los Loops de
 * Linear), desde la lista de corridas del flow o desde el issue de Track
 * donde se disparó.
 *
 * - flow_run_messages: los mensajes de seguimiento de una corrida (lo que
 *   escribió la persona y lo que respondió el agente), en orden.
 * - flow_runs.issue_id: el issue de Track de los datos del trigger (corridas
 *   desde ⌘K › Run flow… o por un evento de issue), para listarlas en el issue.
 *
 * Idempotente: IF NOT EXISTS y addColumn.
 */
export default {
  id: '20261211_0850_flow_run_chat',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS flow_run_messages (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES flow_runs(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL,
      author_id TEXT,
      role TEXT NOT NULL CHECK (role IN ('person', 'agent')),
      text TEXT NOT NULL,
      meta TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_flow_run_messages_run ON flow_run_messages(run_id, created_at)');
    await addColumn(c, 'ALTER TABLE flow_runs ADD COLUMN issue_id TEXT');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_flow_runs_issue ON flow_runs(user_id, issue_id, created_at DESC)');
  },
} satisfies Migration;
