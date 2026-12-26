import { getDb } from '@/lib/db';
import { descriptionToText } from '@/lib/track-api';
import { canAccessTrackProject, getProject, updateIssue, type TrackIssueWithStatus } from '@/lib/track-data';
import { createPlan, logEvent, type TrackPlanRow, type WorkspaceScope } from '@/lib/track-plans';
import type { PlanCreatePayload } from '@/lib/track-planning-schema';

/**
 * "Convertir en project" (como Linear): un issue que creció demasiado pasa a
 * ser un project. El project toma el título, la descripción, el responsable
 * (como lead), la prioridad, las fechas y el team del issue; el issue y sus
 * sub-issues quedan dentro del project como issues sueltos (se corta la
 * relación padre-hijo, también la del issue con su propio padre) y cada cambio queda en la actividad de cada issue.
 */

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Inicio y fin del project a partir de las fechas del issue: solo días válidos y en orden. */
export function planDatesFromIssue(start: string | null | undefined, due: string | null | undefined): { startDate: string | null; targetDate: string | null } {
  const s = start ? start.slice(0, 10) : '';
  const d = due ? due.slice(0, 10) : '';
  const startDate = DAY.test(s) ? s : null;
  const targetDate = DAY.test(d) ? d : null;
  if (startDate && targetDate && startDate > targetDate) return { startDate: null, targetDate };
  return { startDate, targetDate };
}

/** Nombre del project: el título del issue en una línea, recortado al largo máximo de un project (200). */
export function planNameFromIssue(title: string): string {
  const name = title.trim().replace(/\s+/g, ' ');
  return name.length > 200 ? `${name.slice(0, 199).trimEnd()}…` : name;
}

/** Lo que el project hereda del issue. */
export function planPayloadFromIssue(
  issue: Pick<TrackIssueWithStatus, 'title' | 'description' | 'priority' | 'assignee_id' | 'project_id' | 'start_date' | 'due_date'>,
): PlanCreatePayload {
  return {
    name: planNameFromIssue(issue.title),
    description: descriptionToText(issue.description).slice(0, 20_000),
    status: 'planned',
    priority: issue.priority ?? 'none',
    leadId: issue.assignee_id ?? null,
    leadTeamId: issue.project_id,
    teamIds: [issue.project_id],
    ...planDatesFromIssue(issue.start_date, issue.due_date),
  };
}

export type ConvertResult = { ok: true; plan: TrackPlanRow; moved: number } | { ok: false; error: string };

/**
 * Convierte el issue (que el llamador ya sabe accesible) en un project del
 * workspace. Los sub-issues de teams que la persona no ve quedan como están.
 */
export async function convertIssueToProject(issue: TrackIssueWithStatus, scope: WorkspaceScope, actorId: string): Promise<ConvertResult> {
  const payload = planPayloadFromIssue(issue);
  let res = await createPlan(scope, actorId, payload);
  // Un responsable que ya no es miembro no frena la conversión: el project queda sin lead.
  if (!res.ok && res.error === 'invalid_lead') res = await createPlan(scope, actorId, { ...payload, leadId: null });
  if (!res.ok) return { ok: false, error: res.error };
  const plan = res.plan;

  const children = (await getDb()
    .prepare('SELECT id, project_id FROM track_issues_live WHERE parent_id = ? AND archived_at IS NULL ORDER BY created_at')
    .all(issue.id)) as Array<{ id: string; project_id: string }>;
  const seen = new Map<string, boolean>();
  const visible = async (projectId: string) => {
    if (!seen.has(projectId)) {
      const p = await getProject(projectId);
      seen.set(projectId, Boolean(p && (await canAccessTrackProject(p, scope.teamId, scope.ownerId))));
    }
    return seen.get(projectId) === true;
  };

  let moved = 0;
  // El issue también queda suelto: si era sub-issue de otro, deja de serlo (como en Linear).
  if (await updateIssue(issue.id, { planId: plan.id, parentId: null }, actorId)) moved++;
  for (const child of children) {
    if (!(await visible(child.project_id))) continue;
    if (await updateIssue(child.id, { planId: plan.id, parentId: null }, actorId)) moved++;
  }
  await logEvent(plan.id, actorId, 'converted_from_issue', { identifier: issue.identifier });
  return { ok: true, plan, moved };
}
