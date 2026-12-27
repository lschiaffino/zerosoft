/**
 * Track: "Borrados hace poco" (como Linear). Un issue borrado queda 30 días en la papelera de su team: se
 * puede restaurar o borrar del todo, y a los 30 días se va solo.
 *
 * - Borrar (deleteIssueTree, lib/track-data.ts) marca deleted_at en el issue y sus sub-issues, todos con el id
 *   del que se borró a mano en deleted_root_id. Desde ahí no salen en ninguna consulta: todas leen la vista
 *   track_issues_live. Este archivo es de los pocos que leen la tabla (tests/unit/track-trash-reads.test.ts).
 * - La papelera lista un renglón por borrado (el issue borrado a mano, con cuántos sub-issues se fueron con él).
 * - La purga corre con el housekeeping diario (lib/track-housekeeping.ts): por tanda, un DELETE. Al terminar deja
 *   una entrada en el audit log por team, con cuántos issues se fueron.
 *
 * Quién ve la papelera lo decide quien llama (la ruta y la página): solo quien ve el team.
 */
import { getDb } from './db';
import { deleteStoredFiles } from './file-attachments';
import { recordAudit } from './track-audit';
import { trackFiles } from './track-files';

export const TRASH_DAYS = 30;
const DAY_MS = 86_400_000;
/** Issues por DELETE en la purga. */
export const PURGE_BATCH = 200;
/** Tandas por corrida: lo que no entra queda para la próxima. */
export const PURGE_MAX_BATCHES = 25;

export interface DeletedIssue {
  id: string;
  identifier: string;
  title: string;
  status_name: string | null;
  status_color: string | null;
  status_category: string | null;
  deleted_at: string;
  deleted_by_name: string | null;
  /** Sub-issues que se borraron con él y vuelven con él. */
  sub_issues: number;
  /** Cuándo se va del todo. */
  purge_at: string;
}

export function purgeAt(deletedAt: string): string {
  return new Date(new Date(deletedAt).getTime() + TRASH_DAYS * DAY_MS).toISOString();
}

/** Borrados antes de este momento ya cumplieron los 30 días. */
export function purgeCutoff(now: Date): string {
  return new Date(now.getTime() - TRASH_DAYS * DAY_MS).toISOString();
}

/** Lo borrado de un team, lo más nuevo primero. Un renglón por borrado (los sub-issues van con su padre). */
export async function listDeletedIssues(projectId: string, limit = 200): Promise<{ rows: DeletedIssue[]; total: number }> {
  const db = getDb();
  const total = ((await db
    .prepare('SELECT COUNT(*) AS c FROM track_issues WHERE project_id = ? AND deleted_at IS NOT NULL AND deleted_root_id = id')
    .get(projectId)) as { c: number }).c;
  const rows = (await db
    .prepare(
      `SELECT i.id, i.identifier, i.title, s.name AS status_name, s.color AS status_color, s.category AS status_category,
              i.deleted_at, COALESCE(NULLIF(u.name, ''), u.email) AS deleted_by_name,
              (SELECT COUNT(*) FROM track_issues c WHERE c.deleted_root_id = i.id AND c.id <> i.id AND c.deleted_at IS NOT NULL) AS sub_issues
       FROM track_issues i
       LEFT JOIN track_statuses s ON s.id = i.status_id
       LEFT JOIN users u ON u.id = i.deleted_by
       WHERE i.project_id = ? AND i.deleted_at IS NOT NULL AND i.deleted_root_id = i.id
       ORDER BY i.deleted_at DESC LIMIT ?`,
    )
    .all(projectId, Math.min(Math.max(limit, 1), 500))) as Array<Omit<DeletedIssue, 'purge_at'>>;
  return { rows: rows.map((r) => ({ ...r, sub_issues: Number(r.sub_issues), purge_at: purgeAt(r.deleted_at) })), total: Number(total) };
}

/** El issue borrado a mano (no un sub-issue que se fue con otro) de ese team, o nada. */
export async function getDeletedIssue(projectId: string, issueId: string): Promise<{ id: string; identifier: string; title: string } | undefined> {
  return (await getDb()
    .prepare('SELECT id, identifier, title FROM track_issues WHERE id = ? AND project_id = ? AND deleted_at IS NOT NULL AND deleted_root_id = id')
    .get(issueId, projectId)) as { id: string; identifier: string; title: string } | undefined;
}

/**
 * Restaura el issue con los sub-issues que se borraron con él. Vuelven como estaban (status, asignado, cycle,
 * comentarios, adjuntos); updated_at cambia para que las listas abiertas se enteren. Devuelve cuántos volvieron.
 */
