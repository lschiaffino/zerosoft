/**
 * Issues vistos hace poco (Track › Search sin búsqueda, como "Recently viewed" de Linear). Los issues abiertos se anotan
 * en `track_recent_views` (por persona y workspace, las 12 más nuevas), así la lista sigue a la persona entre
 * dispositivos. El navegador los junta y los sube en tandas (components/track/recentIssues.ts): abrir un issue no
 * escribe en la base cada vez. Al mostrarla se resuelven los IDs a lo que la persona puede ver ahora: su workspace, sin teams privados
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
 * Anota que la persona abrió `issueIds` (el más reciente primero, una tanda del navegador), solo los que puede ver
 * (otro workspace o un team privado ajeno no deja rastro), y recorta la lista a las más nuevas. `ownerId` es el de
 * la sesión (alcance de los datos) y `userId` la persona real (de quién es la lista). Devuelve cuántos anotó.
 *
 * Turso cobra por fila escrita: si la lista ya empieza con esos issues en ese orden (recargar, volver al mismo) no
 * escribe nada; si no, una sola sentencia para toda la tanda, y el recorte solo cuando la lista pasa del tope.
 */
export async function recordRecentViews(teamId: string | null, ownerId: string, userId: string, issueIds: readonly unknown[]): Promise<number> {
  const ids = recentIds(issueIds.filter((x): x is string => typeof x === 'string' && !x.includes(',')).join(','));
  if (!ids.length) return 0;
  const workspace = ws(teamId, ownerId);
  const [visible, stored] = await Promise.all([listRecentIssues(teamId, ownerId, ids), storedRecentIds(teamId, ownerId, userId)]);
  const seen = visible.map((r) => r.id);
  if (!seen.length) return 0;
  if (seen.every((id, i) => stored[i] === id)) return seen.length;
  const db = getDb();
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO track_recent_views (user_id, workspace, issue_id, viewed_at) VALUES ${seen.map(() => '(?, ?, ?, ?)').join(', ')}
       ON CONFLICT (user_id, workspace, issue_id) DO UPDATE SET viewed_at = excluded.viewed_at`,
    )
    .run(...seen.flatMap((id, i) => [userId, workspace, id, new Date(now - i).toISOString()]));
  if (new Set([...stored, ...seen]).size > RECENT_ISSUES_MAX) {
    await db
      .prepare(
        `DELETE FROM track_recent_views WHERE user_id = ? AND workspace = ? AND issue_id NOT IN (
           SELECT issue_id FROM track_recent_views WHERE user_id = ? AND workspace = ? ORDER BY viewed_at DESC, rowid DESC LIMIT ?)`,
      )
      .run(userId, workspace, userId, workspace, RECENT_ISSUES_MAX);
  }
  return seen.length;
}

/** Borra la lista de la persona en este workspace (Track › Search › Borrar). */
export async function clearRecentViews(teamId: string | null, ownerId: string, userId: string): Promise<void> {
  await getDb().prepare('DELETE FROM track_recent_views WHERE user_id = ? AND workspace = ?').run(userId, ws(teamId, ownerId));
}
