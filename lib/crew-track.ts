/**
 * Track → Crew: empezar una tarea de Crew desde un issue de Track (como Orca desde un issue de Linear), con el
 * identificador y el título como título de la tarea y la descripción como pedido. La tarea recuerda el issue
 * (crew_tasks.track_issue_id): el issue muestra sus tareas y el PR lleva "Fixes <id>".
 *
 * Permisos: hace falta ver el issue en Track (proyectos privados e invitados incluidos, getAccessibleIssue) y poder
 * usar Crew. Las tareas que muestra el issue son las que Crew ya deja ver a esa persona (las suyas y las compartidas
 * con un repo que también ve). Server-only.
 */
import type { SessionUser } from './session';
import { getDb } from './db';
import { getAccessibleIssue, getIssue, updateIssue } from './track-data';
import { claimTriage } from './track-bulk';
import { descriptionToText, issueUrl } from './track-api';
import { userCanUseApp } from './workspace';
import { crewShouldStart, issueTaskPrompt, issueTaskTitle, type CrewIssuePrefill } from './crew/types';

/** ¿Puede la persona usar Crew? (lo mismo que piden la página y la API de Crew). */
export function canUseCrew(user: SessionUser): boolean {
  return userCanUseApp(user, 'crew') && user.role !== 'guest';
}

/** El issue (por UUID o identificador) si la persona lo ve en Track; si no, null (no se distingue por qué). */
export async function crewIssueFor(user: SessionUser, ref: unknown): Promise<CrewIssuePrefill | null> {
  if (typeof ref !== 'string' || !ref.trim() || ref.length > 64) return null;
  if (!userCanUseApp(user, 'track')) return null;
  const found = await getAccessibleIssue(ref.trim(), user.team?.id ?? null, user.id);
  if (!found) return null;
  const { issue } = found;
  return {
    issueId: issue.id,
    identifier: issue.identifier,
    title: issueTaskTitle(issue.identifier, issue.title),
    prompt: issueTaskPrompt({ identifier: issue.identifier, title: issue.title, description: descriptionToText(issue.description), url: issueUrl(issue.id) }),
  };
}

/**
 * Un agente de Crew empieza a trabajar el issue (como un agente delegado en Linear): si nadie lo tenía asignado,
 * queda asignado a quien le pasó el trabajo, y si estaba en backlog, por hacer o en triage, pasa al primer estado en
 * curso del team. Un issue ya en curso, hecho o cancelado no se mueve. Queda en la actividad como cambio de Crew.
 * Nunca falla la creación de la tarea: los errores se tragan.
 */
export async function startIssueForCrew(issueId: string, personId: string): Promise<void> {
  try {
    const issue = await getIssue(issueId);
    if (!issue) return;
    const cat = issue.status_category ?? '';
    const patch: { assigneeId?: string; statusId?: string } = {};
    if (!issue.assignee_id) patch.assigneeId = personId;
    if (crewShouldStart(cat, issue.triage === 1)) {
      const status = (await getDb()
        .prepare("SELECT id FROM track_statuses WHERE project_id = ? AND category = 'in_progress' ORDER BY position ASC LIMIT 1")
        .get(issue.project_id)) as { id: string } | undefined;
      if (status) patch.statusId = status.id;
    }
    if (!patch.assigneeId && !patch.statusId) return;
    if (issue.triage === 1) await claimTriage(issue.id);
    await updateIssue(issue.id, patch, personId, { via: { source: 'agent', author: 'Crew' } });
  } catch {
    // La tarea ya existe: que el issue no se mueva no la invalida.
  }
}
