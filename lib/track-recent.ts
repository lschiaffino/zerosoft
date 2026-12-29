/**
 * Issues vistos hace poco (Track › Search sin búsqueda, como "Recently viewed" de Linear). Abrir un issue lo anota en
 * `track_recent_views` (por persona y workspace, las 12 más nuevas), así la lista sigue a la persona entre
 * dispositivos; el navegador guarda además su copia (components/track/recentIssues.ts), que se suma detrás de la del
 * servidor. Al mostrarla se resuelven los IDs a lo que la persona puede ver ahora: su workspace, sin teams privados
 * ajenos ni archivados.
 */
import { getDb } from './db';
import { projectScope } from './track-data';

export const RECENT_ISSUES_MAX = 12;

export interface RecentIssue {
  id: string;
  identifier: string;
  title: string;
  status_name: string | null;
  status_color: string | null;
  status_category: string | null;
  team_name: string;
}

/** Los IDs pedidos, sin repetidos ni vacíos, hasta el tope. */
export function recentIds(raw: string | null | undefined): string[] {
  const out: string[] = [];
  for (const part of (raw ?? '').split(',')) {
    const id = part.trim();
    if (!id || id.length > 64 || out.includes(id)) continue;
    out.push(id);
    if (out.length >= RECENT_ISSUES_MAX) break;
  }
  return out;
}

/** Una lectura: los issues de `ids` que la persona ve, en el orden pedido (el más reciente primero). */
export async function listRecentIssues(teamId: string | null, ownerId: string, ids: string[]): Promise<RecentIssue[]> {
  const wanted = ids.slice(0, RECENT_ISSUES_MAX);
  if (!wanted.length) return [];
  const scope = await projectScope(teamId, ownerId, 'p');
  const rows = (await getDb()
    .prepare(
      `SELECT i.id, i.identifier, i.title, s.name AS status_name, s.color AS status_color, s.category AS status_category, p.name AS team_name
       FROM track_issues_live i
       JOIN track_projects p ON p.id = i.project_id
       LEFT JOIN track_statuses s ON s.id = i.status_id
       WHERE i.id IN (${wanted.map(() => '?').join(', ')}) AND i.archived_at IS NULL AND p.status = 'active' AND ${scope.where}`,
    )
    .all(...wanted, ...scope.args)) as RecentIssue[];
  const byId = new Map(rows.map((r) => [r.id, r]));
  return wanted.map((id) => byId.get(id)).filter((r): r is RecentIssue => Boolean(r));
}

/** El workspace: su team (de antes) o el dueño, que es la clave de los datos en los workspaces nuevos. */
const ws = (teamId: string | null, ownerId: string) => teamId ?? ownerId;

/**
 * Los IDs guardados en el servidor, el más reciente primero. `userId` es la persona real (realUserId), no el dueño
 * del workspace que la sesión usa de clave para los datos: cada miembro tiene su lista.
 */
export async function storedRecentIds(teamId: string | null, ownerId: string, userId: string): Promise<string[]> {
  const rows = (await getDb()
    .prepare('SELECT issue_id FROM track_recent_views WHERE user_id = ? AND workspace = ? ORDER BY viewed_at DESC, rowid DESC LIMIT ?')
    .all(userId, ws(teamId, ownerId), RECENT_ISSUES_MAX)) as Array<{ issue_id: string }>;
  return rows.map((r) => r.issue_id);
}

/** Los del servidor primero y detrás los del navegador que falten, sin repetir y hasta el tope. */
export function mergeRecentIds(stored: readonly string[], local: readonly string[]): string[] {
  const out: string[] = [];
  for (const id of [...stored, ...local]) {
    if (!id || out.includes(id)) continue;
    out.push(id);
    if (out.length >= RECENT_ISSUES_MAX) break;
  }
  return out;
}

/**
 * Anota que la persona abrió `issueId` ahora, solo si lo puede ver (otro workspace o un team privado ajeno no deja
 * rastro), y recorta la lista a las más nuevas. `ownerId` es el de la sesión (alcance de los datos) y `userId` la
 * persona real (de quién es la lista). Devuelve si quedó anotado.
 */
export async function recordRecentView(teamId: string | null, ownerId: string, userId: string, issueId: string): Promise<boolean> {
  const id = issueId.trim();
  if (!id || id.length > 64) return false;
  if (!(await listRecentIssues(teamId, ownerId, [id])).length) return false;
  const db = getDb();
  await db
    .prepare(
      `INSERT INTO track_recent_views (user_id, workspace, issue_id, viewed_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (user_id, workspace, issue_id) DO UPDATE SET viewed_at = excluded.viewed_at`,
    )
    .run(userId, ws(teamId, ownerId), id, new Date().toISOString());
  await db
    .prepare(
      `DELETE FROM track_recent_views WHERE user_id = ? AND workspace = ? AND issue_id NOT IN (
         SELECT issue_id FROM track_recent_views WHERE user_id = ? AND workspace = ? ORDER BY viewed_at DESC, rowid DESC LIMIT ?)`,
    )
    .run(userId, ws(teamId, ownerId), userId, ws(teamId, ownerId), RECENT_ISSUES_MAX);
  return true;
}

/** Borra la lista de la persona en este workspace (Track › Search › Borrar). */
export async function clearRecentViews(teamId: string | null, ownerId: string, userId: string): Promise<void> {
  await getDb().prepare('DELETE FROM track_recent_views WHERE user_id = ? AND workspace = ?').run(userId, ws(teamId, ownerId));
}
