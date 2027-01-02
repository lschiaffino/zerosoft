/**
 * Track — sub-issues de una plantilla de issue (como en Linear): la plantilla
 * guarda una lista de sub-issues y, al crear un issue con ella, se crean
 * también como hijos del issue nuevo. Cada uno lleva su título, descripción,
 * estado, prioridad, asignado y estimación (sin estado, el de entrada del team); el project, el cycle y los milestones los
 * hereda del padre (como un sub-issue creado a mano desde el issue).
 */
import type { TrackIssueTemplateRow } from './schema/types';
import type { IssueCreatePayload } from './track-schema';
import { TEMPLATE_SUB_ISSUES_MAX, templateSubIssueSchema } from './track-schema';

export interface TemplateSubIssue {
  title: string;
  description?: string;
  statusId?: string | null;
  priority?: 'none' | 'urgent' | 'high' | 'medium' | 'low' | null;
  assigneeId?: string | null;
  estimate?: number | null;
}

/** Lee la columna JSON; descarta lo que no valide en vez de fallar. */
export function parseTemplateSubIssues(raw: string | null | undefined): TemplateSubIssue[] {
  if (!raw) return [];
  let list: unknown;
  try {
    list = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  const out: TemplateSubIssue[] = [];
  for (const item of list) {
    const parsed = templateSubIssueSchema.safeParse(item);
    if (parsed.success) out.push(parsed.data);
    if (out.length >= TEMPLATE_SUB_ISSUES_MAX) break;
  }
  return out;
}

/** Para guardar: sin claves vacías, así el JSON queda chico. */
export function subIssuesJson(list: TemplateSubIssue[] | undefined): string {
  return JSON.stringify(
    (list ?? []).slice(0, TEMPLATE_SUB_ISSUES_MAX).map((s) => ({
      title: s.title.trim(),
      ...(s.description?.trim() ? { description: s.description.trim() } : {}),
      ...(s.statusId ? { statusId: s.statusId } : {}),
      ...(s.priority && s.priority !== 'none' ? { priority: s.priority } : {}),
      ...(s.assigneeId ? { assigneeId: s.assigneeId } : {}),
      ...(s.estimate != null ? { estimate: s.estimate } : {}),
    })),
  );
}

/** Lo que el padre le pasa a cada sub-issue de la plantilla. */
export interface SubIssueParent {
  id: string;
  plan_id: string | null;
  cycle_id: string | null;
  milestone_id: string | null;
  plan_milestone_id?: string | null;
}

/** El alta de cada sub-issue (el estado y el asignado los valida quien crea: lib/track-template-apply.ts). */
export function subIssuePayloads(template: Pick<TrackIssueTemplateRow, 'sub_issues'>, parent: SubIssueParent): IssueCreatePayload[] {
  return parseTemplateSubIssues(template.sub_issues).map((s) => ({
    title: s.title,
    ...(s.description ? { description: [{ type: 'text', text: s.description }] } : {}),
    ...(s.statusId ? { statusId: s.statusId } : {}),
    ...(s.priority && s.priority !== 'none' ? { priority: s.priority } : {}),
    assigneeId: s.assigneeId ?? null,
    estimate: s.estimate ?? null,
    parentId: parent.id,
    planId: parent.plan_id,
    cycleId: parent.cycle_id,
    milestoneId: parent.milestone_id,
    planMilestoneId: parent.plan_milestone_id ?? null,
  }));
}
