/**
 * Inbox en la API pública v1 (/api/v1/inbox/…): listar chats e hilos, leer uno con sus mensajes y aplicarle una
 * acción (Hecho, leído, archivar, posponer…). El Inbox es personal: una key ve y toca solo la bandeja de la persona
 * que la creó, nunca la de otro miembro del workspace. Las conexiones delegadas (MCP con OAuth) no entran, igual que
 * en las rutas internas (lib/inbox/http.ts).
 */
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError } from '@/lib/api-auth';
import { delegatedIdentity } from '@/lib/mcp/identity';
import { loadInternalSet } from '@/lib/internal-contacts';
import { getThread, listMessages, listThreadsPage, type ThreadAction } from './core';
import { SAME_CHAT_ACTIONS, withInboxSameChatIds } from './same-chat';
import { threadAction } from './send';
import { INBOX_VIEWS, InboxError, isInboxView, type MessageDto, type ThreadDto } from './types';

/**
 * La bandeja es de la persona que creó la key (auth.personId) y lo interno, del workspace (auth.user.id). Las rutas
 * llaman a requireApiUser (scripts/api-route-guards.mjs) y antes a esto: una conexión delegada no entra.
 */
export function inboxDelegatedBlock(): NextResponse | null {
  return delegatedIdentity() ? apiError(403, 'api_key_required', 'Inbox is personal: use an API key created by the inbox owner.') : null;
}

export interface InboxApiOwner {
  owner: string;
  ws: string;
}

/** Un chat o hilo en la API: lo que sirve para clasificar, sin datos de presentación de la pantalla. */
export function publicThread(t: ThreadDto) {
  return {
    id: t.id,
    accountId: t.accountId,
    channel: t.channel,
    kind: t.kind,
    title: t.title,
    handle: t.handle,
    preview: t.preview,
    lastMessageAt: t.lastMessageAt,
    lastFromMe: t.lastFromMe,
    unread: t.unread,
    pinned: t.pinned,
    done: t.done,
    archived: t.archived,
    snoozedUntil: t.snoozedUntil,
    followUpAt: t.followUpAt,
    mutedUntil: t.mutedUntil,
    folderIds: t.folderIds,
    ...(t.summary ? { summary: t.summary } : {}),
  };
}

export function publicMessage(m: MessageDto) {
  return {
    id: m.id,
    fromMe: m.fromMe,
    senderName: m.senderName,
    senderHandle: m.senderHandle,
    subject: m.subject,
    body: m.body,
    emailTo: m.emailTo,
    emailCc: m.emailCc,
    mediaType: m.mediaType,
    hasMedia: m.hasMedia,
    status: m.status,
    edited: m.edited,
    revoked: m.revoked,
    sentAt: m.sentAt,
  };
}

function fail(err: unknown): NextResponse {
  if (err instanceof InboxError) {
    if (err.status === 404) return apiError(404, 'not_found', 'Thread not found.');
    return apiError(err.status, err.code, err.code);
  }
  throw err;
}

/** GET /api/v1/inbox/threads?view=&q=&folder=&account=&limit=&cursor= */
export async function listInboxThreadsV1(req: Request, a: InboxApiOwner): Promise<NextResponse> {
  const p = new URL(req.url).searchParams;
  const view = p.get('view') ?? 'inbox';
  // "Chats bloqueados" pide el PIN de la persona en el navegador (lib/chat-lock.ts): por la API no se ven.
  if (!isInboxView(view) || view === 'removed' || view === 'locked') return apiError(400, 'invalid_view', `view must be one of: ${INBOX_VIEWS.filter((v) => v !== 'removed' && v !== 'locked').join(', ')}.`);
  const limit = Math.min(100, Math.max(1, Number(p.get('limit')) || 50));
  const page = await listThreadsPage(a.owner, {
    view,
    q: (p.get('q') ?? '').slice(0, 200),
    folderId: p.get('folder')?.slice(0, 60) || undefined,
    accountId: p.get('account')?.slice(0, 60) || undefined,
    limit,
    cursor: p.get('cursor') || null,
    internal: await loadInternalSet(a.ws, { inboxOwner: a.owner }),
  });
  return NextResponse.json({ data: page.threads.map(publicThread), next: page.next });
}

/** GET /api/v1/inbox/threads/:id?before=&limit= : el chat con sus mensajes más nuevos (o los anteriores a `before`). */
export async function getInboxThreadV1(req: Request, a: InboxApiOwner, id: string): Promise<NextResponse> {
  const p = new URL(req.url).searchParams;
  try {
    const thread = await getThread(a.owner, id, loadInternalSet(a.ws, { inboxOwner: a.owner }));
    const page = await listMessages(a.owner, id, { before: p.get('before') || undefined, limit: Math.min(100, Math.max(1, Number(p.get('limit')) || 50)) });
    return NextResponse.json({ data: { ...publicThread(thread), messages: page.messages.map(publicMessage), more: page.more, cursor: page.cursor } });
  } catch (err) {
    return fail(err);
  }
}

const iso = z.string().min(1).max(40).refine((s) => !Number.isNaN(Date.parse(s)));

/** Las acciones que ofrece la API: las de clasificar (no VIP, carpetas ni silenciar, que tienen su pantalla). */
export const v1ActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.enum(['done', 'undone', 'read', 'unread', 'pin', 'unpin', 'archive', 'unarchive', 'unsnooze']) }),
  z.object({ action: z.literal('snooze'), until: iso }),
]);

/** POST /api/v1/inbox/threads/:id/actions { action, until? } */
export async function inboxThreadActionV1(req: Request, a: InboxApiOwner, id: string): Promise<NextResponse> {
  const parsed = v1ActionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return apiError(400, 'invalid_input', 'Send { "action": "done" | "undone" | "read" | "unread" | "pin" | "unpin" | "archive" | "unarchive" | "unsnooze" } or { "action": "snooze", "until": "<ISO date>" }.');
  const action = parsed.data as ThreadAction;
  if (action.action === 'snooze' && Date.parse(action.until) <= Date.now()) return apiError(400, 'invalid_input', '"until" must be in the future.');
  try {
    await getThread(a.owner, id);
    // Como en la pantalla: el mismo chat en otras cuentas recibe leer, Hecho, archivar y posponer.
    const ids = (SAME_CHAT_ACTIONS as readonly string[]).includes(action.action) ? await withInboxSameChatIds(a.owner, [id]) : [id];
    await threadAction(a.owner, ids, action);
    return NextResponse.json({ data: publicThread(await getThread(a.owner, id, loadInternalSet(a.ws, { inboxOwner: a.owner }))) });
  } catch (err) {
    return fail(err);
  }
}
