/**
 * Historia de la descripción de un issue (como "Issue content history" de Linear): antes de pisar una descripción
 * se guarda el texto que había, para poder verlo y restaurarlo.
 *
 * Escrituras: la descripción se guarda sola mientras se escribe, así que no hay una versión por guardado. Se guarda
 * una versión cuando la misma persona no guardó otra de ese issue en los últimos 10 minutos: una sesión de edición
 * deja una sola fila (el texto de antes de empezar), en la misma sentencia que lo comprueba (sin lectura previa).
 * Quedan las últimas 30 por issue.
 */
import { randomUUID } from 'crypto';
import { getDb } from './db';

export const DESCRIPTION_VERSIONS_MAX = 30;
export const DESCRIPTION_VERSION_GAP_MINUTES = 10;

export interface DescriptionVersion {
  id: string;
  text: string;
  replacedByName: string | null;
  createdAt: string;
}

/** El markdown de una descripción guardada (bloques JSON o texto suelto). */
export function descriptionText(raw: string | null | undefined): string {
  if (!raw) return '';
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) return parsed.map((b: { text?: string }) => b?.text ?? '').join('\n');
    return raw;
  } catch {
    return raw;
  }
}

/**
 * Guarda `previous` (la descripción que está por pisarse) como versión. No guarda descripciones vacías ni otra
 * versión de la misma persona dentro de la ventana, salvo `force` (restaurar: el texto actual se guarda siempre).
 * Devuelve si escribió.
 */
export async function snapshotDescription(
  issueId: string,
  previous: string | null | undefined,
  actorId: string | null,
  opts: { force?: boolean } = {},
): Promise<boolean> {
  if (!descriptionText(previous).trim()) return false;
  const db = getDb();
  const res = await db
    .prepare(
      `INSERT INTO track_issue_description_versions (id, issue_id, description, replaced_by)
       SELECT ?, ?, ?, ?
       WHERE NOT EXISTS (
         SELECT 1 FROM track_issue_description_versions v
         WHERE v.issue_id = ? AND COALESCE(v.replaced_by, '') = ? AND v.created_at > datetime('now', ?)
       )`,
    )
    .run(randomUUID(), issueId, previous as string, actorId, issueId, actorId ?? '', opts.force ? '+1 minutes' : `-${DESCRIPTION_VERSION_GAP_MINUTES} minutes`);
  if (!res.changes) return false;
  // Solo al agregar una: se van las que pasan del tope (casi siempre, ninguna).
  await db
    .prepare(
      `DELETE FROM track_issue_description_versions
       WHERE issue_id = ? AND id NOT IN (
         SELECT id FROM track_issue_description_versions WHERE issue_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?
       )`,
    )
    .run(issueId, issueId, DESCRIPTION_VERSIONS_MAX);
  return true;
}

/** Versiones anteriores, de la más reciente a la más vieja. Quien llama ya comprobó que la persona ve el issue. */
export async function listDescriptionVersions(issueId: string): Promise<DescriptionVersion[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT v.id, v.description, v.created_at, u.name AS replaced_by_name
       FROM track_issue_description_versions v
       LEFT JOIN users u ON u.id = v.replaced_by
       WHERE v.issue_id = ?
       ORDER BY v.created_at DESC, v.rowid DESC
       LIMIT ?`,
    )
    .all(issueId, DESCRIPTION_VERSIONS_MAX)) as Array<{ id: string; description: string; created_at: string; replaced_by_name: string | null }>;
  return rows.map((r) => ({ id: r.id, text: descriptionText(r.description), replacedByName: r.replaced_by_name, createdAt: r.created_at }));
}

/** La descripción guardada (tal cual, en bloques) de una versión de ese issue. */
export async function getDescriptionVersion(issueId: string, versionId: string): Promise<string | null> {
  const row = (await getDb()
    .prepare('SELECT description FROM track_issue_description_versions WHERE id = ? AND issue_id = ?')
    .get(versionId, issueId)) as { description: string } | undefined;
  return row?.description ?? null;
}