export async function restoreDeletedIssue(projectId: string, issueId: string): Promise<number> {
  if (!(await getDeletedIssue(projectId, issueId))) return 0;
  const res = await getDb()
    .prepare(
      `UPDATE track_issues SET deleted_at = NULL, deleted_by = NULL, deleted_root_id = NULL, updated_at = ?
       WHERE deleted_root_id = ? AND deleted_at IS NOT NULL`,
    )
    .run(new Date().toISOString(), issueId);
  return res.changes;
}

/** Borra de la base los issues de `where` (ya borrados): un DELETE, y después los archivos de sus adjuntos. Devuelve cuántos se fueron por team. */
async function hardDelete(where: string, args: Array<string | number>): Promise<Map<string, number>> {
  const db = getDb();
  const byTeam = new Map<string, number>();
  const ids = ((await db.prepare(`SELECT id FROM track_issues WHERE deleted_at IS NOT NULL AND ${where}`).all(...args)) as Array<{ id: string }>).map((r) => r.id);
  if (!ids.length) return byTeam;
  const marks = ids.map(() => '?').join(', ');
  // Los adjuntos se borran por FK, pero sus archivos no: juntar las URLs antes.
  const files = (await db.prepare(`SELECT url FROM track_issue_attachments WHERE issue_id IN (${marks})`).all(...ids)) as Array<{ url: string }>;
  // deleted_at otra vez en el DELETE: uno restaurado entre la lectura y esto no se borra (ni se cuenta).
  const gone = (await db
    .prepare(`DELETE FROM track_issues WHERE deleted_at IS NOT NULL AND id IN (${marks}) RETURNING project_id`)
    .all(...ids)) as Array<{ project_id: string }>;
  for (const g of gone) byTeam.set(g.project_id, (byTeam.get(g.project_id) ?? 0) + 1);
  // Marcas de duplicado (lib/track-duplicates) de o hacia los borrados: no quedan colgando.
  await db
    .prepare(`DELETE FROM track_issue_duplicates WHERE issue_id IN (${marks}) OR original_id IN (${marks})`)
    .run(...ids, ...ids)
    .catch(() => undefined);
  await deleteStoredFiles(trackFiles, files.map((f) => f.url)).catch(() => undefined);
  return byTeam;
}

const sum = (byTeam: Map<string, number>) => [...byTeam.values()].reduce((a, n) => a + n, 0);

/** "Borrar del todo" desde la papelera: el issue y los sub-issues que se borraron con él. No se puede deshacer. */
export async function purgeDeletedIssue(projectId: string, issueId: string): Promise<number> {
  if (!(await getDeletedIssue(projectId, issueId))) return 0;
  return sum(await hardDelete('deleted_root_id = ?', [issueId]));
}

/**
 * Deja en el audit log lo que se llevó la purga automática: una entrada por team y corrida, con cuántos issues
 * se fueron. Sin autor (lo hizo Track) y con el team en project_id: la ve quien ve el team, así que la de un
 * team privado no le aparece a un admin que no entra (lib/track-audit). No guarda títulos ni identificadores.
 */
async function recordAutoPurge(byTeam: Map<string, number>): Promise<void> {
  const ids = [...byTeam.keys()];
  if (!ids.length) return;
  const teams = (await getDb()
    .prepare(`SELECT id, team_id, owner_id FROM track_projects WHERE id IN (${ids.map(() => '?').join(', ')})`)
    .all(...ids)) as Array<{ id: string; team_id: string | null; owner_id: string | null }>;
  for (const team of teams) {
    const workspaceId = team.team_id ?? team.owner_id;
    if (!workspaceId) continue;
    await recordAudit({
      workspaceId,
      actorId: null,
      action: 'issue.auto_purged',
      entityType: 'issue',
      projectId: team.id,
      data: { count: byTeam.get(team.id) ?? 0 },
      via: 'system',
      ip: null,
    });
  }
}

/**
 * Se lleva lo que cumplió 30 días en la papelera, en todos los workspaces. Por tanda, una lectura de ids (el
 * índice parcial solo tiene los borrados) y un DELETE; si no hay nada vencido no escribe nada. Lo que se fue
 * queda en el audit log de cada team (recordAutoPurge).
 */
export async function purgeExpiredIssues(now: Date = new Date(), maxBatches = PURGE_MAX_BATCHES): Promise<number> {
  const cutoff = purgeCutoff(now);
  const byTeam = new Map<string, number>();
  let purged = 0;
  for (let batch = 0; batch < maxBatches; batch++) {
    const gone = await hardDelete(`deleted_at < ? ORDER BY deleted_at ASC LIMIT ${PURGE_BATCH}`, [cutoff]);
    for (const [team, n] of gone) byTeam.set(team, (byTeam.get(team) ?? 0) + n);
    const n = sum(gone);
    purged += n;
    if (n < PURGE_BATCH) break;
  }
  await recordAutoPurge(byTeam).catch(() => undefined);
  return purged;
}
