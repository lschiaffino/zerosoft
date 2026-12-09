import type { Migration } from '../migrations';

/**
 * Track: una vista guardada puede publicar en un canal de Slack cuando entra un
 * issue nuevo a la vista (como Linear). Un canal por vista
 * (lib/track-view-slack-channels.ts).
 *
 * - view_kind / view_id: la vista ('team': track_issue_views; 'list':
 *   track_list_views).
 * - workspace_id: el workspace de Track (team_id ?? owner_id), el mismo de
 *   track_slack: la instalación de Slack que publica.
 * - scope_team_id / owner_id: el workspace como lo usa la lista (igual que
 *   track_view_subscriptions); la vista se evalúa como la ve su dueño ahí.
 * - channel_id / channel_name: el canal (el nombre sale de Slack al guardarlo).
 * - set_by: quien lo eligió (el dueño de la vista o un admin).
 * - locale: el idioma de quien lo eligió (en, es, pt): el del mensaje.
 *
 * Idempotente: CREATE ... IF NOT EXISTS.
 */
export default {
  id: '20261209_0640_track_view_slack_channels',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS track_view_slack_channels (
      view_kind TEXT NOT NULL,
      view_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      scope_team_id TEXT,
      owner_id TEXT,
      channel_id TEXT NOT NULL,
      channel_name TEXT NOT NULL DEFAULT '',
      set_by TEXT,
      locale TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (view_kind, view_id)
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_track_view_slack_channels_ws ON track_view_slack_channels(workspace_id)');
  },
} satisfies Migration;
