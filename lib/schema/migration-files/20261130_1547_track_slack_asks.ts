import type { Migration } from '../migrations';

/**
 * Track: pedidos desde Slack (como Linear Asks, lib/track-slack-asks.ts).
 *
 * - track_slack_ask_channels: un canal de Slack que recibe pedidos para un
 *   team. Lo configura el dueño del team (o un admin del workspace). Uno por
 *   canal y workspace (índice único): un canal no manda pedidos a dos teams.
 *   `emoji` es la reacción que crea el pedido (sin los dos puntos; NULL = solo
 *   el atajo de mensaje) y `template_id` una plantilla del team cuyos campos
 *   se piden en el modal de Slack.
 * - track_slack_asks: cada pedido, reclamado por mensaje (workspace, canal y
 *   ts del mensaje, índice único) antes de crear el issue: dos reacciones o
 *   dos envíos del mismo mensaje crean un solo issue. Guarda el hilo donde se
 *   avisan los cambios de estado, el team al que entró y quién lo pidió (su
 *   cuenta de Slack y el nombre que dio Slack; la persona de zerosoft solo si
 *   se la pudo verificar).
 *
 * Idempotente: IF NOT EXISTS.
 */
export default {
  id: '20261130_1547_track_slack_asks',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS track_slack_ask_channels (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        channel_name TEXT NOT NULL DEFAULT '',
        emoji TEXT,
        template_id TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
    await c.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_track_slack_ask_channels_channel ON track_slack_ask_channels(workspace_id, channel_id)');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_track_slack_ask_channels_project ON track_slack_ask_channels(project_id)');
    await c.execute(`
      CREATE TABLE IF NOT EXISTS track_slack_asks (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        message_ts TEXT NOT NULL,
        thread_ts TEXT NOT NULL,
        project_id TEXT NOT NULL,
        issue_id TEXT,
        requester_slack_id TEXT NOT NULL DEFAULT '',
        requester_name TEXT NOT NULL DEFAULT '',
        requester_user_id TEXT,
        via TEXT NOT NULL DEFAULT 'shortcut',
        status TEXT NOT NULL DEFAULT 'processing',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
    await c.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_track_slack_asks_message ON track_slack_asks(workspace_id, channel_id, message_ts)');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_track_slack_asks_issue ON track_slack_asks(issue_id)');
  },
} satisfies Migration;
