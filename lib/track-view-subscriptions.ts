/**
 * Track — suscribirse a una vista guardada, como en Linear: cuando un issue
 * empieza a cumplir la vista (al crearlo o al cambiarlo), cada persona
 * suscripta recibe un aviso en la bandeja de Track ("entró a la vista X").
 *
 * Vistas: las de un team (track_issue_views, kind 'team') y las de las demás
 * listas (track_list_views, kind 'list': Issues, My issues, la pestaña Issues
 * de un project). Cada suscripción guarda el workspace desde el que se hizo
 * (scope_team_id: la clave de Track, NULL en los workspaces nuevos; owner_id:
 * su owner; workspace_id: su ficha, con la que se comparten las vistas de las
 * listas) y la vista se evalúa como la ve esa persona ahí, con el mismo
 * WHERE que la lista (allIssuesWhere en lib/track-data): sus filtros, su
 * alcance (team, project, mis issues) y solo los teams que esa persona ve (un
 * team privado sin acceso no avisa).
 *
 * "Entrar" es cumplir la vista ahora y no antes del cambio: el estado anterior
 * se evalúa con el mismo WHERE sobre una fila armada con los valores de antes.
 * Un aviso sin leer del mismo tipo por el mismo issue no se repite, quien hizo
 * el cambio no recibe aviso, y un import masivo no avisa (lib/track-events).
 * Lo que cambia solo con el tiempo (una fecha relativa que vence) no avisa:
 * hace falta un cambio del issue, como en Linear.
 *
 * Slack: cada suscripción puede pedir el aviso también por DM de Slack
 * (columna slack, "También en Slack" en el menú de vistas). El aviso es el
 * mismo de la bandeja; lo manda el cron de DMs (lib/track-slack-dm), que al
 * mandarlo vuelve a mirar que la suscripción siga pidiendo Slack, el vínculo
 * confirmado y que la persona todavía vea el issue.
 */
import { getDb } from './db';
import type { TrackProjectRow } from './db';
import { allIssuesWhere, MY_ISSUES_TABS, type ListAllIssuesOptions, type MyIssuesTab, type TrackIssueWithStatus } from './track-data';
import { normalizeFilter } from './track-filter';
import { runAsTrackViewer } from './track-access';
import { createNotificationUnlessUnread } from './notifications';
import { localized } from './notification-copy';
import { ownerSpaceSql } from './workspace';

export type ViewKind = 'team' | 'list';
export const VIEW_KINDS: readonly ViewKind[] = ['team', 'list'];

/** Tipo del aviso en la bandeja (lib/notification-inbox-filter: motivo 'view'). */
export const VIEW_NOTIFICATION_TYPE = 'track_view';

export interface ViewDefinition {
  kind: ViewKind;
  /** Team de la vista (track_issue_views.project_id). */
  teamProjectId?: string | null;
  /** Lista de la vista (track_list_views.list_key): workspace-issues, mine:<tab>, plan:<id>. */
  listKey?: string | null;
  /** Lo que guarda la vista en `filters` (JSON o ya parseado). */
  filters: unknown;
}

