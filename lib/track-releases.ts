/**
 * Track — Releases, como en Linear: una versión de un team (nombre, versión,
 * fecha objetivo y estado planned / in_progress / released) con sus issues,
 * su avance y notas generadas de los títulos (editables).
 *
 * Un release es de un team y se ve con las mismas reglas que el team (privados
 * e invitados, lib/track-access): quien no ve el team no ve el release ni sus
 * issues. Un issue va en un release de su propio team, uno a la vez
 * (track_issues.release_id); mover el issue de team lo saca del release.
 *
 * Entran solos los issues de un PR vinculado que se mergea (GitHub), al
 * release en curso del team (el primero "in progress"; si no hay, el
 * "planned" con la fecha más cercana) que tenga esa opción prendida.
 */
import { getDb } from './db';
import type { TrackProjectRow } from './db';
import { canAccessTrackProject, getIssue, getProject, projectScope, updateIssue, type TrackIssueWithStatus } from './track-data';
export { generateReleaseNotes, type NotesLabels } from './track-release-notes';

export const RELEASE_STATUSES = ['planned', 'in_progress', 'released'] as const;
export type ReleaseStatus = (typeof RELEASE_STATUSES)[number];

export interface TrackRelease {
  id: string;
  project_id: string;
  name: string;
  version: string;
  target_date: string | null;
  status: ReleaseStatus;
  released_at: string | null;
  /** null = notas generadas de los títulos. */
  notes: string | null;
  auto_github: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface TrackReleaseWithProgress extends TrackRelease {
  team_name: string;
  team_key: string;
  total: number;
  done: number;
  cancelled: number;
}

export class ReleaseError extends Error {
  constructor(
    public code: 'not_found' | 'invalid_team' | 'invalid_issue' | 'invalid_release',
    public status: number,
  ) {
    super(code);
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

const PROGRESS_SQL = `
  (SELECT COUNT(*) FROM track_issues_live i WHERE i.release_id = r.id) AS total,
  (SELECT COUNT(*) FROM track_issues_live i JOIN track_statuses s ON s.id = i.status_id WHERE i.release_id = r.id AND s.category = 'done') AS done,
  (SELECT COUNT(*) FROM track_issues_live i JOIN track_statuses s ON s.id = i.status_id WHERE i.release_id = r.id AND s.category = 'cancelled') AS cancelled`;

/** Avance como Linear: terminados sobre lo que no se canceló (0 a 100). */
export function releaseProgress(r: Pick<TrackReleaseWithProgress, 'total' | 'done' | 'cancelled'>): number {
  const scope = Number(r.total) - Number(r.cancelled);
  return scope > 0 ? Math.round((Number(r.done) / scope) * 100) : 0;
}

/** Releases de los teams que la persona ve en el workspace (o de uno). */
export async function listReleases(
  teamId: string | null,
  ownerId: string,
  opts: { projectId?: string; status?: ReleaseStatus } = {},
): Promise<TrackReleaseWithProgress[]> {
  const scope = await projectScope(teamId, ownerId, 'p');
  const where = [scope.where];
  const args: Array<string> = [...scope.args];
  if (opts.projectId) {
    where.push('r.project_id = ?');
    args.push(opts.projectId);
  }
  if (opts.status) {
    where.push('r.status = ?');
    args.push(opts.status);
  }
  return (await getDb()
    .prepare(
      `SELECT r.*, p.name AS team_name, p.slug AS team_key, ${PROGRESS_SQL}
       FROM track_releases r JOIN track_projects p ON p.id = r.project_id
       WHERE ${where.join(' AND ')}
       ORDER BY CASE r.status WHEN 'in_progress' THEN 0 WHEN 'planned' THEN 1 ELSE 2 END,
         CASE WHEN r.status = 'released' THEN r.released_at END DESC,
         r.target_date IS NULL, r.target_date ASC, r.created_at DESC
       LIMIT 500`,
    )
    .all(...args)) as TrackReleaseWithProgress[];
}

export async function getRelease(id: string): Promise<TrackRelease | undefined> {
  return (await getDb().prepare('SELECT * FROM track_releases WHERE id = ?').get(id)) as TrackRelease | undefined;
}

/** El release, si la persona ve su team en este workspace; si no, undefined (404, sin decir si existe). */
export async function getAccessibleRelease(
  id: string,
  teamId: string | null,
  ownerId: string,
): Promise<{ release: TrackReleaseWithProgress; project: TrackProjectRow } | undefined> {
  const release = (await getDb()
    .prepare(`SELECT r.*, p.name AS team_name, p.slug AS team_key, ${PROGRESS_SQL} FROM track_releases r JOIN track_projects p ON p.id = r.project_id WHERE r.id = ?`)
    .get(id)) as TrackReleaseWithProgress | undefined;
  if (!release) return undefined;
  const project = await getProject(release.project_id);
  if (!project || !(await canAccessTrackProject(project, teamId, ownerId))) return undefined;
  return { release, project };
}

export interface ReleaseInput {
  name?: string;
  version?: string;
  targetDate?: string | null;
  status?: ReleaseStatus;
  /** null vuelve a las notas generadas. */
  notes?: string | null;
  autoGithub?: boolean;
}

export async function createRelease(projectId: string, actorId: string, input: ReleaseInput & { name: string }): Promise<TrackRelease> {
  const id = crypto.randomUUID();
  const now = nowIso();
  const status = input.status ?? 'planned';
  await getDb()
    .prepare(
      `INSERT INTO track_releases (id, project_id, name, version, target_date, status, released_at, notes, auto_github, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      projectId,
      input.name.trim(),
      (input.version ?? '').trim(),
      input.targetDate ?? null,
      status,
      status === 'released' ? now : null,
      input.notes ?? null,
      input.autoGithub === false ? 0 : 1,
      actorId,
      now,
      now,
    );
  return (await getRelease(id)) as TrackRelease;
}

export async function updateRelease(id: string, input: ReleaseInput): Promise<TrackRelease | undefined> {
  const existing = await getRelease(id);
  if (!existing) return undefined;
  const fields: string[] = [];
  const args: Array<string | number | null> = [];
  if (input.name !== undefined) {
    fields.push('name = ?');
    args.push(input.name.trim());
  }
  if (input.version !== undefined) {
    fields.push('version = ?');
    args.push(input.version.trim());
  }
  if (input.targetDate !== undefined) {
    fields.push('target_date = ?');
    args.push(input.targetDate);
  }
  if (input.status !== undefined && input.status !== existing.status) {
    fields.push('status = ?', 'released_at = ?');
    args.push(input.status, input.status === 'released' ? nowIso() : null);
  }
  if (input.notes !== undefined) {
    fields.push('notes = ?');
    args.push(input.notes === null ? null : input.notes);
  }
  if (input.autoGithub !== undefined) {
    fields.push('auto_github = ?');
    args.push(input.autoGithub ? 1 : 0);
  }
  if (fields.length === 0) return existing;
  fields.push('updated_at = ?');
  args.push(nowIso());
  await getDb().prepare(`UPDATE track_releases SET ${fields.join(', ')} WHERE id = ?`).run(...args, id);
  return getRelease(id);
}

/** Borra el release; sus issues quedan sin release. */
export async function deleteRelease(id: string): Promise<boolean> {
  const db = getDb();
  // Primero el release (la FK deja release_id en NULL) y después la limpieza: un issue que entró
  // en el medio (un merge de GitHub) no queda apuntando a un release que ya no existe.
  const res = await db.prepare('DELETE FROM track_releases WHERE id = ?').run(id);
  await db.prepare("UPDATE track_issues SET release_id = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE release_id = ?").run(id);
  return res.changes > 0;
}

/** Issues del release (todos los del team del release: quien ve el release los ve). */
export async function listReleaseIssues(releaseId: string): Promise<TrackIssueWithStatus[]> {
  const { issueSelect } = await import('./track-data');
  return (await getDb()
    .prepare(`${issueSelect('WHERE i.release_id = ?')} ORDER BY i.created_at ASC LIMIT 1000`)
    .all(releaseId)) as TrackIssueWithStatus[];
}

/**
 * Suma o saca issues del release. Solo issues del mismo team del release que
 * la persona ve; los demás se informan como salteados.
 */
export async function setReleaseIssues(
  release: TrackRelease,
  issueIds: string[],
  attach: boolean,
  actorId: string,
): Promise<{ updated: string[]; skipped: string[] }> {
  const out = { updated: [] as string[], skipped: [] as string[] };
  for (const id of Array.from(new Set(issueIds)).slice(0, 200)) {
    const issue = await getIssue(id);
    if (!issue || issue.project_id !== release.project_id) {
      out.skipped.push(id);
      continue;
    }
    if (!attach && issue.release_id !== release.id) {
      out.skipped.push(id);
      continue;
    }
    await updateIssue(id, { releaseId: attach ? release.id : null }, actorId);
    out.updated.push(id);
  }
  return out;
}

/**
 * Un PR vinculado se mergeó: el issue entra al release en curso de su team
 * (si no tiene uno y el release acepta los de GitHub). Devuelve el release.
 */
export async function attachMergedIssue(issueId: string, actorId: string): Promise<string | null> {
  const issue = await getIssue(issueId);
  if (!issue || issue.release_id) return null;
  // El release en curso del team (el primero "in progress"; si no hay, el planeado más cercano).
  // Si ese no acepta los de GitHub, no entra a ninguno (no salta a uno futuro).
  const target = (await getDb()
    .prepare(
      `SELECT id, auto_github FROM track_releases
       WHERE project_id = ? AND status IN ('in_progress', 'planned')
       ORDER BY CASE status WHEN 'in_progress' THEN 0 ELSE 1 END, target_date IS NULL, target_date ASC, created_at ASC
       LIMIT 1`,
    )
    .get(issue.project_id)) as { id: string; auto_github: number } | undefined;
  if (!target || !Number(target.auto_github)) return null;
  // Compare-and-set: dos entregas del mismo merge no lo suman dos veces.
  const res = await getDb()
    .prepare("UPDATE track_issues SET release_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND release_id IS NULL")
    .run(target.id, issueId);
  if (res.changes === 0) return null;
  const { createIssueActivity } = await import('./track-data');
  const name = ((await getDb().prepare('SELECT name, version FROM track_releases WHERE id = ?').get(target.id)) as { name: string; version: string } | undefined);
  await createIssueActivity(issueId, actorId, 'cycle_change', {
    field: 'release',
    from: '',
    to: [name?.name, name?.version].filter(Boolean).join(' '),
    via: 'github',
  });
  return target.id;
}

export interface ReleaseOptionRow {
  id: string;
  name: string;
  version: string;
  status: ReleaseStatus;
  project_id: string;
  team_name: string;
}

/** Releases para los selectores (el issue, la paleta, filtros), sin conteos: los abiertos primero. */
export async function listReleaseOptions(teamId: string | null, ownerId: string): Promise<ReleaseOptionRow[]> {
  const scope = await projectScope(teamId, ownerId, 'p');
  return (await getDb()
    .prepare(
      `SELECT r.id, r.name, r.version, r.status, r.project_id, p.name AS team_name
       FROM track_releases r JOIN track_projects p ON p.id = r.project_id
       WHERE ${scope.where}
       ORDER BY CASE r.status WHEN 'in_progress' THEN 0 WHEN 'planned' THEN 1 ELSE 2 END, r.target_date IS NULL, r.target_date ASC, r.created_at DESC
       LIMIT 500`,
    )
    .all(...scope.args)) as ReleaseOptionRow[];
}

// ---------- Desde el CI (como el CLI linear-release) ----------

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Identificadores del team (WEB-12) que aparecen en textos del CI: mensajes de
 * commit, nombres de rama (lauta/web-12-fix) o títulos de PR. Sin distinguir
 * mayúsculas; la clave no puede venir pegada a otra letra o número (XWEB-12 no
 * cuenta) ni el número seguir con otro dígito. Devuelve WEB-12, sin repetir.
 */
export function extractIssueIdentifiers(texts: readonly string[], teamKey: string): string[] {
  const key = teamKey.trim();
  if (!key) return [];
  const re = new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(key)}-(\\d{1,9})(?![0-9])`, 'gi');
  const out = new Set<string>();
  for (const text of texts) {
    for (const m of String(text).matchAll(re)) out.add(`${key.toUpperCase()}-${Number(m[1])}`);
  }
  return [...out];
}

export interface CiSyncInput {
  /** Versión del release (v2.4.0, el SHA corto...). Sin versión, el release abierto del team. */
  version?: string;
  name?: string;
  /** Identificadores (WEB-12) o ids de issues. */
  issues?: string[];
  /** Mensajes de commit, ramas o títulos de PR donde buscar identificadores del team. */
  commits?: string[];
  status?: ReleaseStatus;
  /** Al pasar a released, los issues sin terminar van al próximo release (por defecto sí, como Linear). */
  moveOpenIssues?: boolean;
}

export interface CiSyncResult {
  release: TrackRelease;
  created: boolean;
  added: string[];
  alreadyIn: string[];
  notFound: string[];
  /** Issues sin terminar que pasaron a otro release al publicarlo. */
  moved: string[];
  movedTo: string | null;
}

const OPEN_RELEASE_ORDER = `CASE status WHEN 'in_progress' THEN 0 ELSE 1 END, target_date IS NULL, target_date ASC, created_at ASC`;

/** El release del team con esa versión, o el abierto (in progress primero, después el planeado más cercano). */
async function findCiRelease(projectId: string, version: string | undefined): Promise<TrackRelease | undefined> {
  if (version) {
    return (await getDb()
      .prepare('SELECT * FROM track_releases WHERE project_id = ? AND version = ? ORDER BY created_at DESC LIMIT 1')
      .get(projectId, version)) as TrackRelease | undefined;
  }
  return (await getDb()
    .prepare(`SELECT * FROM track_releases WHERE project_id = ? AND status IN ('in_progress', 'planned') ORDER BY ${OPEN_RELEASE_ORDER} LIMIT 1`)
    .get(projectId)) as TrackRelease | undefined;
}

/** Issue del team por id, identificador actual o alias (uno de antes de cambiar la clave del team). */
async function findTeamIssueId(projectId: string, ref: string): Promise<string | undefined> {
  const r = ref.trim();
  if (!r) return undefined;
  const db = getDb();
  const row = (await db
    .prepare('SELECT id FROM track_issues_live WHERE project_id = ? AND (id = ? OR identifier = ?) LIMIT 1')
    .get(projectId, r, r.toUpperCase())) as { id: string } | undefined;
  if (row) return row.id;
  const alias = (await db
    .prepare(
      'SELECT a.issue_id AS id FROM track_issue_aliases a JOIN track_issues_live i ON i.id = a.issue_id WHERE a.project_id = ? AND a.identifier = ? AND i.project_id = ? LIMIT 1',
    )
    .get(projectId, r.toUpperCase(), projectId)) as { id: string } | undefined;
  return alias?.id;
}

/**
 * Un deploy avisado desde el CI: busca o crea el release (por versión, o el
 * abierto del team), le suma los issues nombrados o mencionados en los commits
 * y, si se pide, lo marca publicado y pasa lo que quedó sin terminar al
 * próximo release abierto del team. Un issue que ya está en un release
 * publicado no se mueve (salió en esa versión). Quien llama ya comprobó el
 * acceso al team.
 */
export async function syncReleaseFromCi(project: TrackProjectRow, actorId: string, input: CiSyncInput): Promise<CiSyncResult> {
  const version = input.version?.trim() || undefined;
  const name = input.name?.trim() || undefined;
  let release = await findCiRelease(project.id, version);
  let created = false;
  if (!release) {
    if (!version && !name) throw new ReleaseError('not_found', 404);
    release = await createRelease(project.id, actorId, {
      name: name ?? (version as string),
      version: version ?? '',
      status: input.status === 'planned' ? 'planned' : 'in_progress',
    });
    created = true;
  } else if (name && name !== release.name) {
    release = (await updateRelease(release.id, { name })) ?? release;
  }

  const refs = [...(input.issues ?? []), ...extractIssueIdentifiers(input.commits ?? [], project.slug)];
  const out: CiSyncResult = { release, created, added: [], alreadyIn: [], notFound: [], moved: [], movedTo: null };
  const seen = new Set<string>();
  for (const ref of refs.slice(0, 500)) {
    if (out.added.length >= 200) break;
    const id = await findTeamIssueId(project.id, ref);
    if (!id) {
      if (!out.notFound.includes(ref)) out.notFound.push(ref);
      continue;
    }
    if (seen.has(id)) continue;
    seen.add(id);
    const issue = await getIssue(id);
    if (!issue) continue;
    if (issue.release_id === release.id) {
      out.alreadyIn.push(issue.identifier);
      continue;
    }
    if (issue.release_id && (await getRelease(issue.release_id))?.status === 'released') {
      out.alreadyIn.push(issue.identifier);
      continue;
    }
    await updateIssue(id, { releaseId: release.id }, actorId);
    out.added.push(issue.identifier);
  }

  if (input.status && input.status !== release.status) {
    release = (await updateRelease(release.id, { status: input.status })) ?? release;
    if (input.status === 'released' && input.moveOpenIssues !== false) {
      const next = (await getDb()
        .prepare(`SELECT id FROM track_releases WHERE project_id = ? AND id != ? AND status IN ('in_progress', 'planned') ORDER BY ${OPEN_RELEASE_ORDER} LIMIT 1`)
        .get(project.id, release.id)) as { id: string } | undefined;
      if (next) {
        const open = (await getDb()
          .prepare(
            `SELECT i.id, i.identifier FROM track_issues_live i JOIN track_statuses s ON s.id = i.status_id
             WHERE i.release_id = ? AND s.category NOT IN ('done', 'cancelled') LIMIT 500`,
          )
          .all(release.id)) as Array<{ id: string; identifier: string }>;
        for (const o of open) {
          await updateIssue(o.id, { releaseId: next.id }, actorId);
          out.moved.push(o.identifier);
        }
        out.movedTo = next.id;
      }
    }
  }
  out.release = release;
  return out;
}
