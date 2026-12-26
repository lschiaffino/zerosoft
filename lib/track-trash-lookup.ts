/**
 * Track: un issue que está en "Borrados hace poco", buscado por su id o su identificador (WEB-12), solo si quien
 * mira ve su team. La página del issue lo usa para decir "se borró, se puede restaurar" en lugar de un 404:
 * los links viejos (avisos, Slack, el audit log) siguen llevando a algún lado mientras se pueda recuperar.
 */
import { getDb } from './db';
import { canAccessTrackProject, getProject } from './track-data';
import type { TrackProjectRow } from './db';
import { purgeAt } from './track-trash';

export interface DeletedIssueFound {
  id: string;
  identifier: string;
  title: string;
  deleted_at: string;
  purge_at: string;
  project: TrackProjectRow;
}

export async function findDeletedIssue(ref: string, teamId: string | null, ownerId: string): Promise<DeletedIssueFound | null> {
  const wanted = ref.trim();
  if (!wanted || wanted.length > 100) return null;
  // El índice parcial solo tiene los borrados: buscar por identificador entre ellos no recorre la tabla.
  const rows = (await getDb()
    .prepare(
      `SELECT id, identifier, title, project_id, deleted_at FROM track_issues
       WHERE deleted_at IS NOT NULL AND (id = ? OR UPPER(identifier) = ?) ORDER BY deleted_at DESC LIMIT 10`,
    )
    .all(wanted, wanted.toUpperCase())) as Array<{ id: string; identifier: string; title: string; project_id: string; deleted_at: string }>;
  for (const row of rows) {
    const project = await getProject(row.project_id);
    // Otro workspace o un team privado al que no entra: como si no existiera.
    if (!project || !(await canAccessTrackProject(project, teamId, ownerId))) continue;
    return { id: row.id, identifier: row.identifier, title: row.title, deleted_at: row.deleted_at, purge_at: purgeAt(row.deleted_at), project };
  }
  return null;
}
