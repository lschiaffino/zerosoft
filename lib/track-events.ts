/**
 * Track — reparte cada cambio de issues, comentarios y proyectos a:
 *   1. el audit log (lib/track-audit): issues, comentarios (también
 *      ediciones y borrados), relaciones entre issues y proyectos,
 *   2. los webhooks salientes (issue.created desde fuera de la app,
 *      issue.deleted, comment.created, project.*; issue.updated y
 *      issue.status_changed ya los emite updateIssue),
 *   3. Slack (avisos por canal e hilos sincronizados), Microsoft Teams
 *      (avisos por canal, lib/track-msteams), los tickets de
 *      soporte vinculados (Sentry, Zendesk, Intercom) y la sincronización con
 *      Linear (lib/track-linear-sync), por la cola con reintentos de
 *      lib/track-integrations.
 *
 * Lo llama lib/track-data en los puntos donde ya pasan todos los caminos
 * (app, API, MCP, Slack, GitHub, Flow). Corre después de responder (after)
 * y nunca lanza.
 */
import { after } from 'next/server';
import { getDb, type TrackProjectRow } from './db';
import type { TrackIssueWithStatus } from './track-data';
import { currentTrackVia, currentTrackViewer, trackEventAudience, type TrackVia } from './track-access';
import { recordAudit } from './track-audit';
import { processOutbox } from './track-integrations';

export type TrackEventInput =
  | { type: 'issue.created'; issueId: string; actorId: string; source: string }
  | {
      type: 'issue.updated';
      before: TrackIssueWithStatus;
      after: TrackIssueWithStatus;
      changes: string[];
      actorId?: string | null;
      /** Cambio automático (hoy GitHub): pisa el camino del request. */
      via?: TrackVia;
    }
  | { type: 'issue.deleted'; issue: TrackIssueWithStatus; actorId?: string | null; count: number; /** El issue y sus sub-issues borrados. */ ids?: string[] }
  | { type: 'comment.created'; issueId: string; commentId: string; actorId: string; body: string }
  /** El autor editó el texto de un comentario: audit log y sincronización con Linear. */
  | { type: 'comment.updated'; issueId: string; commentId: string; actorId: string }
  /** Un comentario borrado (con sus respuestas, `commentIds`): audit log y sincronización con Linear. */
  | { type: 'comment.deleted'; issueId: string; projectId: string; commentIds: string[]; actorId: string }
  /** Una relación entre issues creada o borrada: audit log y sincronización con Linear. */
  | { type: 'relation.created'; issueId: string; relationId: string; actorId: string }
  | { type: 'relation.deleted'; issueId: string; relatedIssueId: string; relationType: string; relationId: string; actorId: string }
  /** Un link (track_external_refs) agregado o quitado desde el panel del issue: hoy solo lo usa la sincronización con Linear. */
  | { type: 'link.added'; issueId: string; refId: string; actorId: string }
  | { type: 'link.removed'; issueId: string; refId: string; externalId: string; actorId: string }
  | { type: 'project.created' | 'project.updated' | 'project.deleted'; project: TrackProjectRow; actorId?: string | null; changes?: string[] };

export interface TrackEventContext {
  via: TrackVia;
  /** Persona del request (para los eventos que no traen actor, como borrar). */
  viewer?: Promise<string | null>;
}

/** Campos que se comparan para el "antes → después" del audit log y del webhook. */
const DIFF_FIELDS: Array<[keyof TrackIssueWithStatus, string]> = [
  ['title', 'title'],
  ['status_name', 'status'],
  ['priority', 'priority'],
  ['assignee_email', 'assignee'],
  ['cycle_name', 'cycle'],
  ['milestone_name', 'milestone'],
  ['estimate', 'estimate'],
  ['start_date', 'startDate'],
  ['due_date', 'dueDate'],
  ['parent_id', 'parentId'],
  ['labels', 'labels'],
];

export function issueDiff(before: TrackIssueWithStatus, after: TrackIssueWithStatus): Record<string, { from: unknown; to: unknown }> {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const [field, key] of DIFF_FIELDS) {
    const a = before[field] ?? null;
    const b = after[field] ?? null;
    if (a !== b) out[key] = { from: a, to: b };
  }
  if (before.description !== after.description) out.description = { from: '…', to: '…' };
  return out;
}

