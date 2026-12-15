/**
 * Chat → Track: crear un issue desde una conversación o vincularla a uno que
 * ya existe (como los tracker tickets de Intercom o su integración con
 * Linear). Cada vínculo es un pedido de cliente del issue (track_customer_requests,
 * source 'chat', con el link a la conversación), así Track cuenta cuántos
 * clientes lo piden y la conversación muestra el issue con su estado. Varias
 * conversaciones pueden colgar del mismo issue. Los proyectos privados de
 * Track se respetan: solo se ven, vinculan o desvinculan issues de proyectos
 * que la persona puede abrir (canAccessTrackProject), y la nota de sistema
 * del hilo lleva solo el identificador, nunca el título. Server-only.
 */
import { getDb } from './db';
import type { ChatConversationRow } from './db';
import { canAccessTrackProject, createIssue, getProject } from './track-data';
import { projectWorkspaceId } from './track-labels';
import { createCustomerRequest } from './track-customers';
import { createChatMessage, getChatVisitor, listChatMessages, recordFirstResponse, reopenIfResolved } from './chat-data';
import { canAccessConversation, type ChatAccessUser } from './chat-access';
import { CHAT_MESSAGE_MAX } from './chat-schema';

export interface LinkedIssue {
  requestId: string;
  issueId: string;
  identifier: string;
  title: string;
  statusName: string | null;
  statusCategory: string | null;
}

export class ChatTrackError extends Error {
  constructor(public code: string, public status = 400) {
    super(code);
  }
}

export function conversationHref(conversationId: string): string {
  return `/app/chat/inbox/${conversationId}`;
}

/** Quién mira: el workspace y el team activo (para los proyectos privados de Track). */
export interface TrackScope {
  teamId: string | null;
  ownerId: string;
}

async function canSeeProject(projectId: string, scope: TrackScope, cache: Map<string, boolean>): Promise<boolean> {
  if (cache.has(projectId)) return cache.get(projectId)!;
  const project = await getProject(projectId);
  const ok = !!project && (await canAccessTrackProject(project, scope.teamId, scope.ownerId));
  cache.set(projectId, ok);
  return ok;
}

