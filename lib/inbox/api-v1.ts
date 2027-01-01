/**
 * Inbox en la API pública v1 (/api/v1/inbox/…): listar chats e hilos, leer uno con sus mensajes, aplicarle una
 * acción (Hecho, leído, archivar, posponer…) y responder: mandar ya, programar o dejar el borrador. El Inbox es personal: una key ve y toca solo la bandeja de la persona
 * que la creó, nunca la de otro miembro del workspace. Las conexiones delegadas (MCP con OAuth) no entran, igual que
 * en las rutas internas (lib/inbox/http.ts).
 */
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError } from '@/lib/api-auth';
import { delegatedIdentity } from '@/lib/mcp/identity';
import { isChatLocked } from '@/lib/chat-lock';
import { MUTE_ALWAYS } from '@/lib/mute';
import { loadInternalSet } from '@/lib/internal-contacts';
import { createScheduled, getThread, listMessages, listThreadsPage, saveDraft, type ThreadAction } from './core';
import { SAME_CHAT_ACTIONS, withInboxSameChatIds } from './same-chat';
import { sendToThread, threadAction } from './send';
import { INBOX_VIEWS, InboxError, LIMITS, isInboxView, type MessageDto, type ScheduledDto, type ThreadDto } from './types';

/**
 * La bandeja es de la persona que creó la key (auth.personId) y lo interno, del workspace (auth.user.id). Las rutas
 * llaman a requireApiUser (scripts/api-route-guards.mjs) y antes a esto: una conexión delegada no entra.
 */
export function inboxDelegatedBlock(opts: { personalKeyOk?: boolean } = {}): NextResponse | null {
  const d = delegatedIdentity();
  if (!d) return null;
  // Por el MCP, solo con una API key de la persona con un scope del Inbox tildado a propósito (y con ella solo ve su
  // propia bandeja): nunca una conexión OAuth (una app de terceros no se lleva tus mensajes) ni la sesión del panel.
  if (opts.personalKeyOk && d.credentialIssuedAt === undefined && d.apiScopes?.some((s) => s.startsWith('inbox:'))) return null;
  return apiError(403, 'api_key_required', 'Inbox is personal: use an API key created by the inbox owner, with an Inbox scope.');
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
    mediaName: m.mediaName,
    replyToId: m.reply?.id ?? null,
    reactions: (m.reactions ?? []).map((r) => ({ emoji: r.emoji, fromMe: r.by === 'me', name: r.by === 'me' ? '' : r.name })),
    forwarded: m.forwarded === true,
    starred: m.starred === true,
    pinned: !!m.pinnedAt,
  };
}

function fail(err: unknown): NextResponse {
  if (err instanceof InboxError) {
    if (err.status === 404) return apiError(404, 'not_found', 'Thread not found.');
    if (err.code === 'not_connected') return apiError(409, 'not_connected', 'The account of this thread is not connected.');
    if (err.code === 'date_in_past') return apiError(400, 'date_in_past', '"sendAt" must be at least 30 seconds in the future.');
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

/**
 * Un chat bloqueado ("Chats bloqueados", lib/chat-lock.ts) se abre solo con el PIN en el navegador: por la API no se lee,
 * no se toca y no se le responde, aunque se sepa su id. Responde como si no existiera (404), para no confirmar que está.
 */
async function assertNotLocked(a: InboxApiOwner, id: string): Promise<void> {
  if (await isChatLocked('inbox', a.owner, id)) throw new InboxError('not_found', 404);
}

/** GET /api/v1/inbox/threads/:id?before=&limit= : el chat con sus mensajes más nuevos (o los anteriores a `before`). */
export async function getInboxThreadV1(req: Request, a: InboxApiOwner, id: string): Promise<NextResponse> {
  const p = new URL(req.url).searchParams;
  try {
    await assertNotLocked(a, id);
    const thread = await getThread(a.owner, id, loadInternalSet(a.ws, { inboxOwner: a.owner }));
    const page = await listMessages(a.owner, id, { before: p.get('before') || undefined, limit: Math.min(100, Math.max(1, Number(p.get('limit')) || 50)) });
    return NextResponse.json({ data: { ...publicThread(thread), draft: thread.draft, messages: page.messages.map(publicMessage), more: page.more, cursor: page.cursor } });
  } catch (err) {
    return fail(err);
  }
}

const iso = z.string().min(1).max(40).refine((s) => !Number.isNaN(Date.parse(s)));

/** Las acciones que ofrece la API: las de clasificar (no VIP, carpetas ni silenciar, que tienen su pantalla). */
export const v1ActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.enum(['done', 'undone', 'read', 'unread', 'pin', 'unpin', 'archive', 'unarchive', 'unsnooze', 'favorite', 'unfavorite', 'clearFollowUp']) }),
  z.object({ action: z.literal('snooze'), until: iso }),
  /** Recordatorio de seguimiento: vuelve a la bandeja en esa fecha si no hubo respuesta. */
  z.object({ action: z.literal('followUp'), at: iso }),
  /** Silenciar hasta una fecha (sin "until": para siempre). "unmute" lo saca. */
  z.object({ action: z.literal('mute'), until: iso.optional() }),
  z.object({ action: z.literal('unmute') }),
  /** Mantener archivado: prendido, el chat no vuelve a la bandeja con cada mensaje. */
  z.object({ action: z.literal('keepArchived'), on: z.boolean() }),
  /** Carpetas de la bandeja (GET /api/v1/inbox/threads devuelve folderIds). */
  z.object({ action: z.enum(['addFolder', 'removeFolder']), folderId: z.string().min(1).max(60) }),
]);

