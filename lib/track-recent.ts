/**
 * Issues vistos hace poco (Track › Search sin búsqueda, como "Recently viewed" de Linear). La lista de IDs vive en
 * el navegador de la persona (components/track/recentIssues.ts): abrir un issue no escribe en la base. Acá solo se
 * resuelven esos IDs a lo que la persona puede ver ahora: su workspace, sin teams privados ajenos ni archivados.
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
