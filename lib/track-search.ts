import { getDb } from './db';
import { listAllIssues } from './track-data';
import { likeContains } from './track-views';
import { excerptAround, isSearchable, matchIn, normalizeSearchQuery, searchTerms, type Excerpt, type SearchMatch } from './track-search-text';

/**
 * Track › Search: issues por ID, título, descripción o comentarios, con el extracto que coincide (como la
 * búsqueda de Linear). Cada palabra tiene que estar en el issue, en cualquier orden y en cualquier parte; los
 * que la tienen en el título van primero. Usa la misma consulta que la búsqueda de las listas (listAllIssues con `q`), así que ve
 * exactamente lo que la persona puede ver: su workspace y los teams a los que tiene acceso.
 *
 * Una búsqueda son tres lecturas: los issues, los comentarios que coinciden de esos issues y los nombres de sus
 * teams. Se corre cuando la persona busca (Enter), no por tecla.
 */

export interface IssueSearchHit {
  id: string;
  identifier: string;
  title: string;
  statusName: string | null;
  statusColor: string | null;
  statusCategory: string | null;
  teamName: string;
  assigneeName: string | null;
  updatedAt: string;
  where: SearchMatch;
  /** El pedazo de texto que coincide (título, descripción o comentario); null cuando coincide el ID. */
  excerpt: Excerpt | null;
}

export interface IssueSearchResult {
  query: string;
  hits: IssueSearchHit[];
  /** Cuántos issues coinciden en total (se muestran hasta `limit`). */
  total: number;
}

export const SEARCH_PAGE_SIZE = 50;

const inClause = (n: number) => `(${Array.from({ length: n }, () => '?').join(', ')})`;

export async function searchIssues(teamId: string | null, userId: string, rawQuery: string, limit = SEARCH_PAGE_SIZE): Promise<IssueSearchResult> {
  const query = normalizeSearchQuery(rawQuery);
  if (!isSearchable(query)) return { query, hits: [], total: 0 };
  const found = await listAllIssues(teamId, userId, { q: query, sort: 'updated', pageSize: Math.min(Math.max(limit, 1), 100) });
  if (!found.rows.length) return { query, hits: [], total: found.total };

  const db = getDb();
  const ids = found.rows.map((r) => r.id);
  const teamIds = Array.from(new Set(found.rows.map((r) => r.project_id)));
  const terms = searchTerms(query);
  const direct = new Map(found.rows.map((r) => [r.id, matchIn(r, terms)]));
  // Los que tienen una palabra que no está en el ID, el título ni la descripción la tienen en un comentario: se
  // trae el más nuevo que la tiene.
  const commentTerm = (id: string) => {
    const own = direct.get(id);
    return own ? (own.where === 'comment' ? (own.term ?? terms[0]) : null) : terms[0];
  };
  const needComment = ids.filter((id) => commentTerm(id) !== null);
  const wanted = Array.from(new Set(needComment.map((id) => commentTerm(id) as string)));
  const [teams, comments] = await Promise.all([
    db.prepare(`SELECT id, name FROM track_projects WHERE id IN ${inClause(teamIds.length)}`).all(...teamIds) as Promise<Array<{ id: string; name: string }>>,
    needComment.length
      ? (db
          .prepare(
            `SELECT issue_id, body FROM track_issue_comments
             WHERE issue_id IN ${inClause(needComment.length)} AND (${wanted.map(() => "body LIKE ? ESCAPE '\\'").join(' OR ')}) ORDER BY created_at DESC`,
          )
          .all(...needComment, ...wanted.map(likeContains)) as Promise<Array<{ issue_id: string; body: string }>>)
      : Promise.resolve([] as Array<{ issue_id: string; body: string }>),
  ]);
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  // Por issue, el comentario más nuevo que tiene la palabra que le falta.
  const commentOf = new Map<string, Excerpt>();
  for (const c of comments) {
    if (commentOf.has(c.issue_id)) continue;
    const excerpt = excerptAround(c.body, commentTerm(c.issue_id) ?? '');
    if (excerpt) commentOf.set(c.issue_id, excerpt);
  }

  const hits: IssueSearchHit[] = found.rows.map((r) => {
    const own = direct.get(r.id);
    const where: SearchMatch = own?.where ?? 'comment';
    const excerpt = where === 'comment' ? (commentOf.get(r.id) ?? null) : (own?.excerpt ?? null);
    return {
      id: r.id,
      identifier: r.identifier,
      title: r.title,
      statusName: r.status_name ?? null,
      statusColor: r.status_color ?? null,
      statusCategory: r.status_category ?? null,
      teamName: teamName.get(r.project_id) ?? '',
      assigneeName: r.assignee_name ?? null,
      updatedAt: r.updated_at,
      where,
      excerpt,
    };
  });
  return { query, hits, total: found.total };
}
