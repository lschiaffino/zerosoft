/**
 * Track — edición masiva y triage.
 *
 * Edición masiva: cada issue se valida contra el workspace del usuario (los
 * ajenos se saltean como not_found) y los valores dependientes del proyecto
 * (status, cycle, assignee) contra el proyecto de cada issue. Se aplica con
 * updateIssue para conservar actividad y notificaciones.
 *
 * Triage: los issues creados desde afuera con triage activo quedan con
 * triage = 1, fuera de las listas, hasta que alguien los acepta (con un
 * status), los rechaza (pasan a cancelado) o los marca como duplicados.
 */
import { getDb } from './db';
import type { TrackProjectRow } from './db';
import {
  canAccessTrackProject,
  deleteIssueTree,
  getIssue,
  getProject,
  listProjectMembers,
  listProjectTriageIssues,
  updateIssue,
  type TrackIssueWithStatus,
} from './track-data';
import { enforceLabelGroups, labelsByIds, parseIssueLabels, projectWorkspaceId } from './track-labels';
import { currentTrackViewer, projectVisibleTo } from './track-access';
import { markIssueDuplicate } from './track-duplicates';
import { startAssigneeFor } from './track-user-prefs';
import type { BulkIssuesPayload, IssueUpdatePayload, TriageActionPayload } from './track-schema';

export interface BulkResult {
  updated: string[];
  skipped: Array<{ id: string; reason: string }>;
}

interface Scope {
  teamId: string | null;
  ownerId: string;
  actorId: string;
}

async function accessible(
  issueId: string,
  scope: Scope,
  cache: Map<string, TrackProjectRow | null>,
): Promise<{ issue: TrackIssueWithStatus; project: TrackProjectRow } | null> {
  const issue = await getIssue(issueId);
  if (!issue) return null;
  if (!cache.has(issue.project_id)) {
    const p = await getProject(issue.project_id);
    cache.set(issue.project_id, p && (await canAccessTrackProject(p, scope.teamId, scope.ownerId)) ? p : null);
  }
  const project = cache.get(issue.project_id);
  return project ? { issue, project } : null;
}

export type IssueRefError = 'invalid_status' | 'invalid_cycle' | 'invalid_assignee' | 'invalid_parent' | 'invalid_milestone' | 'invalid_plan' | 'invalid_release';

/**
 * Valida las referencias de un payload de issue contra su proyecto: el status
 * y el cycle tienen que ser del mismo proyecto, el assignee un miembro del
 * proyecto y el parent un issue del mismo workspace que no genere un ciclo
 * (el issue no puede quedar colgado de sí mismo ni de un descendiente).
 * Devuelve el primer error o null. `issueId` es el issue que se edita (no se
 * pasa al crear). `members` cachea los miembros por proyecto entre llamadas.
 */