function parseFilters(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Opciones de listAllIssues que dibujan la vista para `userId` (las mismas que
 * manda la lista al abrirla: lib/track-issue-list listQuery). null si la vista
 * no es de una lista conocida.
 */
export function viewListOptions(view: ViewDefinition, userId: string): ListAllIssuesOptions | null {
  const f = parseFilters(view.filters);
  const n = normalizeFilter(f);
  const opts: ListAllIssuesOptions = {
    filter: { match: n.match, rules: n.rules },
    ...(n.q.trim() ? { q: n.q } : {}),
    ...(f.subIssues === 'hide' ? { topLevel: true } : {}),
    ...(f.completed === 'week' || f.completed === 'none' ? { completed: f.completed } : {}),
  };
  if (view.kind === 'team') {
    if (!view.teamProjectId) return null;
    return { ...opts, projectId: view.teamProjectId };
  }
  const key = view.listKey ?? '';
  if (key === 'workspace-issues') return opts;
  if (key.startsWith('mine:')) {
    const tab = key.slice(5);
    return (MY_ISSUES_TABS as readonly string[]).includes(tab) ? { ...opts, mine: { userId, tab: tab as MyIssuesTab } } : null;
  }
  if (key.startsWith('plan:') && key.length > 5) return { ...opts, planId: key.slice(5) };
  return null;
}

// ---------- Suscripciones ----------

/**
 * Workspace desde el que se sigue la vista, como lo usa la lista de Track:
 * `teamId` es la clave de Track (user.team.id, null en los workspaces nuevos),
 * `ownerId` el owner del workspace (user.id de la sesión) y `workspaceId` su
 * ficha (user.workspace.id), con la que se comparten las vistas de las listas.
 */
export interface ViewScope {
  teamId: string | null;
  ownerId: string;
  workspaceId: string | null;
}

/**
 * Suscribirse (o actualizar el workspace de la suscripción). `slack` prende o
 * apaga el aviso por Slack de esta vista; sin `slack`, queda como estaba
 * (apagado en una suscripción nueva).
 */
export async function subscribeToView(kind: ViewKind, viewId: string, userId: string, scope: ViewScope, opts: { slack?: boolean } = {}): Promise<void> {
  const slack = opts.slack === undefined ? null : opts.slack ? 1 : 0;
  await getDb()
    .prepare(
      `INSERT INTO track_view_subscriptions (view_kind, view_id, user_id, scope_team_id, owner_id, workspace_id, created_at, slack) VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, 0))
       ON CONFLICT (view_kind, view_id, user_id) DO UPDATE SET
         scope_team_id = excluded.scope_team_id, owner_id = excluded.owner_id, workspace_id = excluded.workspace_id,
         slack = COALESCE(?, track_view_subscriptions.slack)`,
    )
    .run(kind, viewId, userId, scope.teamId, scope.ownerId, scope.workspaceId, new Date().toISOString(), slack, slack);
}

export async function unsubscribeFromView(kind: ViewKind, viewId: string, userId: string): Promise<void> {
  await getDb().prepare('DELETE FROM track_view_subscriptions WHERE view_kind = ? AND view_id = ? AND user_id = ?').run(kind, viewId, userId);
}

/** Al borrar una vista se van sus suscripciones. */
export async function deleteViewSubscriptions(kind: ViewKind, viewId: string): Promise<void> {
  await getDb().prepare('DELETE FROM track_view_subscriptions WHERE view_kind = ? AND view_id = ?').run(kind, viewId);
}

/** Vistas a las que la persona está suscripta (para marcar el botón en el menú de vistas), y si piden Slack. */
export async function listViewSubscriptions(userId: string): Promise<Array<{ kind: ViewKind; viewId: string; slack: boolean }>> {
  const rows = (await getDb()
    .prepare('SELECT view_kind, view_id, slack FROM track_view_subscriptions WHERE user_id = ? ORDER BY created_at LIMIT 500')
    .all(userId)) as Array<{ view_kind: ViewKind; view_id: string; slack: number | null }>;
  return rows.map((r) => ({ kind: r.view_kind, viewId: r.view_id, slack: r.slack === 1 }));
}

/** Clave de una suscripción en los sets de abajo. */
export const viewSubscriptionKey = (kind: string, viewId: string) => `${kind}:${viewId}`;

/**
 * Suscripciones de la persona que piden el aviso también por Slack
 * (viewSubscriptionKey). Lo usa el envío de DMs, al encolar y al mandar.
 */
export async function slackViewSubscriptions(userId: string): Promise<Set<string>> {
  const rows = (await getDb()
    .prepare('SELECT view_kind, view_id FROM track_view_subscriptions WHERE user_id = ? AND slack = 1 LIMIT 500')
    .all(userId)) as Array<{ view_kind: string; view_id: string }>;
  return new Set(rows.map((r) => viewSubscriptionKey(r.view_kind, r.view_id)));
}

// ---------- Evaluación ----------

let issueColumns: string[] | null = null;

async function trackIssueColumns(): Promise<string[]> {
  if (issueColumns) return issueColumns;
  const rows = (await getDb().prepare('PRAGMA table_info(track_issues)').all()) as Array<{ name: string }>;
  const names = rows.map((r) => r.name).filter((n) => /^[a-z_][a-z0-9_]*$/i.test(n));
  if (names.length) issueColumns = names;
  return names;
}

function sqlValue(v: unknown): string | number | null {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number' || typeof v === 'string') return v;
  return JSON.stringify(v);
}

/** ¿El issue (como está en la base) cumple el WHERE? */
async function issueMatches(issueId: string, whereSql: string, args: Array<string | number>): Promise<boolean> {
  const row = await getDb().prepare(`SELECT 1 AS ok FROM track_issues_live i WHERE i.id = ? AND (${whereSql}) LIMIT 1`).get(issueId, ...args);
  return Boolean(row);
}

/**
 * ¿Los valores de antes del cambio cumplían el WHERE? Arma una fila con las
 * columnas de track_issues y los valores de `before` y le aplica el mismo
 * WHERE de la lista (las subconsultas, como relaciones o comentarios, miran la
 * base de ahora).
 */
export async function rowMatches(before: Record<string, unknown>, whereSql: string, args: Array<string | number>): Promise<boolean> {
  const cols = await trackIssueColumns();
  if (cols.length === 0) return false;
  const select = cols.map((c) => `? AS "${c}"`).join(', ');
  const values = cols.map((c) => sqlValue(before[c]));
  const row = await getDb().prepare(`SELECT 1 AS ok FROM (SELECT ${select}) i WHERE (${whereSql}) LIMIT 1`).get(...values, ...args);
  return Boolean(row);
}

interface SubscriptionRow {
  view_kind: ViewKind;
  view_id: string;
  user_id: string;
  scope_team_id: string | null;
  owner_id: string | null;
  slack: number | null;
  name: string;
  filters: string;
  team_project_id: string | null;
  list_key: string | null;
}

/**
 * Suscripciones que pueden avisar por un issue de `project`: del mismo
 * workspace (el equipo de antes de 128, o el owner en los workspaces nuevos),
 * a vistas que siguen existiendo y que la persona todavía ve (suya o
 * compartida con la ficha del workspace), de quien sigue siendo parte del
 * workspace. Las de un team, solo las del team del issue.
 */
async function candidateSubscriptions(project: Pick<TrackProjectRow, 'id' | 'team_id' | 'owner_id'>): Promise<SubscriptionRow[]> {
  const scope = project.team_id
    ? { sql: 's.scope_team_id = ? AND EXISTS (SELECT 1 FROM team_members m WHERE m.team_id = s.scope_team_id AND m.user_id = s.user_id)', args: [project.team_id] }
    : { sql: `s.scope_team_id IS NULL AND s.owner_id = ? AND ${ownerSpaceSql('s.owner_id', 's.user_id')}`, args: [project.owner_id ?? ''] };
  return (await getDb()
    .prepare(
      `SELECT s.view_kind, s.view_id, s.user_id, s.scope_team_id, s.owner_id, s.slack,
              COALESCE(tv.name, lv.name) AS name, COALESCE(tv.filters, lv.filters) AS filters,
              tv.project_id AS team_project_id, lv.list_key
       FROM track_view_subscriptions s
       LEFT JOIN track_issue_views tv ON s.view_kind = 'team' AND tv.id = s.view_id AND (tv.user_id = s.user_id OR tv.shared = 1)
       LEFT JOIN track_list_views lv ON s.view_kind = 'list' AND lv.id = s.view_id AND (
         lv.user_id = s.user_id
         OR (lv.shared = 1 AND lv.workspace_id IS NOT NULL AND lv.workspace_id = s.workspace_id AND lv.list_key NOT LIKE 'mine:%')
       )
       WHERE ${scope.sql}
         AND ((s.view_kind = 'team' AND tv.id IS NOT NULL AND tv.project_id = ?) OR (s.view_kind = 'list' AND lv.id IS NOT NULL))
       ORDER BY s.slack DESC, s.created_at
       LIMIT 500`,
    )
    .all(...scope.args, project.id)) as SubscriptionRow[];
}

/** ¿El issue entró a la vista para esta persona? (la cumple ahora y no la cumplía antes). */
export async function enteredView(
  sub: Pick<SubscriptionRow, 'view_kind' | 'user_id' | 'scope_team_id' | 'owner_id' | 'filters' | 'team_project_id' | 'list_key'>,
  issueId: string,
  before: Record<string, unknown> | null,
  today = new Date().toISOString().slice(0, 10),
): Promise<boolean> {
  const opts = viewListOptions({ kind: sub.view_kind, teamProjectId: sub.team_project_id, listKey: sub.list_key, filters: sub.filters }, sub.user_id);
  if (!opts) return false;
  // Como la lista (app/api/track/issues): el workspace es (team, owner) y projectScope
  // mira quién ve: acá, la persona suscripta (no quien hizo el cambio).
  const owner = sub.owner_id ?? sub.user_id;
  const { whereSql, args } = await runAsTrackViewer(sub.user_id, () => allIssuesWhere(sub.scope_team_id, owner, { ...opts, today }), 'system');
  if (!(await issueMatches(issueId, whereSql, args))) return false;
  if (before && (await rowMatches(before, whereSql, args))) return false;
  return true;
}

/**
 * Avisa a quienes siguen una vista a la que el issue acaba de entrar. Lo llama
 * lib/track-events después de crear o cambiar un issue. Devuelve cuántos avisos
 * se crearon.
 */
export async function notifyViewSubscribers(input: {
  issue: TrackIssueWithStatus;
  before: TrackIssueWithStatus | null;
  project: Pick<TrackProjectRow, 'id' | 'name' | 'team_id' | 'owner_id'>;
  actorId: string | null;
  actorName?: string | null;
}): Promise<number> {
  const subs = (await candidateSubscriptions(input.project)).filter((s) => s.user_id !== input.actorId);
  if (subs.length === 0) return 0;
  const before = input.before ? (input.before as unknown as Record<string, unknown>) : null;
  const notified = new Set<string>();
  let created = 0;
  // Un aviso por persona: si el issue entró a varias de sus vistas, primero se mira la que pide Slack
  // (ORDER BY s.slack DESC), así el aviso que queda es el que también sale por Slack.
  for (const sub of subs) {
    if (notified.has(sub.user_id)) continue;
    let entered = false;
    try {
      entered = await enteredView(sub, input.issue.id, before);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[track-view-subscriptions] eval', err instanceof Error ? err.name : 'error');
    }
    if (!entered) continue;
    notified.add(sub.user_id);
    const row = await createNotificationUnlessUnread({
      userId: sub.user_id,
      type: VIEW_NOTIFICATION_TYPE,
      title: localized('viewEnteredTitle', { identifier: input.issue.identifier, view: sub.name }),
      body: input.issue.title,
      href: `/app/track/issues/${input.issue.id}`,
      sourceType: 'track_issue',
      sourceId: input.issue.id,
      meta: {
        issueIdentifier: input.issue.identifier,
        projectName: input.project.name,
        viewId: sub.view_id,
        viewKind: sub.view_kind,
        viewName: sub.name,
        ...(input.actorId ? { actorId: input.actorId } : {}),
        ...(input.actorName ? { actorName: input.actorName } : {}),
      },
    }).catch(() => null);
    if (row) created++;
  }
  return created;
}