/** POST /api/v1/inbox/threads/:id/actions { action, until? } */
export async function inboxThreadActionV1(req: Request, a: InboxApiOwner, id: string): Promise<NextResponse> {
  const parsed = v1ActionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return apiError(
      400,
      'invalid_input',
      'Send { "action": "done" | "undone" | "read" | "unread" | "pin" | "unpin" | "archive" | "unarchive" | "unsnooze" | "favorite" | "unfavorite" | "clearFollowUp" | "unmute" }, { "action": "snooze", "until" }, { "action": "followUp", "at" }, { "action": "mute", "until"?: "<ISO date>" }, { "action": "keepArchived", "on" } or { "action": "addFolder" | "removeFolder", "folderId" }.',
    );
  }
  const d = parsed.data;
  const action = (d.action === 'unmute' ? { action: 'mute', until: null } : d.action === 'mute' ? { action: 'mute', until: d.until ?? MUTE_ALWAYS } : d) as ThreadAction;
  if (action.action === 'snooze' && Date.parse(action.until) <= Date.now()) return apiError(400, 'invalid_input', '"until" must be in the future.');
  if (action.action === 'followUp' && Date.parse(action.at) <= Date.now()) return apiError(400, 'invalid_input', '"at" must be in the future.');
  try {
    await assertNotLocked(a, id);
    await getThread(a.owner, id);
    // Como en la pantalla: el mismo chat en otras cuentas recibe leer, Hecho, archivar y posponer.
    const ids = (SAME_CHAT_ACTIONS as readonly string[]).includes(action.action) ? await withInboxSameChatIds(a.owner, [id]) : [id];
    await threadAction(a.owner, ids, action);
    return NextResponse.json({ data: publicThread(await getThread(a.owner, id, loadInternalSet(a.ws, { inboxOwner: a.owner }))) });
  } catch (err) {
    return fail(err);
  }
}

export function publicScheduled(s: ScheduledDto) {
  return { id: s.id, threadId: s.threadId, body: s.body, sendAt: s.sendAt, status: s.status };
}

/** Responder por la API: el texto, y `sendAt` para programarlo o `draft` para dejarlo como borrador del chat. */
export const v1SendSchema = z
  .object({
    body: z.string().max(LIMITS.message),
    sendAt: iso.optional(),
    draft: z.boolean().optional(),
    clientId: z
      .string()
      .regex(/^[\w-]{8,40}$/)
      .optional(),
  })
  .strict()
  .refine((b) => !(b.draft && b.sendAt), { message: 'draft and sendAt do not go together' })
  .refine((b) => b.draft === true || b.body.trim().length > 0, { message: 'body is required' });

/**
 * POST /api/v1/inbox/threads/:id/messages { body, sendAt?, draft?, clientId? }
 * - Solo `body`: sale ya por la cuenta del hilo, como desde el campo de respuesta de la pantalla (un correo, como
 *   respuesta a todos con la firma de la cuenta; un chat de WhatsApp, como mensaje). Devuelve el mensaje mandado.
 * - `sendAt`: queda en Programados, como Programar envío. Devuelve el programado.
 * - `draft: true`: queda como borrador del chat (vacío lo borra), en el campo y en Borradores; no sale nada.
 * `clientId` hace el envío idempotente: el mismo id dos veces sale una sola.
 */
export async function inboxThreadSendV1(req: Request, a: InboxApiOwner, id: string): Promise<NextResponse> {
  // Archivos (multipart o JSON con URLs), encuesta, contactos, evento, respuesta con cita o menciones
  // (lib/inbox/api-v1-more.ts). Lo de siempre (texto, programar, borrador) sigue abajo.
  if ((req.headers.get('content-type') ?? '').startsWith('multipart/form-data')) {
    const { multipartSendV1 } = await import('./api-v1-more');
    return multipartSendV1(req, a, id);
  }
  const raw: unknown = await req.json().catch(() => null);
  const more = await import('./api-v1-more');
  if (more.isRichSend(raw)) return more.jsonRichSendV1(a, id, raw);
  const parsed = v1SendSchema.safeParse(raw);
  if (!parsed.success) return apiError(400, 'invalid_input', 'Send { "body": "<text>" }, plus "sendAt": "<ISO date>" to schedule it or "draft": true to leave it as the draft.');
  const b = parsed.data;
  try {
    await assertNotLocked(a, id);
    if (b.draft) {
      await saveDraft(a.owner, id, b.body);
      const thread = await getThread(a.owner, id, loadInternalSet(a.ws, { inboxOwner: a.owner }));
      return NextResponse.json({ data: { ...publicThread(thread), draft: thread.draft } });
    }
    if (b.sendAt) return NextResponse.json({ data: publicScheduled(await createScheduled(a.owner, id, b.body, b.sendAt)) }, { status: 201 });
    await sendToThread(a.owner, id, b.body, b.clientId);
    const page = await listMessages(a.owner, id, { limit: 20 });
    const sent = [...page.messages].reverse().find((m) => m.fromMe);
    return NextResponse.json({ data: sent ? publicMessage(sent) : null }, { status: 201 });
  } catch (err) {
    return fail(err);
  }
}