export async function validateIssueRefs(
  project: TrackProjectRow,
  refs: {
    statusId?: string | null;
    cycleId?: string | null;
    assigneeId?: string | null;
    parentId?: string | null;
    milestoneId?: string | null;
    planId?: string | null;
    releaseId?: string | null;
  },
  opts: { ownerId: string; issueId?: string; members?: Map<string, Set<string>> },
): Promise<IssueRefError | null> {
  const db = getDb();
  if (refs.planId) {
    // El project tiene que ser del mismo workspace que el team del issue.
    const ok = project.team_id
      ? await db.prepare('SELECT id FROM track_plans WHERE id = ? AND team_id = ?').get(refs.planId, project.team_id)
      : await db.prepare('SELECT id FROM track_plans WHERE id = ? AND team_id IS NULL AND owner_id = ?').get(refs.planId, project.owner_id);
    if (!ok) return 'invalid_plan';
  }
  if (refs.statusId) {
    const ok = await db
      .prepare('SELECT id FROM track_statuses WHERE id = ? AND project_id = ?')
      .get(refs.statusId, project.id);
    if (!ok) return 'invalid_status';
  }
  if (refs.cycleId) {
    const ok = await db
      .prepare('SELECT id FROM track_cycles WHERE id = ? AND project_id = ?')
      .get(refs.cycleId, project.id);
    if (!ok) return 'invalid_cycle';
  }
  if (refs.releaseId) {
    // Un release es del team: el issue solo entra a uno de su propio team.
    const ok = await db.prepare('SELECT id FROM track_releases WHERE id = ? AND project_id = ?').get(refs.releaseId, project.id);
    if (!ok) return 'invalid_release';
  }
  if (refs.milestoneId) {
    const ok = await db
      .prepare('SELECT id FROM track_milestones WHERE id = ? AND project_id = ?')
      .get(refs.milestoneId, project.id);
    if (!ok) return 'invalid_milestone';
  }
  if (refs.assigneeId) {
    const members = opts.members ?? new Map<string, Set<string>>();
    if (!members.has(project.id)) {
      const list = await listProjectMembers(project.id, opts.ownerId);
      members.set(project.id, new Set(list.map((m) => m.id)));
    }
    if (!members.get(project.id)!.has(refs.assigneeId)) return 'invalid_assignee';
  }
  if (refs.parentId) {
    if (refs.parentId === opts.issueId) return 'invalid_parent';
    const parent = await getIssue(refs.parentId);
    const parentProject = parent
      ? parent.project_id === project.id
        ? project
        : await getProject(parent.project_id)
      : undefined;
    if (!parent || !parentProject || projectWorkspaceId(parentProject) !== projectWorkspaceId(project)) {
      return 'invalid_parent';
    }
    // El padre tiene que ser de un equipo que la persona ve (privados e invitados).
    if (parentProject.id !== project.id) {
      const viewer = await currentTrackViewer();
      if (viewer && !(await projectVisibleTo(parentProject.id, viewer))) return 'invalid_parent';
    }
    if (opts.issueId) {
      // Subir por la cadena de padres: si aparece el issue editado, sería un ciclo.
      const seen = new Set<string>();
      let current: string | null = parent.parent_id;
      while (current && !seen.has(current)) {
        if (current === opts.issueId) return 'invalid_parent';
        seen.add(current);
        const row = (await db.prepare('SELECT parent_id FROM track_issues_live WHERE id = ?').get(current)) as
          | { parent_id: string | null }
          | undefined;
        current = row?.parent_id ?? null;
      }
    }
  }
  return null;
}

export async function bulkEditIssues(payload: BulkIssuesPayload, scope: Scope): Promise<BulkResult> {
  const result: BulkResult = { updated: [], skipped: [] };
  const projects = new Map<string, TrackProjectRow | null>();
  const members = new Map<string, Set<string>>();
  const ids = Array.from(new Set(payload.issueIds));
  // Subtasks que ya se borraron junto con un padre seleccionado.
  const deleted = new Set<string>();

  for (const id of ids) {
    if (deleted.has(id)) {
      result.updated.push(id);
      continue;
    }
    const found = await accessible(id, scope, projects);
    if (!found) {
      result.skipped.push({ id, reason: 'not_found' });
      continue;
    }
    const { issue, project } = found;

    if (payload.action === 'delete') {
      for (const gone of await deleteIssueTree(issue.id)) deleted.add(gone);
      result.updated.push(issue.id);
      continue;
    }

    const p = payload.patch;
    const invalid = await validateIssueRefs(project, p, { ownerId: scope.ownerId, members });
    if (invalid) {
      result.skipped.push({ id, reason: invalid });
      continue;
    }
    const patch: IssueUpdatePayload = {};
    if (p.statusId !== undefined) patch.statusId = p.statusId;
    if (p.cycleId !== undefined) patch.cycleId = p.cycleId;
    if (p.assigneeId !== undefined) patch.assigneeId = p.assigneeId;
    else {
      // Preferencia de la persona: pasar a en curso un issue sin nadie se lo asigna (como Linear).
      const me = await startAssigneeFor(issue, p, scope.actorId, scope.ownerId);
      if (me) patch.assigneeId = me;
    }
    if (p.priority !== undefined) patch.priority = p.priority;
    if (p.releaseId !== undefined) patch.releaseId = p.releaseId;
    if (p.addLabelIds?.length || p.removeLabelIds?.length) {
      const ws = projectWorkspaceId(project);
      const add = ws ? await labelsByIds(ws, p.addLabelIds ?? []) : [];
      // Labels borrados o de otro workspace: no se cuenta como actualizado.
      if (p.addLabelIds?.length && add.length === 0) {
        result.skipped.push({ id, reason: 'invalid_label' });
        continue;
      }
      const remove = new Set(p.removeLabelIds ?? []);
      const before = parseIssueLabels(issue.labels);
      let current = before.filter((l) => !remove.has(l.id));
      const kept = current.length;
      for (const l of add) if (!current.some((c) => c.id === l.id)) current.push(l);
      // En un grupo de una opción el nuevo reemplaza al que estaba (antes de mirar el tope).
      if (ws) current = await enforceLabelGroups(ws, current, before.map((l) => l.id));
      // Si el label nuevo no entra (tope de 10) no se recorta en silencio
      // contándolo como actualizado: se informa como salteado.
      if (current.length > 10 && current.length > kept) {
        result.skipped.push({ id, reason: 'too_many_labels' });
        continue;
      }
      patch.labels = current.slice(0, 10);
    }
    await updateIssue(issue.id, patch, scope.actorId);
    result.updated.push(issue.id);
  }
  return result;
}

