import type { Migration } from '../migrations';

/**
 * Track: un project (track_plans) puede tener un canal de Slack, creado desde
 * Track con el nombre del project o elegido entre los que ya existen, y sus
 * updates se publican ahí (como Linear). Un canal por project
 * (lib/track-plan-slack.ts).
 *
 * - workspace_id: el workspace de Track del project (team_id ?? owner_id), el
 *   mismo de track_slack: la instalación de Slack que publica.
 * - channel_id / channel_name: el canal (el nombre sale de Slack).
 * - created_here: 1 si Track creó el canal.
 * - set_by: quien lo vinculó.
 * - locale: el idioma de quien lo vinculó (en, es, pt): el de los mensajes.
 *
 * Idempotente: CREATE ... IF NOT EXISTS.
 */
export default {
  id: '20261214_0918_track_plan_slack_channels',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS track_plan_slack_channels (
      plan_id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      channel_name TEXT NOT NULL DEFAULT '',
      created_here INTEGER NOT NULL DEFAULT 0,
      set_by TEXT,
      locale TEXT,
      created_at TEXT NOT NULL
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_track_plan_slack_channels_ws ON track_plan_slack_channels(workspace_id)');
  },
} satisfies Migration;
