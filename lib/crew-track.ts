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
import { getAccessibleIssue } from './track-data';
import { descriptionToText, issueUrl } from './track-api';
import { userCanUseApp } from './workspace';
import { issueTaskPrompt, issueTaskTitle, type CrewIssuePrefill } from './crew/types';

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
