/**
 * WhatsApp → Track: crear un issue desde un chat de Lines o de Inbox, o vincular el chat a uno que ya existe
 * (lo mismo que Chat hace en lib/chat-track.ts, y como la integración de Linear con Intercom o Front). Cada vínculo
 * es un pedido de cliente del issue (track_customer_requests, source 'groups', con el link al chat), así Track cuenta
 * cuántos clientes lo piden y el chat muestra el issue con su estado. Varios chats pueden colgar del mismo issue.
 *
 * Quien llama ya comprobó que la persona ve el chat (chatGuard en Lines, el dueño de la bandeja en Inbox) y arma el
 * `WaChatRef`: el link del chat, su nombre, el contacto o la empresa del CRM vinculados que la persona ve, y los
 * últimos mensajes. Los teams privados de Track se respetan (canAccessTrackProject): solo se ven, vinculan o
 * desvinculan issues de teams que la persona puede abrir. Server-only.
 */
import { getDb } from './db';
import { canAccessTrackProject, createIssue, getProject } from './track-data';
import { projectWorkspaceId } from './track-labels';
import { createCustomerRequest } from './track-customers';
import { maskPhoneText } from './groups-mask';
import type { LinkedIssue, TrackScope } from './chat-track';

export type { LinkedIssue, TrackScope };

export class WaTrackError extends Error {
  constructor(
    public code: string,
    public status = 400,
  ) {
    super(code);
  }
}

export interface WaChatRef {
  /** Link relativo del chat: /app/lines/inbox/<id> o /app/inbox?t=<id>. */
  href: string;
  /** Workspace del chat (el de sus contactos del CRM). */
  ws: string;
  /** Nombre que se ve del chat (el contacto o el grupo). */
  name: string;
  /** El contacto y la empresa del CRM vinculados al chat, solo si quien llama los ve. */
  contactId: string | null;
  companyId: string | null;
  /** Los últimos mensajes con texto, del más viejo al más nuevo (fromMe: los manda el equipo). */
  messages: Array<{ fromMe: boolean; body: string }>;
}

const SOURCE = 'groups';
const WA_HREF = /^\/app\/(lines\/inbox\/|inbox\?t=)[A-Za-z0-9_-]{1,64}$/;

export function linesChatHref(chatId: string): string {
  return `/app/lines/inbox/${chatId}`;
}

/** Como lib/inbox/team.ts abre un chat propio de la bandeja. */
export function inboxThreadHref(threadId: string): string {
  return `/app/inbox?t=${threadId}`;
}

async function canSeeProject(projectId: string, scope: TrackScope, cache: Map<string, boolean>): Promise<boolean> {
  if (cache.has(projectId)) return cache.get(projectId)!;
  const project = await getProject(projectId);
  const ok = !!project && (await canAccessTrackProject(project, scope.teamId, scope.ownerId));
  cache.set(projectId, ok);
  return ok;
}

/** Issues de Track vinculados al chat (por el link de sus pedidos), de los teams que la persona puede abrir. */
export async function waLinkedIssues(href: string, scope: TrackScope): Promise<LinkedIssue[]> {
  if (!WA_HREF.test(href)) return [];
  const rows = (await getDb()
    .prepare(
      `SELECT r.id AS request_id, i.id AS issue_id, i.project_id, i.identifier, i.title, s.name AS status_name, s.category AS status_category
       FROM track_customer_requests r
       JOIN track_issues_live i ON i.id = r.issue_id
       LEFT JOIN track_statuses s ON s.id = i.status_id
       WHERE r.source = ? AND r.source_url = ?
       ORDER BY r.created_at DESC`,
    )
    .all(SOURCE, href)) as Array<{
    request_id: string;
    issue_id: string;
    project_id: string;
    identifier: string;
    title: string;
    status_name: string | null;
    status_category: string | null;
  }>;
  const cache = new Map<string, boolean>();
  const out: LinkedIssue[] = [];
  for (const r of rows) {
    if (!(await canSeeProject(r.project_id, scope, cache))) continue;
    out.push({
      requestId: r.request_id,
      issueId: r.issue_id,
      identifier: r.identifier,
      title: r.title,
      statusName: r.status_name,
      statusCategory: r.status_category,
    });
  }
  return out;
}

const clean = (s: string, max: number) => s.replace(/\s+/g, ' ').trim().slice(0, max);
/** Lo que pasa del chat a Track (nombre, pedido, extracto) va sin teléfonos: Track lo ve gente que no ve los números en Lines. */
const safe = (s: string, max: number) => maskPhoneText(clean(s, max));

