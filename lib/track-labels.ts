/**
 * Track — labels del workspace (nombre + color). Los issues guardan una copia
 * {id, name, color} en track_issues.labels (JSON); los ids apuntan a
 * track_labels. Al renombrar o borrar un label se reescribe esa copia.
 *
 * workspace_id = team activo o, en el workspace personal, el id del dueño.
 */
import type { InStatement } from '@libsql/client';
import { getClient, getDb } from './db';
import type { TrackProjectRow } from './db';
import { currentTrackViewer, currentVisibleSql, isGuest } from './track-access';
import { safeHexColor } from './track-color';
import { applyLabelGroups, type GroupableLabel } from './track-label-groups';
import type { IssueLabel } from './track-schema';

export interface TrackLabel {
  id: string;
  workspace_id: string;
  name: string;
  color: string;
  created_at: string;
  issue_count?: number;
  /** Grupo de labels (Linear: "Type › Bug"): id del label padre, que es un grupo. */
  parent_id?: string | null;
  /** Label propio de un team (null = de todo el workspace). */
  project_id?: string | null;
  /** Solo en grupos: 1 = un issue puede llevar varios labels del grupo (lib/track-label-groups). */
  multi_select?: number;
}

export function trackWorkspaceId(teamId: string | null, ownerId: string): string {
  return teamId ?? ownerId;
}

export const DEFAULT_LABEL_COLOR = '#666666';

/**
 * Color seguro para un label: solo hex (#rgb o #rrggbb). Cualquier otra cosa
 * (p. ej. `url(...)`, que el navegador cargaría al pintar el fondo) vuelve al
 * color por defecto.
 */
export function safeLabelColor(color: string | null | undefined): string {
  return safeHexColor(color, DEFAULT_LABEL_COLOR);
}

/** Paleta de labels (los colores de Linear): un label nuevo sin color elige uno al azar. */
export const LABEL_PALETTE = ['#5e6ad2', '#26b5ce', '#4cb782', '#f2c94c', '#f2994a', '#eb5757', '#bb87fc', '#95a2b3', '#0f783c', '#cb4b8a'];

export function randomLabelColor(): string {
  return LABEL_PALETTE[Math.floor(Math.random() * LABEL_PALETTE.length)];
}

export function projectWorkspaceId(project: Pick<TrackProjectRow, 'team_id' | 'owner_id'>): string | null {
  return project.team_id ?? project.owner_id ?? null;
}

export function parseIssueLabels(raw: string | null | undefined): IssueLabel[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as IssueLabel[]) : [];
  } catch {
    return [];
  }
}

/**
 * Labels del workspace como los ve quien mira (lib/track-access): los propios
 * de un team solo si ve ese team, y los conteos solo con los issues que ve.
 * Sin persona (cron, import del sistema) van todos.
 */
export async function listLabels(workspaceId: string, withCounts = false): Promise<TrackLabel[]> {
  const db = getDb();
  const vis = await currentVisibleSql('p');
  const rows = (await db
    .prepare(
      `SELECT l.* FROM track_labels l WHERE l.workspace_id = ?
         AND (l.project_id IS NULL OR NOT EXISTS (SELECT 1 FROM track_projects p WHERE p.id = l.project_id AND NOT (${vis.sql})))
       ORDER BY l.name COLLATE NOCASE ASC`,
    )
    .all(workspaceId, ...vis.args)) as TrackLabel[];
  if (!withCounts || rows.length === 0) return rows;
  const issues = (await db
    .prepare(
      `SELECT i.labels FROM track_issues_live i JOIN track_projects p ON p.id = i.project_id
       WHERE COALESCE(p.team_id, p.owner_id) = ? AND i.labels != '[]' AND ${vis.sql}`,
    )
    .all(workspaceId, ...vis.args)) as Array<{ labels: string }>;
  const counts = new Map<string, number>();
  for (const i of issues) for (const l of parseIssueLabels(i.labels)) counts.set(l.id, (counts.get(l.id) ?? 0) + 1);
  return rows.map((r) => ({ ...r, issue_count: counts.get(r.id) ?? 0 }));
}

export async function getLabel(workspaceId: string, id: string): Promise<TrackLabel | undefined> {
  return (await getDb()
    .prepare('SELECT * FROM track_labels WHERE id = ? AND workspace_id = ?')
    .get(id, workspaceId)) as TrackLabel | undefined;
}

async function getLabelByName(workspaceId: string, name: string): Promise<TrackLabel | undefined> {
  return (await getDb()
    .prepare('SELECT * FROM track_labels WHERE workspace_id = ? AND name = ? COLLATE NOCASE')
    .get(workspaceId, name.trim())) as TrackLabel | undefined;
}