export function notifyTrackEvent(event: TrackEventInput): void {
  // Un import masivo no deja una entrada ni un aviso por issue.
  if (event.type === 'issue.created' && event.source === 'import') return;
  // El camino (API, MCP, Slack…) se lee ahora: dentro de after() el contexto puede no estar.
  const ctx: TrackEventContext = { via: currentTrackVia(), viewer: currentTrackViewer().catch(() => null) };
  const job = () => handleTrackEvent(event, ctx).catch((err) => {
    // eslint-disable-next-line no-console
    console.error('[track-events] failed', err);
  });
  try {
    after(job);
  } catch {
    void job();
  }
}

function workspaceOf(p: Pick<TrackProjectRow, 'team_id' | 'owner_id'>): string {
  return (p.team_id ?? p.owner_id) as string;
}

export async function handleTrackEvent(event: TrackEventInput, ctx: TrackEventContext): Promise<void> {
  const viewer = (await ctx.viewer) ?? null;
  const { getIssue, getProject } = await import('./track-data');
  const { toApiIssue, toApiProject } = await import('./track-api');
  const { emitWebhook } = await import('./webhooks');
  const { emitEvent } = await import('./events');

  if (event.type.startsWith('project.')) {
    const e = event as Extract<TrackEventInput, { project: TrackProjectRow }>;
    const ws = workspaceOf(e.project);
    await recordAudit({
      workspaceId: ws,
      actorId: e.actorId ?? viewer,
      via: ctx.via,
      action: e.type,
      entityType: 'project',
      entityId: e.project.id,
      entityLabel: e.project.name,
      projectId: e.type === 'project.deleted' ? null : e.project.id,
      data: {
        ...(e.changes?.length ? { changes: e.changes } : {}),
        // Un team privado borrado: el audit log no muestra sus filas a quien no las hizo (lib/track-audit).
        ...(e.type === 'project.deleted' && e.project.visibility === 'private' ? { private: true } : {}),
      },
    });
    if (e.project.owner_id) {
      await emitWebhook(e.project.owner_id, e.type, { project: toApiProject(e.project), changes: e.changes ?? [] }, trackEventAudience(e.project));
    }
    return;
  }

  if (event.type === 'issue.deleted') {
    const project = await getProject(event.issue.project_id);
    if (!project) return;
    const ws = workspaceOf(project);
    await recordAudit({
      workspaceId: ws,
      actorId: event.actorId ?? viewer,
      via: ctx.via,
      action: 'issue.deleted',
      entityType: 'issue',
      entityId: event.issue.id,
      entityLabel: `${event.issue.identifier} ${event.issue.title}`,
      projectId: project.id,
      data: event.count > 1 ? { withSubIssues: event.count - 1 } : {},
    });
    if (project.owner_id) {
      await emitWebhook(project.owner_id, 'issue.deleted', {
        issue: { id: event.issue.id, identifier: event.issue.identifier, title: event.issue.title },
        project: { id: project.id, name: project.name },
      }, trackEventAudience(project));
    }
    // Linear: los que tenían par van a su papelera.
    try {
      const { linearOnTrackDelete } = await import('./track-linear-sync');
      if ((await linearOnTrackDelete(ws, event.ids?.length ? event.ids : [event.issue.id], ctx)) > 0) await drainNewOutbox(ws);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[track-events] linear delete', err instanceof Error ? err.name : 'error');
    }
    return;
  }

  if (event.type === 'relation.created' || event.type === 'relation.deleted') {
    const from = await getIssue(event.issueId);
    const fromProject = from ? await getProject(from.project_id) : null;
    if (!from || !fromProject) return;
    // El otro issue y el tipo: al crear se leen de la fila; al borrar vienen en el evento.
    const rel =
      event.type === 'relation.created'
        ? ((await getDb()
            .prepare('SELECT related_issue_id, type FROM track_issue_relations WHERE id = ?')
            .get(event.relationId)) as { related_issue_id: string; type: string } | undefined)
        : { related_issue_id: event.relatedIssueId, type: event.relationType };
    const other = rel ? await getIssue(rel.related_issue_id) : null;
    await recordAudit({
      workspaceId: workspaceOf(fromProject),
      actorId: event.actorId ?? viewer,
      via: ctx.via,
      action: event.type,
      entityType: 'issue',
      entityId: from.id,
      entityLabel: `${from.identifier} ${from.title}`,
      projectId: fromProject.id,
      data: rel ? { relation: rel.type, related: other ? other.identifier : rel.related_issue_id } : {},
    });
    try {
      const { linearOnRelationEvent } = await import('./track-linear-sync');
      if ((await linearOnRelationEvent(workspaceOf(fromProject), event, ctx)) > 0) await drainNewOutbox(workspaceOf(fromProject));
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[track-events] linear relation', err instanceof Error ? err.name : 'error');
    }
    return;
  }

  if (event.type === 'link.added' || event.type === 'link.removed') {
    const linked = await getIssue(event.issueId);
    const linkedProject = linked ? await getProject(linked.project_id) : null;
    if (!linkedProject) return;
    try {
      const { linearOnLinkEvent } = await import('./track-linear-sync');
      if ((await linearOnLinkEvent(workspaceOf(linkedProject), event, ctx)) > 0) await drainNewOutbox(workspaceOf(linkedProject));
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[track-events] linear link', err instanceof Error ? err.name : 'error');
    }
    return;
  }

  if (event.type === 'comment.deleted') {
    const project = await getProject(event.projectId);
    if (!project) return;
    const onIssue = await getIssue(event.issueId);
    await recordAudit({
      workspaceId: workspaceOf(project),
      actorId: event.actorId ?? viewer,
      via: ctx.via,
      action: 'comment.deleted',
      entityType: 'comment',
      entityId: event.commentIds[0] ?? null,
      entityLabel: onIssue ? `${onIssue.identifier} ${onIssue.title}` : null,
      projectId: project.id,
      data: event.commentIds.length > 1 ? { withReplies: event.commentIds.length - 1 } : {},
    });
    try {
      const { linearOnCommentDelete } = await import('./track-linear-sync');
      if ((await linearOnCommentDelete(workspaceOf(project), event.issueId, event.commentIds, ctx)) > 0) await drainNewOutbox(workspaceOf(project));
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[track-events] linear comment delete', err instanceof Error ? err.name : 'error');
    }
    return;
  }

  if (event.type === 'comment.updated') {
    const edited = await getIssue(event.issueId);
    const editedProject = edited ? await getProject(edited.project_id) : null;
    if (!edited || !editedProject) return;
    await recordAudit({
      workspaceId: workspaceOf(editedProject),
      actorId: event.actorId ?? viewer,
      via: ctx.via,
      action: 'comment.updated',
      entityType: 'comment',
      entityId: event.commentId,
      entityLabel: `${edited.identifier} ${edited.title}`,
      projectId: editedProject.id,
    });
    try {
      const { linearOnTrackEvent } = await import('./track-linear-sync');
      if ((await linearOnTrackEvent(workspaceOf(editedProject), event, ctx, edited)) > 0) await drainNewOutbox(workspaceOf(editedProject));
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[track-events] linear comment edit', err instanceof Error ? err.name : 'error');
    }
    return;
  }

  if (event.type !== 'issue.created' && event.type !== 'issue.updated' && event.type !== 'comment.created') return;
  const issue = event.type === 'issue.updated' ? event.after : await getIssue(event.issueId);
  if (!issue) return;
  const project = await getProject(issue.project_id);
  if (!project) return;
  const ws = workspaceOf(project);
  const apiIssue = toApiIssue(issue);
  const projectRef = { id: project.id, name: project.name };

  if (event.type === 'issue.created') {
    await recordAudit({
      workspaceId: ws,
      actorId: event.actorId,
      via: event.source === 'import' ? 'import' : ctx.via,
      action: 'issue.created',
      entityType: 'issue',
      entityId: issue.id,
      entityLabel: `${issue.identifier} ${issue.title}`,
      projectId: project.id,
      data: { source: event.source },
    });
    // Desde la app ya lo emite la ruta (webhook + Flow); un import masivo no
    // dispara nada; lo que crea un Flow solo va a webhooks (sin cadenas).
    if (project.owner_id && event.source !== 'app' && event.source !== 'import') {
      const payload = {
        issue: {
          id: issue.id,
          identifier: issue.identifier,
          title: issue.title,
          priority: issue.priority,
          status: issue.status_name ?? null,
          assigneeId: issue.assignee_id,
        },
        project: projectRef,
        source: event.source,
        data: apiIssue,
      };
      if (event.source === 'flow') await emitWebhook(project.owner_id, 'issue.created', payload, trackEventAudience(project));
      else await emitEvent(project.owner_id, 'issue.created', payload, { audience: trackEventAudience(project) });
    }
  } else if (event.type === 'issue.updated') {
    const diff = issueDiff(event.before, event.after);
    if (Object.keys(diff).length > 0) {
      await recordAudit({
        workspaceId: ws,
        actorId: event.actorId ?? viewer,
        via: event.via ?? ctx.via,
        action: 'issue.updated',
        entityType: 'issue',
        entityId: issue.id,
        entityLabel: `${issue.identifier} ${issue.title}`,
        projectId: project.id,
        data: diff,
      });
    }
  } else if (event.type === 'comment.created') {
    await recordAudit({
      workspaceId: ws,
      actorId: event.actorId,
      via: ctx.via,
      action: 'comment.created',
      entityType: 'comment',
      entityId: event.commentId,
      entityLabel: `${issue.identifier} ${issue.title}`,
      projectId: project.id,
      data: { excerpt: event.body.slice(0, 140) },
    });
    if (project.owner_id) {
      await emitWebhook(project.owner_id, 'comment.created', {
        comment: { id: event.commentId, body: event.body, authorId: event.actorId, issueId: issue.id },
        issue: { id: issue.id, identifier: issue.identifier, title: issue.title },
        project: projectRef,
      }, trackEventAudience(project));
    }
  }

  // Vistas suscriptas (como Linear): aviso en la bandeja cuando el issue entra a la vista.
  if (event.type === 'issue.created' || event.type === 'issue.updated') {
    try {
      const { notifyViewSubscribers } = await import('./track-view-subscriptions');
      const actorId = event.actorId ?? viewer;
      const { getUserById } = await import('./db');
      const actor = actorId ? await getUserById(actorId) : undefined;
      await notifyViewSubscribers({
        issue,
        before: event.type === 'issue.updated' ? event.before : null,
        project,
        actorId,
        actorName: actor ? actor.name || actor.email : null,
      });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[track-events] view subscriptions', err instanceof Error ? err.name : 'error');
    }
  }

  // Slack y soporte: encolan llamadas (con reintentos) y se intentan ya.
  let queued = 0;
  try {
    const { slackOnTrackEvent } = await import('./track-slack');
    queued += await slackOnTrackEvent(ws, event, ctx, issue, project);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[track-events] slack', err);
  }
  // Microsoft Teams: avisos a los canales (webhooks entrantes) del team.
  try {
    const { msteamsOnTrackEvent } = await import('./track-msteams');
    queued += await msteamsOnTrackEvent(ws, event, ctx, issue, project);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[track-events] msteams', err instanceof Error ? err.name : 'error');
  }
  // Vistas que publican en un canal de Slack (como Linear): solo issues de teams abiertos a todo el workspace.
  if (event.type === 'issue.created' || event.type === 'issue.updated') {
    try {
      const { postViewChannels } = await import('./track-view-slack-channels');
      queued += await postViewChannels({ issue, before: event.type === 'issue.updated' ? event.before : null, project });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[track-events] view channels', err instanceof Error ? err.name : 'error');
    }
  }
  try {
    const { supportOnTrackEvent } = await import('./track-support');
    queued += await supportOnTrackEvent(ws, event, ctx, issue);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[track-events] support', err);
  }
  // Entrada por email: al completar o cancelar el issue, la respuesta automática a quien lo pidió (si corresponde).
  if (event.type === 'issue.updated' && event.before.status_id !== event.after.status_id) {
    try {
      const { autoReplyOnStatusChange } = await import('./track-email-reply');
      await autoReplyOnStatusChange(issue.id, event.before.status_category, event.after.status_category);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[track-events] email auto reply', err instanceof Error ? err.name : 'error');
    }
  }
  // Linear (sincronización en vivo): lo que no vino de Linear se encola para mandarlo.
  try {
    const { linearOnTrackEvent } = await import('./track-linear-sync');
    queued += await linearOnTrackEvent(ws, event, ctx, issue);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[track-events] linear', err instanceof Error ? err.name : 'error');
  }
  if (queued > 0) await drainNewOutbox(ws);
}

/** Lo recién encolado de este workspace se intenta en el momento. */
async function drainNewOutbox(workspaceId: string): Promise<void> {
  const { getDb } = await import('./db');
  const rows = (await getDb()
    .prepare(
      `SELECT id FROM track_integration_outbox WHERE workspace_id = ? AND status = 'pending' AND attempts = 0
       ORDER BY created_at LIMIT 20`,
    )
    .all(workspaceId)) as Array<{ id: string }>;
  const { runOutboxItem } = await import('./track-integrations');
  for (const r of rows) await runOutboxItem(r.id);
}

/** Cron de cada minuto: lo que quedó pendiente en la cola de integraciones. */
export async function processTrackIntegrationQueue(opts: { limit?: number } = {}): Promise<number> {
  return processOutbox(opts);
}
