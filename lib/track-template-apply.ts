/**
 * Track — propiedades de una plantilla para un issue que se crea desde afuera
 * (formularios de pedidos, direcciones de email con plantilla): estado,
 * prioridad, asignado, estimación y labels. El título y la descripción los
 * pone quien llama. Server-only.
 */
import type { TrackIssueTemplateRow, TrackProjectRow } from './db';
import { validateIssueRefs } from './track-bulk';
import { createIssue, type TrackIssueSource, type TrackIssueWithStatus } from './track-data';
import type { IssueCreatePayload } from './track-schema';
import { subIssuePayloads } from './track-template-sub-issues';

export type TemplateIssueProps = Pick<IssueCreatePayload, 'statusId' | 'priority' | 'assigneeId' | 'estimate' | 'labels'>;

export function templateLabels(raw: string): Array<{ id: string }> {
  try {
    const list = JSON.parse(raw) as Array<{ id?: unknown }>;
    return Array.isArray(list) ? list.filter((l) => typeof l?.id === 'string').map((l) => ({ id: l.id as string })).slice(0, 10) : [];
  } catch {
    return [];
  }
}

/**
 * La plantilla pudo quedar vieja (un estado borrado, alguien que ya no está en
 * el team): esas propiedades se dejan sin poner en vez de perder el pedido.
 * Los labels que ya no existen los descarta createIssue (normalizeIssueLabels).
 */
export async function templateIssueProps(template: TrackIssueTemplateRow, project: TrackProjectRow, ownerId: string): Promise<TemplateIssueProps> {
  const props: TemplateIssueProps = {
    statusId: template.status_id,
    priority: template.priority ?? undefined,
    assigneeId: template.assignee_id,
    estimate: template.estimate,
    labels: templateLabels(template.labels),
  };
  if (await validateIssueRefs(project, { statusId: props.statusId, assigneeId: props.assigneeId }, { ownerId })) {
    if (await validateIssueRefs(project, { statusId: props.statusId }, { ownerId })) props.statusId = null;
    if (await validateIssueRefs(project, { assigneeId: props.assigneeId }, { ownerId })) props.assigneeId = null;
  }
  return props;
}

/** Al guardar la plantilla: el estado de cada sub-issue es del team y su asignado puede ser asignado ahí. */
export async function invalidSubIssueRefs(
  project: TrackProjectRow,
  subIssues: Array<{ statusId?: string | null; assigneeId?: string | null }> | undefined,
  ownerId: string,
): ReturnType<typeof validateIssueRefs> {
  for (const s of subIssues ?? []) {
    if (!s.assigneeId && !s.statusId) continue;
    const invalid = await validateIssueRefs(project, { statusId: s.statusId ?? null, assigneeId: s.assigneeId ?? null }, { ownerId });
    if (invalid) return invalid;
  }
  return null;
}

/**
 * Crea los sub-issues de la plantilla bajo `parent` (lib/track-template-sub-issues.ts).
 * Un asignado que ya no está en el team queda sin asignar, y un estado que ya no existe, sin poner. Devuelve los creados.
 */
export async function createTemplateSubIssues(args: {
  template: TrackIssueTemplateRow;
  project: TrackProjectRow;
  parent: TrackIssueWithStatus;
  creatorId: string;
  ownerId: string;
  source?: TrackIssueSource;
}): Promise<TrackIssueWithStatus[]> {
  const { template, project, parent, creatorId, ownerId } = args;
  const payloads = subIssuePayloads(template, {
    id: parent.id,
    plan_id: parent.plan_id ?? null,
    // Un padre en triage todavía no está planificado: sus sub-issues tampoco.
    cycle_id: parent.triage ? null : parent.cycle_id,
    milestone_id: parent.milestone_id ?? null,
    plan_milestone_id: parent.plan_milestone_id ?? null,
  });
  const created: TrackIssueWithStatus[] = [];
  for (const payload of payloads) {
    if (payload.assigneeId && (await validateIssueRefs(project, { assigneeId: payload.assigneeId }, { ownerId }))) payload.assigneeId = null;
    // Un estado borrado después de guardar la plantilla: el sub-issue entra con el de entrada del team.
    if (payload.statusId && (await validateIssueRefs(project, { statusId: payload.statusId }, { ownerId }))) payload.statusId = null;
    created.push(await createIssue(project.id, creatorId, payload, { source: args.source ?? 'app' }));
  }
  return created;
}