// ---------- Triage ----------

/** Cola de triage sin los pospuestos (snooze, lib/track-triage.ts); con `snoozed` solo los pospuestos. */
export async function listTriageIssues(projectId: string, opts: { snoozed?: boolean } = {}): Promise<TrackIssueWithStatus[]> {
  const all = await listProjectTriageIssues(projectId, 200);
  const { listTriageSnoozes } = await import('./track-triage');
  const snoozes = await listTriageSnoozes(projectId);
  return all.filter((i) => (opts.snoozed ? snoozes.has(i.id) : !snoozes.has(i.id)));
}

export async function countTriage(projectId: string): Promise<number> {
  return (
    (await getDb()
      .prepare('SELECT COUNT(*) AS c FROM track_issues_live WHERE project_id = ? AND triage = 1')
      .get(projectId)) as { c: number }
  ).c;
}

export type TriageResult =
  | { ok: true; issue: TrackIssueWithStatus }
  | { ok: false; reason: 'not_in_triage' | 'invalid_status' | 'invalid_duplicate' | 'no_cancelled_status' };

async function firstStatusOf(projectId: string, category: string): Promise<string | null> {
  const row = (await getDb()
    .prepare('SELECT id FROM track_statuses WHERE project_id = ? AND category = ? ORDER BY position ASC LIMIT 1')
    .get(projectId, category)) as { id: string } | undefined;
  return row?.id ?? null;
}

/**
 * Busca un issue por identifier (sin distinguir mayúsculas) en cualquier
 * proyecto del workspace al que pertenece `projectId`. Si hay más de uno
 * con ese identifier devuelve undefined.
 */
export async function findWorkspaceIssueByIdentifier(
  projectId: string,
  identifier: string,
): Promise<TrackIssueWithStatus | undefined> {
  const project = await getProject(projectId);
  const ws = project ? projectWorkspaceId(project) : null;
  if (!ws) return undefined;
  const rows = (await getDb()
    .prepare(
      `SELECT i.id FROM track_issues_live i JOIN track_projects p ON p.id = i.project_id
       WHERE COALESCE(p.team_id, p.owner_id) = ? AND UPPER(i.identifier) = ? LIMIT 2`,
    )
    .all(ws, identifier.trim().toUpperCase())) as Array<{ id: string }>;
  // Datos viejos pueden tener el mismo identifier en dos proyectos (un slug
  // reusado): ante la ambigüedad no se elige uno cualquiera.
  return rows.length === 1 ? getIssue(rows[0].id) : undefined;
}

