/**
 * Track — una vista guardada publica en un canal de Slack cuando entra un
 * issue nuevo a la vista, como en Linear. Un canal por vista, en la
 * instalación de Slack del workspace (lib/track-slack).
 *
 * Quién lo elige: el dueño de la vista o un admin del workspace, desde el menú
 * de vistas (/api/track/view-channels). Los canales que se ofrecen son los de
 * siempre (slackChannelsFor): a un admin, los públicos y los privados donde
 * están el bot y su cuenta de Slack; al dueño de una vista, los públicos.
 *
 * Qué se publica: un issue que entra a la vista (al crearlo o al cambiarlo),
 * con la vista evaluada como la ve su dueño en el workspace donde se eligió el
 * canal (enteredView, el mismo WHERE de la lista y de las suscripciones).
 *
 * Privacidad: un canal lo lee gente que puede no tener acceso al issue. Solo
 * se publican issues de teams abiertos a todo el workspace; de un team privado
 * (visibility = 'private', con acceso por persona) no sale nada, ni el título.
 * Se mira al encolar y otra vez al mandar: el team pudo pasar a privado, la
 * vista o el canal pudieron cambiar o borrarse. La cola no guarda el título
 * (solo ids): el mensaje se arma al mandarlo.
 *
 * No depende de quién sigue la vista: el aviso del Inbox y el DM personal
 * (lib/track-view-subscriptions, lib/track-slack-dm) siguen por su lado.
 */
import { getDb } from './db';
import type { TrackProjectRow } from './db';
import type { TrackIssueWithStatus } from './track-data';
import { ownerSpaceSql } from './workspace';
import { enqueueOutbox, IntegrationSkip } from './track-integrations';
import { enteredView, type ViewKind, type ViewScope } from './track-view-subscriptions';

export interface ViewChannel {
  kind: ViewKind;
  viewId: string;
  channelId: string;
  channelName: string;
}

interface ChannelRow {
  view_kind: ViewKind;
  view_id: string;
  workspace_id: string;
  scope_team_id: string | null;
  owner_id: string | null;
  channel_id: string;
  channel_name: string;
  locale: string | null;
}

const toChannel = (r: Pick<ChannelRow, 'view_kind' | 'view_id' | 'channel_id' | 'channel_name'>): ViewChannel => ({
  kind: r.view_kind,
  viewId: r.view_id,
  channelId: r.channel_id,
  channelName: r.channel_name,
});

/** ¿El team es de todo el workspace? Solo esos issues pueden salir a un canal. */
export function openToWorkspace(project: Pick<TrackProjectRow, 'visibility'> | null | undefined): boolean {
  return Boolean(project) && (project!.visibility ?? 'workspace') !== 'private';
}

/** Workspace de Track de un team (la clave de track_slack). */
function workspaceOf(p: Pick<TrackProjectRow, 'team_id' | 'owner_id'>): string {
  return (p.team_id ?? p.owner_id) as string;
}

/** El canal de una vista (o null). */
export async function getViewChannel(kind: ViewKind, viewId: string): Promise<(ViewChannel & { workspaceId: string }) | null> {
  const row = (await getDb()
    .prepare('SELECT * FROM track_view_slack_channels WHERE view_kind = ? AND view_id = ?')
    .get(kind, viewId)) as ChannelRow | undefined;
  return row ? { ...toChannel(row), workspaceId: row.workspace_id } : null;
}

/**
 * Canales de las vistas del workspace que la persona puede ver en el menú: las
 * suyas y las compartidas (las ajenas sin compartir no se nombran).
 */
