/**
 * Track — propiedades de una plantilla para un issue que se crea desde afuera
 * (formularios de pedidos, direcciones de email con plantilla): estado,
 * prioridad, asignado, estimación y labels. El título y la descripción los
 * pone quien llama. Server-only.
 */
import type { TrackIssueTemplateRow, TrackProjectRow } from './db';
import { validateIssueRefs } from './track-bulk';
import type { IssueCreatePayload } from './track-schema';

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