/**
 * Saca el issue de triage de forma atómica. Devuelve false si otro request ya
 * lo resolvió (la copia que leyó el llamador puede estar vieja). También lo usa
 * el PATCH del detalle: asignar o cambiar el status acepta el issue.
 */
export async function claimTriage(issueId: string): Promise<boolean> {
  const res = await getDb()
    .prepare(
      "UPDATE track_issues SET triage = 0, triage_resolved_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND triage = 1",
    )
    .run(issueId);
  return res.changes > 0;
}

/**
 * Resuelve un issue en triage. El llamador ya validó que el issue es del
 * workspace del usuario. Para duplicate, el original tiene que ser del mismo
 * workspace y no estar en triage.
 */
export async function resolveTriage(
  issue: TrackIssueWithStatus,
  action: TriageActionPayload,
  actorId: string,
): Promise<TriageResult> {
  if (!issue.triage) return { ok: false, reason: 'not_in_triage' };
  const db = getDb();

  if (action.action === 'accept') {
    let statusId = action.statusId ?? null;
    if (statusId) {
      const ok = await db
        .prepare('SELECT id FROM track_statuses WHERE id = ? AND project_id = ?')
        .get(statusId, issue.project_id);
      if (!ok) return { ok: false, reason: 'invalid_status' };
    } else {
      statusId = (await firstStatusOf(issue.project_id, 'todo')) ?? issue.status_id;
    }
    if (!(await claimTriage(issue.id))) return { ok: false, reason: 'not_in_triage' };
    if (statusId && statusId !== issue.status_id) await updateIssue(issue.id, { statusId }, actorId);
    // Un pedido de Slack aceptado sin cambio de estado: su hilo se entera igual (si cambió, lo avisa el cambio).
    else await (await import('./track-slack-asks')).askAccepted(issue.id);
    return { ok: true, issue: (await getIssue(issue.id)) as TrackIssueWithStatus };
  }

  if (action.action === 'duplicate') {
    const original = action.duplicateOfId
      ? await getIssue(action.duplicateOfId)
      : action.duplicateOfIdentifier
        ? await findWorkspaceIssueByIdentifier(issue.project_id, action.duplicateOfIdentifier)
        : undefined;
    if (original?.id === issue.id) return { ok: false, reason: 'invalid_duplicate' };
    const [a, b] = await Promise.all([
      getProject(issue.project_id),
      original ? getProject(original.project_id) : Promise.resolve(undefined),
    ]);
    if (!original || original.triage || !a || !b || projectWorkspaceId(a) !== projectWorkspaceId(b)) {
      return { ok: false, reason: 'invalid_duplicate' };
    }
    // El original tiene que ser de un equipo que la persona ve.
    if (b.id !== a.id) {
      const viewer = await currentTrackViewer();
      if (viewer && !(await projectVisibleTo(b.id, viewer))) return { ok: false, reason: 'invalid_duplicate' };
    }
    // Como Linear: el estado Duplicate del team, la relación, suscriptos y pedidos al original (lib/track-duplicates).
    const fresh = await getIssue(issue.id);
    if (!fresh?.triage) return { ok: false, reason: 'not_in_triage' };
    const marked = await markIssueDuplicate(issue.id, original.id, actorId);
    if (!marked.ok) return { ok: false, reason: marked.reason === 'not_in_triage' || marked.reason === 'busy' ? 'not_in_triage' : 'invalid_duplicate' };
    return { ok: true, issue: marked.issue };
  }

  const cancelled = await firstStatusOf(issue.project_id, 'cancelled');
  if (!cancelled) return { ok: false, reason: 'no_cancelled_status' };
  if (!(await claimTriage(issue.id))) return { ok: false, reason: 'not_in_triage' };
  await updateIssue(issue.id, { statusId: cancelled }, actorId);
  return { ok: true, issue: (await getIssue(issue.id)) as TrackIssueWithStatus };
}
