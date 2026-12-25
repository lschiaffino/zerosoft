import type { TrackIssueWithStatus } from '@/lib/track-data';
import type { QuickIssueDefaults } from './QuickIssueModal';

function descriptionText(raw: string | null): string {
  if (!raw) return '';
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.map((b: { text?: unknown }) => (typeof b?.text === 'string' ? b.text : '')).join('\n');
    return raw;
  } catch {
    return raw;
  }
}

function labelsOf(raw: string | null): Array<{ id: string; name: string; color: string }> {
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(parsed)
      ? parsed
          .filter((l: { id?: unknown }) => typeof l?.id === 'string')
          .map((l: { id: string; name?: string; color?: string }) => ({ id: l.id, name: l.name ?? '', color: l.color ?? '#767676' }))
      : [];
  } catch {
    return [];
  }
}

/**
 * "Make a copy…" (como en Linear): con qué abre el composer para copiar un issue. Lleva el título, la
 * descripción y lo que describe el trabajo (team, prioridad, asignado, labels, project, estimación).
 * No lleva lo que es de ese issue en particular: su ID, sus fechas, su cycle, sus comentarios ni su padre. Los
 * sub-issues se copian solo si la persona lo marca en el composer. El estado se copia solo si todavía no arrancó (backlog o por hacer): la copia de algo en curso o
 * terminado empieza en el estado inicial del team. Nada se crea hasta que la persona confirma en el composer.
 */
export function issueCopyDefaults(issue: TrackIssueWithStatus): QuickIssueDefaults {
  const fresh = issue.triage !== 1 && (issue.status_category === 'backlog' || issue.status_category === 'todo');
  return {
    projectId: issue.project_id,
    title: issue.title,
    description: descriptionText(issue.description),
    statusId: fresh ? (issue.status_id ?? undefined) : undefined,
    priority: issue.priority,
    // null (y no undefined): la copia sigue al issue, no a los valores por defecto de la vista desde la que se copia.
    assigneeId: issue.assignee_id ?? null,
    labels: labelsOf(issue.labels),
    planId: issue.plan_id ?? null,
    planName: issue.plan_name ?? undefined,
    estimate: issue.estimate ?? null,
    prefilled: true,
    // Con sub-issues, el composer ofrece copiarlos también (los crea el servidor debajo de la copia).
    copySubIssues: issue.child_count > 0 ? { from: issue.id, count: issue.child_count } : undefined,
  };
}