export async function listViewChannels(workspaceId: string, personId: string): Promise<ViewChannel[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT c.view_kind, c.view_id, c.channel_id, c.channel_name FROM track_view_slack_channels c
       LEFT JOIN track_issue_views tv ON c.view_kind = 'team' AND tv.id = c.view_id
       LEFT JOIN track_list_views lv ON c.view_kind = 'list' AND lv.id = c.view_id
       WHERE c.workspace_id = ?
         AND ((tv.id IS NOT NULL AND (tv.user_id = ? OR tv.shared = 1)) OR (lv.id IS NOT NULL AND (lv.user_id = ? OR lv.shared = 1)))
       ORDER BY c.created_at LIMIT 500`,
    )
    .all(workspaceId, personId, personId)) as ChannelRow[];
  return rows.map(toChannel);
}

/** Elige (o cambia) el canal de una vista. */
export async function setViewChannel(input: {
  kind: ViewKind;
  viewId: string;
  workspaceId: string;
  scope: ViewScope;
  channelId: string;
  channelName: string;
  setBy: string;
  locale?: string | null;
}): Promise<void> {
  await getDb()
    .prepare(
      `INSERT INTO track_view_slack_channels (view_kind, view_id, workspace_id, scope_team_id, owner_id, channel_id, channel_name, set_by, locale, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (view_kind, view_id) DO UPDATE SET
         workspace_id = excluded.workspace_id, scope_team_id = excluded.scope_team_id, owner_id = excluded.owner_id,
         channel_id = excluded.channel_id, channel_name = excluded.channel_name, set_by = excluded.set_by, locale = excluded.locale`,
    )
    .run(
      input.kind,
      input.viewId,
      input.workspaceId,
      input.scope.teamId,
      input.scope.ownerId,
      input.channelId,
      input.channelName,
      input.setBy,
      input.locale ?? null,
      new Date().toISOString(),
    );
}

export async function removeViewChannel(kind: ViewKind, viewId: string): Promise<boolean> {
  const res = await getDb().prepare('DELETE FROM track_view_slack_channels WHERE view_kind = ? AND view_id = ?').run(kind, viewId);
  return res.changes > 0;
}

interface CandidateRow extends ChannelRow {
  user_id: string;
  name: string;
  filters: string;
  team_project_id: string | null;
  list_key: string | null;
}

/**
 * Canales de vistas que pueden publicar un issue de `project`: del workspace
 * de Track del team, de vistas que siguen existiendo y cuyo dueño sigue siendo
 * parte del workspace. Las de un team, solo las del team del issue.
 */
async function candidateChannels(project: Pick<TrackProjectRow, 'id' | 'team_id' | 'owner_id'>): Promise<CandidateRow[]> {
  const ownerExpr = 'COALESCE(tv.user_id, lv.user_id)';
  const member = project.team_id
    ? `c.scope_team_id = c.workspace_id AND EXISTS (SELECT 1 FROM team_members m WHERE m.team_id = c.scope_team_id AND m.user_id = ${ownerExpr})`
    : `c.scope_team_id IS NULL AND c.owner_id = c.workspace_id AND ${ownerSpaceSql('c.owner_id', ownerExpr)}`;
  return (await getDb()
    .prepare(
      `SELECT c.*, ${ownerExpr} AS user_id, COALESCE(tv.name, lv.name) AS name, COALESCE(tv.filters, lv.filters) AS filters,
              tv.project_id AS team_project_id, lv.list_key
       FROM track_view_slack_channels c
       LEFT JOIN track_issue_views tv ON c.view_kind = 'team' AND tv.id = c.view_id
       LEFT JOIN track_list_views lv ON c.view_kind = 'list' AND lv.id = c.view_id
       WHERE c.workspace_id = ? AND ${member}
         AND ((c.view_kind = 'team' AND tv.id IS NOT NULL AND tv.project_id = ?) OR (c.view_kind = 'list' AND lv.id IS NOT NULL))
       ORDER BY c.created_at
       LIMIT 200`,
    )
    .all(workspaceOf(project), project.id)) as CandidateRow[];
}

/**
 * Encola el mensaje a cada canal de una vista a la que el issue acaba de
 * entrar. Lo llama lib/track-events después de crear o cambiar un issue.
 * Un issue de un team privado no sale. Un canal recibe un solo mensaje por
 * cambio aunque el issue entre a varias de sus vistas. Devuelve cuántos encoló.
 */
export async function postViewChannels(input: {
  issue: Pick<TrackIssueWithStatus, 'id'>;
  before: TrackIssueWithStatus | null;
  project: Pick<TrackProjectRow, 'id' | 'team_id' | 'owner_id' | 'visibility'>;
}): Promise<number> {
  if (!openToWorkspace(input.project)) return 0;
  const rows = await candidateChannels(input.project);
  if (rows.length === 0) return 0;
  const ws = workspaceOf(input.project);
  const { getSlackConnection } = await import('./track-slack');
  if (!(await getSlackConnection(ws))) return 0;
  const before = input.before ? (input.before as unknown as Record<string, unknown>) : null;
  const sent = new Set<string>();
  let queued = 0;
  for (const row of rows) {
    if (sent.has(row.channel_id)) continue;
    let entered = false;
    try {
      entered = await enteredView(row, input.issue.id, before);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[track-view-slack-channels] eval', err instanceof Error ? err.name : 'error');
    }
    if (!entered) continue;
    sent.add(row.channel_id);
    // Solo ids: el título y el nombre de la vista se leen al mandarlo.
    await enqueueOutbox(ws, 'slack', 'view_post', { viewKind: row.view_kind, viewId: row.view_id, channel: row.channel_id, issueId: input.issue.id });
    queued++;
  }
  return queued;
}

/**
 * Manda un mensaje encolado por postViewChannels (lo llama la cola de Slack,
 * también en cada reintento). Antes se vuelve a mirar todo: la vista sigue
 * publicando en ese canal de este workspace, el issue existe y su team sigue
 * abierto a todo el workspace. Si no, no sale nada.
 */
export async function runViewChannelPost(workspaceId: string, payload: Record<string, unknown>): Promise<void> {
  const kind = payload.viewKind === 'team' || payload.viewKind === 'list' ? payload.viewKind : null;
  const viewId = String(payload.viewId ?? '');
  const channel = String(payload.channel ?? '');
  if (!kind || !viewId || !channel) throw new IntegrationSkip('invalid_payload');
  const row = (await getDb()
    .prepare(
      `SELECT c.channel_id, c.workspace_id, c.locale, COALESCE(tv.name, lv.name) AS name, tv.project_id AS team_project_id
       FROM track_view_slack_channels c
       LEFT JOIN track_issue_views tv ON c.view_kind = 'team' AND tv.id = c.view_id
       LEFT JOIN track_list_views lv ON c.view_kind = 'list' AND lv.id = c.view_id
       WHERE c.view_kind = ? AND c.view_id = ? AND (tv.id IS NOT NULL OR lv.id IS NOT NULL)`,
    )
    .get(kind, viewId)) as { channel_id: string; workspace_id: string; locale: string | null; name: string; team_project_id: string | null } | undefined;
  if (!row || row.workspace_id !== workspaceId || row.channel_id !== channel) throw new IntegrationSkip('view_channel_off');
  const { getIssue, getProject } = await import('./track-data');
  const issue = await getIssue(String(payload.issueId ?? ''));
  if (!issue) throw new IntegrationSkip('gone');
  const project = await getProject(issue.project_id);
  if (!project || workspaceOf(project) !== workspaceId || !openToWorkspace(project)) throw new IntegrationSkip('not_visible');
  if (kind === 'team' && row.team_project_id !== project.id) throw new IntegrationSkip('not_visible');
  const { slackCall, slackCopy, slackEscape } = await import('./track-slack');
  const { issueUrl } = await import('./track-api');
  const text = slackCopy(
    'viewEntered',
    { view: slackEscape(row.name), id: `<${issueUrl(issue.id)}|${slackEscape(issue.identifier)}>`, title: slackEscape(issue.title) },
    row.locale,
  );
  await slackCall(workspaceId, 'chat.postMessage', { channel, text, unfurl_links: false });
}