export async function linkedIssues(conversationId: string, scope: TrackScope): Promise<LinkedIssue[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT r.id AS request_id, i.id AS issue_id, i.project_id, i.identifier, i.title, s.name AS status_name, s.category AS status_category
       FROM track_customer_requests r
       JOIN track_issues i ON i.id = r.issue_id
       LEFT JOIN track_statuses s ON s.id = i.status_id
       WHERE r.source = 'chat' AND r.source_url = ?
       ORDER BY r.created_at DESC`,
    )
    .all(conversationHref(conversationId))) as Array<{
    request_id: string;
    issue_id: string;
    project_id: string;
    identifier: string;
    title: string;
    status_name: string | null;
    status_category: string | null;
  }>;
  const cache = new Map<string, boolean>();
  const visible = [];
  for (const r of rows) if (await canSeeProject(r.project_id, scope, cache)) visible.push(r);
  return visible.map((r) => ({
    requestId: r.request_id,
    issueId: r.issue_id,
    identifier: r.identifier,
    title: r.title,
    statusName: r.status_name,
    statusCategory: r.status_category,
  }));
}

async function attachRequest(
  conversation: ChatConversationRow,
  issue: { id: string; identifier: string; title: string },
  project: { team_id: string | null; owner_id: string | null },
  personId: string,
): Promise<void> {
  const ws = projectWorkspaceId(project);
  if (!ws) throw new ChatTrackError('project_not_found', 404);
  const already = await getDb()
    .prepare("SELECT 1 FROM track_customer_requests WHERE issue_id = ? AND source = 'chat' AND source_url = ?")
    .get(issue.id, conversationHref(conversation.id));
  if (already) throw new ChatTrackError('already_linked');
  const visitor = await getChatVisitor(conversation.visitor_id);
  const lastVisitor = (await listChatMessages(conversation.id)).filter((m) => m.sender_type === 'visitor').pop();
  await createCustomerRequest(
    ws,
    issue.id,
    {
      customerName: visitor?.name || (visitor?.email ? '' : 'Chat visitor'),
      customerEmail: visitor?.email ?? '',
      body: (lastVisitor?.body ?? conversation.subject ?? '').slice(0, 2000),
      source: 'chat',
      sourceUrl: conversationHref(conversation.id),
    },
    personId,
  );
  // Nota de sistema en el hilo (el visitante no la ve).
  await createChatMessage(conversation.id, 'system', { body: `Track: ${issue.identifier}` });
}

export async function createIssueFromConversation(args: {
  conversation: ChatConversationRow;
  projectId: string;
  title: string;
  teamId: string | null;
  ownerId: string;
  personId: string;
}): Promise<LinkedIssue> {
  const title = args.title.replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!title) throw new ChatTrackError('missing_title');
  const project = await getProject(args.projectId);
  if (!project || !(await canAccessTrackProject(project, args.teamId, args.ownerId))) throw new ChatTrackError('project_not_found', 404);
  const messages = (await listChatMessages(args.conversation.id)).filter((m) => m.sender_type === 'visitor' || m.sender_type === 'user').slice(-6);
  const excerpt = messages.map((m) => `${m.sender_type === 'visitor' ? 'Customer' : 'Team'}: ${m.body.replace(/\s+/g, ' ').slice(0, 300)}`).join('\n');
  const issue = await createIssue(
    project.id,
    args.personId,
    { title, description: [{ type: 'text', text: `From a Chat conversation: ${conversationHref(args.conversation.id)}\n\n${excerpt}`.slice(0, 4500) }] },
    { source: 'app' },
  );
  await attachRequest(args.conversation, issue, project, args.personId);
  return (await linkedIssues(args.conversation.id, args)).find((l) => l.issueId === issue.id)!;
}

/** Vincula la conversación a un issue existente por su identificador (WEB-12). */
export async function linkConversationToIssue(args: {
  conversation: ChatConversationRow;
  identifier: string;
  teamId: string | null;
  ownerId: string;
  personId: string;
}): Promise<LinkedIssue> {
  const ident = args.identifier.trim().toUpperCase().slice(0, 40);
  if (!/^[A-Z0-9]+-\d+$/.test(ident)) throw new ChatTrackError('invalid_identifier');
  const candidates = (await getDb()
    .prepare('SELECT id, project_id, identifier, title FROM track_issues WHERE UPPER(identifier) = ? LIMIT 20')
    .all(ident)) as Array<{ id: string; project_id: string; identifier: string; title: string }>;
  for (const c of candidates) {
    const project = await getProject(c.project_id);
    if (!project || !(await canAccessTrackProject(project, args.teamId, args.ownerId))) continue;
    await attachRequest(args.conversation, c, project, args.personId);
    return (await linkedIssues(args.conversation.id, args)).find((l) => l.issueId === c.id)!;
  }
  throw new ChatTrackError('issue_not_found', 404);
}

/** Saca el vínculo (el pedido de cliente) sin tocar el issue. */
export async function unlinkIssue(conversationId: string, requestId: string, scope: TrackScope): Promise<boolean> {
  // Solo los vínculos que la persona ve (no los de un proyecto privado ajeno).
  if (!(await linkedIssues(conversationId, scope)).some((l) => l.requestId === requestId)) return false;
  return (
    (await getDb()
      .prepare("DELETE FROM track_customer_requests WHERE id = ? AND source = 'chat' AND source_url = ?")
      .run(requestId, conversationHref(conversationId))).changes > 0
  );
}

const CONVERSATION_HREF = /^\/app\/chat\/inbox\/([A-Za-z0-9_-]{1,64})$/;

/** Conversaciones de Chat vinculadas al issue (sin repetir), por el link de sus pedidos. */
export async function linkedConversationIds(issueId: string): Promise<string[]> {
  const rows = (await getDb()
    .prepare("SELECT source_url FROM track_customer_requests WHERE issue_id = ? AND source = 'chat' ORDER BY created_at ASC")
    .all(issueId)) as Array<{ source_url: string }>;
  const ids: string[] = [];
  for (const r of rows) {
    const id = CONVERSATION_HREF.exec(r.source_url)?.[1];
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/**
 * Responder a todos (los tracker tickets de Intercom): un mismo mensaje del
 * equipo a cada conversación de Chat vinculada al issue, como si se
 * respondiera desde el inbox: cuenta como primera respuesta y reabre la
 * conversación resuelta (si no, el visitante no la ve). Solo a las
 * conversaciones que la persona puede abrir en Chat; las otras se saltean.
 */
export async function replyToLinkedConversations(args: {
  issueId: string;
  user: ChatAccessUser;
  personId: string;
  body: string;
}): Promise<{ sent: number; skipped: number }> {
  const body = args.body.trim();
  if (!body || body.length > CHAT_MESSAGE_MAX) throw new ChatTrackError('invalid_input');
  const ids = await linkedConversationIds(args.issueId);
  if (ids.length === 0) throw new ChatTrackError('no_conversations', 404);
  let sent = 0;
  for (const id of ids) {
    const { ok, conversation } = await canAccessConversation(id, args.user);
    if (!ok || !conversation || conversation.deleted_at) continue;
    await createChatMessage(id, 'user', { body, userId: args.personId });
    await recordFirstResponse(id);
    await reopenIfResolved(conversation);
    sent++;
  }
  return { sent, skipped: ids.length - sent };
}
