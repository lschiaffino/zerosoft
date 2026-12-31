/**
 * Track — "Make a copy…" con sus sub-issues (como Linear): copia los sub-issues del issue original debajo de
 * la copia, con los suyos anidados (cada nivel debajo de su copia). Server-only.
 *
 * Qué lleva cada uno: título, descripción, prioridad, estimación, labels y asignado (si puede ser asignado en
 * el team de la copia). Quedan en el team, project y cycle de la copia. El estado se conserva solo si el
 * sub-issue no arrancó y sigue en el mismo team; si no, empieza en el estado inicial. No lleva fechas ni
 * comentarios.
 *
 * Privacidad: `listIssueChildren` devuelve solo los sub-issues de teams que la persona ve, así que nada de un
 * team privado ajeno se copia a otro lado. Los archivados no se copian.
 */
import type { TrackProjectRow } from './db';
import { validateIssueRefs } from './track-bulk';
import { createIssue, listIssueChildren, type TrackIssueWithStatus } from './track-data';
import type { IssueCreatePayload } from './track-schema';

/** Tope de sub-issues que se copian de una vez, sumando todos los niveles (son escrituras: una por sub-issue). */
export const COPY_SUB_ISSUES_MAX = 50;

function blocksOf(raw: string | null): unknown[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return raw ? [{ type: 'text', text: raw }] : [];
  }
}

function labelIds(raw: string | null): Array<{ id: string }> {
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(parsed)
      ? parsed
          .filter((l: { id?: unknown }) => typeof l?.id === 'string')
          .map((l: { id: string }) => ({ id: l.id }))
          .slice(0, 10)
      : [];
  } catch {
    return [];
  }
}

/** Con qué se crea la copia de un sub-issue debajo de `parent` (puro: fácil de testear). */
export function subIssueCopyPayload(
  child: TrackIssueWithStatus,
  parent: Pick<TrackIssueWithStatus, 'id' | 'project_id' | 'plan_id' | 'cycle_id' | 'triage'>,
): IssueCreatePayload {
  const fresh = child.status_category === 'backlog' || child.status_category === 'todo';
  return {
    title: child.title,
    description: blocksOf(child.description),
    priority: child.priority,
    estimate: child.estimate ?? null,
    labels: labelIds(child.labels),
    assigneeId: child.assignee_id ?? null,
    statusId: fresh && child.project_id === parent.project_id ? child.status_id : undefined,
    parentId: parent.id,
    planId: parent.plan_id ?? null,
    // Un padre en triage todavía no está planificado: sus sub-issues tampoco.
    cycleId: parent.triage ? null : (parent.cycle_id ?? null),
  };
}

export async function copySubIssues(args: {
  sourceId: string;
  project: TrackProjectRow;
  parent: TrackIssueWithStatus;
  creatorId: string;
  ownerId: string;
}): Promise<TrackIssueWithStatus[]> {
  const { sourceId, project, parent, creatorId, ownerId } = args;
  const created: TrackIssueWithStatus[] = [];
  // Por niveles (los de arriba primero si se llega al tope). `seen` corta ciclos y no vuelve a copiar lo recién creado.
  const seen = new Set<string>([sourceId, parent.id]);
  const queue: Array<{ from: string; under: TrackIssueWithStatus }> = [{ from: sourceId, under: parent }];
  while (queue.length && created.length < COPY_SUB_ISSUES_MAX) {
    const { from, under } = queue.shift()!;
    const children = (await listIssueChildren(from)).filter((c) => !c.archived_at && !seen.has(c.id));
    for (const child of children) {
      if (created.length >= COPY_SUB_ISSUES_MAX) break;
      seen.add(child.id);
      const payload = subIssueCopyPayload(child, under);
      // Alguien que no puede ser asignado en el team de la copia queda sin asignar; un estado de otro team, sin poner.
      if (payload.assigneeId && (await validateIssueRefs(project, { assigneeId: payload.assigneeId }, { ownerId }))) payload.assigneeId = null;
      if (payload.statusId && (await validateIssueRefs(project, { statusId: payload.statusId }, { ownerId }))) payload.statusId = undefined;
      const copy = await createIssue(project.id, creatorId, payload, { source: 'app' });
      seen.add(copy.id);
      created.push(copy);
      queue.push({ from: child.id, under: copy });
    }
  }
  return created;
}
