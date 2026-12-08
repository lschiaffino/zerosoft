import type { Migration } from '../migrations';

/**
 * Track: suscribirse a una vista guardada, como en Linear. Cada fila dice que
 * la persona quiere un aviso en su bandeja cuando un issue entra a la vista
 * (lib/track-view-subscriptions.ts).
 *
 * - view_kind: 'team' (track_issue_views, vistas de un team) o 'list'
 *   (track_list_views: Issues, My issues, la pestaña Issues de un project).
 * - scope_team_id: la clave de Track del workspace desde el que se suscribió
 *   (user.team.id: solo equipos de antes de 128; NULL en los workspaces nuevos,
 *   donde Track cuelga del id del owner).
 * - owner_id: el owner de ese workspace (user.id de la sesión): con
 *   scope_team_id NULL, los projects son los de ese owner.
 * - workspace_id: la ficha del workspace (user.workspace.id), con la que se
 *   comparten las vistas de las listas (track_list_views.workspace_id).
 * La vista se evalúa como la ve esa persona en ese workspace, igual que la lista.
 *
 * Idempotente: CREATE ... IF NOT EXISTS.
 */
export default {
  id: '20261208_1611_track_view_subscriptions',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS track_view_subscriptions (
      view_kind TEXT NOT NULL,
      view_id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      scope_team_id TEXT,
      owner_id TEXT,
      workspace_id TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (view_kind, view_id, user_id)
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_track_view_subs_scope ON track_view_subscriptions(scope_team_id)');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_track_view_subs_owner ON track_view_subscriptions(owner_id)');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_track_view_subs_user ON track_view_subscriptions(user_id)');
  },
} satisfies Migration;