async function attachRequest(
  chat: WaChatRef,
  issue: { id: string },
  project: { team_id: string | null; owner_id: string | null },
  personId: string,
): Promise<void> {
  const ws = projectWorkspaceId(project);
  if (!ws) throw new WaTrackError('project_not_found', 404);
  const already = await getDb()
    .prepare('SELECT 1 FROM track_customer_requests WHERE issue_id = ? AND source = ? AND source_url = ?')
    .get(issue.id, SOURCE, chat.href);
  if (already) throw new WaTrackError('already_linked');
  // El CRM del chat vale solo si es el mismo workspace que el del team de Track (si no, queda el nombre).
  const sameWs = ws === chat.ws;
  const lastIn = [...chat.messages].reverse().find((m) => !m.fromMe);
  await createCustomerRequest(
    ws,
    issue.id,
    {
      companyId: sameWs ? chat.companyId : null,
      contactId: sameWs ? chat.contactId : null,
      customerName: safe(chat.name, 200) || 'WhatsApp',
      body: safe(lastIn?.body ?? '', 2000),
      source: SOURCE,
      sourceUrl: chat.href,
    },
    personId,
  );
}

/** Crea un issue en el team elegido con los últimos mensajes del chat y lo deja vinculado. */
export async function createIssueFromWaChat(args: {
  chat: WaChatRef;
  projectId: string;
  title: string;
  teamId: string | null;
  ownerId: string;
  personId: string;
}): Promise<LinkedIssue> {
  const title = clean(args.title, 200);
  if (!title) throw new WaTrackError('missing_title');
  const project = await getProject(args.projectId);
  if (!project || !(await canAccessTrackProject(project, args.teamId, args.ownerId))) throw new WaTrackError('project_not_found', 404);
  const excerpt = args.chat.messages
    .slice(-6)
    .map((m) => `${m.fromMe ? 'Team' : 'Customer'}: ${safe(m.body, 300)}`)
    .join('\n');
  const issue = await createIssue(
    project.id,
    args.personId,
    { title, description: [{ type: 'text', text: `From a WhatsApp chat: ${args.chat.href}${excerpt ? `\n\n${excerpt}` : ''}`.slice(0, 4500) }] },
    { source: 'app' },
  );
  await attachRequest(args.chat, issue, project, args.personId);
  return (await waLinkedIssues(args.chat.href, args)).find((l) => l.issueId === issue.id)!;
}

/** Vincula el chat a un issue existente por su identificador (WEB-12). */
export async function linkWaChatToIssue(args: {
  chat: WaChatRef;
  identifier: string;
  teamId: string | null;
  ownerId: string;
  personId: string;
}): Promise<LinkedIssue> {
  const ident = args.identifier.trim().toUpperCase().slice(0, 40);
  if (!/^[A-Z0-9]+-\d+$/.test(ident)) throw new WaTrackError('invalid_identifier');
  // Solo los teams del workspace de quien vincula: el mismo identificador (WEB-1) existe en muchos workspaces, y
  // sin filtrar, los de otros llenaban el tope y el propio no aparecía.
  const candidates = (await getDb()
    .prepare(
      `SELECT i.id, i.project_id FROM track_issues_live i
       JOIN track_projects p ON p.id = i.project_id
       WHERE UPPER(i.identifier) = ? AND (CASE WHEN ? IS NULL THEN p.team_id IS NULL AND p.owner_id = ? ELSE p.team_id = ? END)
       LIMIT 20`,
    )
    .all(ident, args.teamId, args.ownerId, args.teamId)) as Array<{ id: string; project_id: string }>;
  for (const c of candidates) {
    const project = await getProject(c.project_id);
    if (!project || !(await canAccessTrackProject(project, args.teamId, args.ownerId))) continue;
    await attachRequest(args.chat, c, project, args.personId);
    return (await waLinkedIssues(args.chat.href, args)).find((l) => l.issueId === c.id)!;
  }
  throw new WaTrackError('issue_not_found', 404);
}

/** Saca el vínculo (el pedido de cliente) sin tocar el issue. Solo uno que la persona ve. */
export async function unlinkWaIssue(href: string, requestId: string, scope: TrackScope): Promise<boolean> {
  if (!(await waLinkedIssues(href, scope)).some((l) => l.requestId === requestId)) return false;
  return (
    (await getDb().prepare('DELETE FROM track_customer_requests WHERE id = ? AND source = ? AND source_url = ?').run(requestId, SOURCE, href)).changes > 0
  );
}