export type LabelResult = { ok: true; label: TrackLabel } | { ok: false; reason: 'duplicate' | 'not_found' | 'invalid_parent' };

export async function createLabel(
  workspaceId: string,
  input: { name: string; color?: string; parentId?: string | null; projectId?: string | null },
): Promise<LabelResult> {
  const name = input.name.trim().slice(0, 50);
  if (await getLabelByName(workspaceId, name)) return { ok: false, reason: 'duplicate' };
  const parentId = input.parentId ? await validParent(workspaceId, input.parentId, null) : null;
  if (input.parentId && !parentId) return { ok: false, reason: 'not_found' };
  const id = crypto.randomUUID();
  try {
    await getDb()
      .prepare('INSERT INTO track_labels (id, workspace_id, name, color, parent_id, project_id) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, workspaceId, name, input.color ? safeLabelColor(input.color) : randomLabelColor(), parentId, input.projectId ?? null);
  } catch (err) {
    // Otro request creó el mismo nombre entre la búsqueda y el INSERT
    // (idx_track_labels_name): es un duplicado, no un error del servidor.
    if (/UNIQUE constraint failed/i.test(String((err as Error)?.message ?? err))) {
      return { ok: false, reason: 'duplicate' };
    }
    throw err;
  }
  return { ok: true, label: (await getLabel(workspaceId, id)) as TrackLabel };
}

/**
 * Padre válido para un label: del workspace, que no sea él mismo y que no sea
 * a su vez hijo (los grupos tienen un solo nivel, como en Linear).
 */
async function validParent(workspaceId: string, parentId: string, selfId: string | null): Promise<string | null> {
  if (parentId === selfId) return null;
  const parent = await getLabel(workspaceId, parentId);
  if (!parent || parent.parent_id) return null;
  if (selfId) {
    const kids = await getDb().prepare('SELECT 1 FROM track_labels WHERE parent_id = ? LIMIT 1').get(selfId);
    if (kids) return null;
  }
  return parent.id;
}

/**
 * ¿Quien mira puede crear labels generales del workspace? Todos menos los
 * invitados de Track (ellos solo usan los que ya hay). Sin persona (cron,
 * importador del sistema), sí.
 */
export async function canCreateWorkspaceLabels(workspaceId: string, personId?: string | null): Promise<boolean> {
  const who = personId ?? (await currentTrackViewer());
  return !who || !(await isGuest(workspaceId, who));
}

/** Busca por nombre (sin distinguir mayúsculas) o lo crea. */
export async function findOrCreateLabel(workspaceId: string, name: string, color?: string): Promise<TrackLabel> {
  const existing = await getLabelByName(workspaceId, name);
  if (existing) return existing;
  const res = await createLabel(workspaceId, { name, color });
  if (res.ok) return res.label;
  return (await getLabelByName(workspaceId, name)) as TrackLabel;
}

/**
 * UPDATE que reescribe, en un solo statement, la copia del label `labelId` en
 * los issues del workspace: SQLite lee y escribe el JSON de cada fila en el
 * mismo paso, así que no pisa una edición concurrente con un JSON leído antes
 * (como hacía el SELECT + un UPDATE por issue) y no queda a medias si se corta.
 * `replacement` = null lo quita; si no, lo reemplaza por {id, name, color}.
 */
function rewriteIssueLabelsStmt(
  workspaceId: string,
  labelId: string,
  replacement: { name: string; color: string } | null,
): InStatement {
  const item = replacement
    ? `CASE WHEN json_extract(j.value, '$.id') = ? THEN json_object('id', ?, 'name', ?, 'color', ?) ELSE json(j.value) END`
    : 'json(j.value)';
  const filter = replacement ? '' : `WHERE json_extract(j.value, '$.id') IS NOT ?`;
  const itemArgs = replacement ? [labelId, labelId, replacement.name, replacement.color] : [labelId];
  return {
    sql: `UPDATE track_issues SET labels = (
            SELECT json_group_array(json(x)) FROM (
              SELECT ${item} AS x FROM json_each(track_issues.labels) j ${filter} ORDER BY j.key
            )
          )
          WHERE labels LIKE ? AND json_valid(labels)
            AND project_id IN (SELECT id FROM track_projects WHERE COALESCE(team_id, owner_id) = ?)`,
    args: [...itemArgs, `%"id":"${labelId}"%`, workspaceId],
  };
}

export async function updateLabel(
  workspaceId: string,
  id: string,
  input: { name?: string; color?: string; parentId?: string | null; multiSelect?: boolean },
): Promise<LabelResult> {
  const existing = await getLabel(workspaceId, id);
  if (!existing) return { ok: false, reason: 'not_found' };
  if (input.multiSelect !== undefined) {
    await getDb().prepare('UPDATE track_labels SET multi_select = ? WHERE id = ?').run(input.multiSelect ? 1 : 0, id);
  }
  if (input.parentId !== undefined) {
    const parentId = input.parentId ? await validParent(workspaceId, input.parentId, id) : null;
    if (input.parentId && !parentId) return { ok: false, reason: 'invalid_parent' };
    await getDb().prepare('UPDATE track_labels SET parent_id = ? WHERE id = ?').run(parentId, id);
  }
  const name = input.name !== undefined ? input.name.trim().slice(0, 50) : existing.name;
  const color = safeLabelColor(input.color !== undefined ? input.color.trim() || existing.color : existing.color);
  if (name.toLowerCase() !== existing.name.toLowerCase()) {
    const clash = await getLabelByName(workspaceId, name);
    if (clash && clash.id !== id) return { ok: false, reason: 'duplicate' };
  }
  // El label y sus copias en los issues cambian en la misma transacción.
  try {
    await getClient().batch(
      [
        { sql: 'UPDATE track_labels SET name = ?, color = ? WHERE id = ?', args: [name, color, id] },
        rewriteIssueLabelsStmt(workspaceId, id, { name, color }),
      ],
      'write',
    );
  } catch (err) {
    if (/UNIQUE constraint failed/i.test(String((err as Error)?.message ?? err))) {
      return { ok: false, reason: 'duplicate' };
    }
    throw err;
  }
  return { ok: true, label: (await getLabel(workspaceId, id)) as TrackLabel };
}

export async function deleteLabel(workspaceId: string, id: string): Promise<boolean> {
  const existing = await getLabel(workspaceId, id);
  if (!existing) return false;
  await getClient().batch(
    [
      rewriteIssueLabelsStmt(workspaceId, id, null),
      { sql: 'UPDATE track_labels SET parent_id = NULL WHERE parent_id = ?', args: [id] },
      { sql: 'DELETE FROM track_labels WHERE id = ?', args: [id] },
    ],
    'write',
  );
  return true;
}

/**
 * Convierte los labels que llegan en un payload de issue a labels del
 * workspace: ids conocidos se respetan (con nombre y color actuales); ids
 * desconocidos o ajenos se resuelven por nombre (creándolos si hace falta).
 * Así los clientes viejos que mandan labels libres siguen funcionando.
 */
export async function normalizeIssueLabels(
  workspaceId: string,
  input: Array<{ id?: string; name?: string; color?: string }>,
  previousIds?: Iterable<string>,
): Promise<IssueLabel[]> {
  const out: IssueLabel[] = [];
  // Un invitado de Track nombra labels que ya existen; uno nuevo no se crea (se descarta).
  let create: boolean | null = null;
  for (const raw of input) {
    let label: TrackLabel | undefined;
    if (raw.id) label = await getLabel(workspaceId, raw.id);
    if (!label && raw.name?.trim()) {
      create ??= await canCreateWorkspaceLabels(workspaceId);
      label = create ? await findOrCreateLabel(workspaceId, raw.name, raw.color) : await getLabelByName(workspaceId, raw.name);
    }
    if (label && !out.some((l) => l.id === label!.id)) out.push({ id: label.id, name: label.name, color: label.color });
  }
  return enforceLabelGroups(workspaceId, out, previousIds);
}

/**
 * Un solo label por grupo de una opción (lib/track-label-groups): queda el
 * último. Con `previousIds` solo se tocan los grupos a los que se sumó uno.
 */
export async function enforceLabelGroups<T extends { id: string }>(
  workspaceId: string,
  labels: T[],
  previousIds?: Iterable<string>,
): Promise<T[]> {
  if (labels.length < 2) return labels;
  const ids = labels.map((l) => l.id);
  const ph = ids.map(() => '?').join(', ');
  // Los labels del issue y sus grupos (con multi_select).
  const rows = (await getDb()
    .prepare(
      `SELECT id, name, parent_id, multi_select FROM track_labels
       WHERE workspace_id = ? AND (id IN (${ph}) OR id IN (SELECT parent_id FROM track_labels WHERE workspace_id = ? AND id IN (${ph})))`,
    )
    .all(workspaceId, ...ids, workspaceId, ...ids)) as GroupableLabel[];
  return applyLabelGroups(labels, rows, previousIds);
}

/** Labels del workspace por id (descarta los que no pertenecen). */
export async function labelsByIds(workspaceId: string, ids: string[]): Promise<IssueLabel[]> {
  if (ids.length === 0) return [];
  const ph = ids.map(() => '?').join(', ');
  const rows = (await getDb()
    .prepare(`SELECT id, name, color FROM track_labels WHERE workspace_id = ? AND id IN (${ph})`)
    .all(workspaceId, ...ids)) as IssueLabel[];
  return rows;
}
