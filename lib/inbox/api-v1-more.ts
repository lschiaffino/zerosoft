/**
 * Inbox en la API pública v1, lo que falta para hacer lo mismo que la pantalla: las cuentas, empezar un chat o un
 * correo nuevo, mandar archivos (fotos, videos, audios, notas de voz, documentos, stickers; con pie y como
 * respuesta), encuestas, contactos y eventos, y las acciones sobre un mensaje (reaccionar, editar, borrar para todos,
 * destacar, fijar, reenviar, votar, responder un evento) y bajar su archivo.
 *
 * Usa las mismas funciones que la pantalla (lib/inbox/wa-actions.ts, wa-media.ts, send.ts, whatsapp.ts), así que
 * valen los mismos límites. El Inbox es personal: todo va con la bandeja de quien creó la key (owner) y un chat
 * bloqueado con PIN no se toca (404). Server-only.
 */
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError } from '@/lib/api-auth';
import { isChatLocked } from '@/lib/chat-lock';
import { loadInternalSet } from '@/lib/internal-contacts';
import { parseMediaKind, MEDIA_KINDS, type MediaKind } from '@/lib/groups-media';
import { safeFetch, UnsafeUrlError } from '@/lib/safe-fetch';
import { readBytesCapped } from '@/lib/notes-clip';
import { saveUpload, chatAttachmentMime, UploadError } from '@/lib/uploads';
import { accountDto, getAccount, getMessageRow, getThread, getThreadRow, listAccounts, listMessages } from './core';
import { publicMessage, publicThread, type InboxApiOwner } from './api-v1';
import { INLINE_MEDIA_MAX, sendWhatsappMedia, type OutgoingFile } from './wa-media';
import { sendCardSchema } from './schemas';
import { InboxError, LIMITS } from './types';

/** Lo más grande que se baja de una URL para mandarlo (un documento de WhatsApp llega a 100 MB; acá, como un programado). */
export const API_MEDIA_MAX = 16 * 1024 * 1024;
/** Chats nuevos por la API, por persona y por hora: un tope contra mandar en masa a números que no escribieron. */
export const API_COMPOSE_PER_HOUR = 60;
/** Archivos por envío. */
export const API_MEDIA_PER_SEND = 10;

function fail(err: unknown): NextResponse {
  if (err instanceof InboxError) {
    if (err.status === 404) return apiError(404, 'not_found', 'Not found.');
    if (err.code === 'not_connected') return apiError(409, 'not_connected', 'The account is not connected.');
    return apiError(err.status, err.code, err.code);
  }
  if (err instanceof UnsafeUrlError) return apiError(400, 'invalid_url', 'The file URL must be a public https URL.');
  if (err instanceof UploadError) return apiError(err.status, err.code, err.code);
  throw err;
}

async function assertThreadOpen(a: InboxApiOwner, threadId: string): Promise<void> {
  if (await isChatLocked('inbox', a.owner, threadId)) throw new InboxError('not_found', 404);
}

/** El mensaje de la persona, y que su chat no esté bloqueado con PIN. */
async function ownMessage(a: InboxApiOwner, messageId: string) {
  const msg = await getMessageRow(a.owner, messageId);
  await assertThreadOpen(a, msg.thread_id);
  return msg;
}

// --------------------------------------------------------------------------------------------------------------------
// Cuentas

export function publicAccount(r: Parameters<typeof accountDto>[0]) {
  const d = accountDto(r);
  return { id: d.id, kind: d.kind, label: d.label, address: d.address, status: d.status };
}

/** GET /api/v1/inbox/accounts : las cuentas (WhatsApp y correo) de la bandeja, para elegir por cuál sale un chat nuevo. */
export async function listInboxAccountsV1(a: InboxApiOwner): Promise<NextResponse> {
  return NextResponse.json({ data: (await listAccounts(a.owner)).map(publicAccount) });
}

// --------------------------------------------------------------------------------------------------------------------
// Archivos

const fileRef = z
  .object({
    /** URL pública https del archivo: el servidor la baja (sin seguir a la red interna) y la manda. */
    url: z.string().url().max(2000),
    filename: z.string().max(200).optional(),
    mimetype: z.string().max(100).optional(),
    /** WhatsApp: el pie del archivo. */
    caption: z.string().max(LIMITS.message).optional(),
    /** WhatsApp: cómo sale (voice = nota de voz). Sin el campo, por el tipo del archivo. */
    kind: z.enum(MEDIA_KINDS as unknown as [MediaKind, ...MediaKind[]]).optional(),
  })
  .strict();
export type ApiFileRef = z.infer<typeof fileRef>;

export interface FetchedFile {
  data: Buffer;
  filename: string;
  mimetype: string;
  caption?: string;
  kind?: MediaKind | null;
}

function nameFromUrl(url: string): string {
  try {
    const last = decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '');
    return last.slice(0, 120) || 'file';
  } catch {
    return 'file';
  }
}

/** Baja el archivo de una URL pública (safe-fetch: nada de la red interna, con tope de tamaño). */
export async function fetchApiFile(ref: ApiFileRef, fetcher: typeof safeFetch = safeFetch): Promise<FetchedFile> {
  const res = await fetcher(ref.url, { headers: { 'user-agent': 'zerosoft-api' } }, 20_000, { maxRedirects: 3, pinDns: true });
  if (!res.ok) throw new InboxError('file_unreachable', 400);
  const data = await readBytesCapped(res, API_MEDIA_MAX);
  if (!data) throw new InboxError('file_too_large', 413);
  if (!data.length) throw new InboxError('invalid_input', 400);
  const declared = (ref.mimetype || res.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim();
  const filename = (ref.filename || nameFromUrl(ref.url)).slice(0, 200);
  return { data, filename, mimetype: chatAttachmentMime(filename, declared), caption: ref.caption, kind: ref.kind ?? null };
}

/** Los archivos de un multipart (`file`, o varios `file`) con sus pies (`caption`, o `caption` por archivo en orden). */
export async function filesFromForm(form: FormData): Promise<FetchedFile[]> {
  const files = form.getAll('file').filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length > API_MEDIA_PER_SEND) throw new InboxError('too_many_files', 400);
  const captions = form.getAll('caption').map((c) => String(c).replace(/\r\n?/g, '\n'));
  const kind = parseMediaKind(form.get('kind'));
  const out: FetchedFile[] = [];
  for (const [i, f] of files.entries()) {
    if (f.size > INLINE_MEDIA_MAX) throw new InboxError('file_too_large', 413);
    const declared = f.type || 'application/octet-stream';
    out.push({ data: Buffer.from(await f.arrayBuffer()), filename: f.name.slice(0, 200) || 'file', mimetype: chatAttachmentMime(f.name, declared), caption: captions[i], kind });
  }
  return out;
}

/** Sube a los archivos privados de Inbox de la persona (lo grande sale por URL firmada; lib/inbox/wa-media.ts). */
async function storeForSend(a: InboxApiOwner, f: FetchedFile): Promise<string> {
  return saveUpload('inbox', f.filename, f.mimetype, f.data, { anyType: true, userId: a.owner, workspaceId: a.ws });
}

/** Manda los archivos por WhatsApp, uno por mensaje, como la pantalla. El primero puede llevar la respuesta y las menciones. */
export async function sendWaFiles(a: InboxApiOwner, threadId: string, files: FetchedFile[], opts: { replyTo?: string; clientId?: string; mentions?: string[] } = {}): Promise<void> {
  for (const [i, f] of files.entries()) {
    const out: OutgoingFile = {
      mimetype: f.mimetype,
      filename: f.filename,
      size: f.data.length,
      caption: f.caption ?? '',
      kind: f.kind ?? null,
      ...(i === 0 && opts.replyTo ? { replyTo: opts.replyTo } : {}),
      ...(i === 0 && opts.mentions?.length ? { mentions: opts.mentions } : {}),
      ...(opts.clientId ? { clientId: `${opts.clientId}-${i}`.slice(0, 40) } : {}),
    };
    if (f.data.length <= INLINE_MEDIA_MAX) out.data = f.data;
    else out.url = await storeForSend(a, f);
    await sendWhatsappMedia(a.owner, threadId, out);
  }
}

/** Correo: los archivos guardados como adjuntos (la forma que espera el envío de la pantalla). */
export async function emailUploadsOf(a: InboxApiOwner, files: FetchedFile[]): Promise<Array<{ url: string; name: string; type: string }>> {
  const out: Array<{ url: string; name: string; type: string }> = [];
  for (const f of files) out.push({ url: await storeForSend(a, f), name: f.filename.slice(0, 200), type: f.mimetype.slice(0, 100) });
  return out;
}

// --------------------------------------------------------------------------------------------------------------------
// Empezar un chat o un correo

const phoneRe = /^\+?[\d\s().-]{6,30}$/;

export const v1ComposeSchema = z.discriminatedUnion('channel', [
  z
    .object({
      channel: z.literal('whatsapp'),
      /** Número con código de país (solo dígitos; +, espacios y guiones se ignoran). */
      to: z.string().regex(phoneRe),
      accountId: z.string().max(60).optional(),
      body: z.string().max(LIMITS.message).optional(),
      attachments: z.array(fileRef).max(API_MEDIA_PER_SEND).optional(),
    })
    .strict(),
  z
    .object({
      channel: z.literal('email'),
      to: z.string().min(3).max(1000),
      cc: z.string().max(2000).optional(),
      bcc: z.string().max(2000).optional(),
      subject: z.string().max(300).default(''),
      body: z.string().max(LIMITS.message),
      accountId: z.string().max(60).optional(),
      attachments: z.array(fileRef).max(API_MEDIA_PER_SEND).optional(),
    })
    .strict(),
]);

/**
 * POST /api/v1/inbox/threads : chat nuevo de WhatsApp (a un número, por una cuenta de WhatsApp) o correo nuevo.
 * Devuelve el chat. Con `body` o `attachments`, además manda el primer mensaje.
 */
export async function composeInboxV1(req: Request, a: InboxApiOwner, fetcher: typeof safeFetch = safeFetch): Promise<NextResponse> {
  const parsed = v1ComposeSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return apiError(400, 'invalid_input', 'Send { "channel": "whatsapp", "to": "<phone with country code>", "body"?: "<text>", "attachments"?: [{ "url" }] } or { "channel": "email", "to", "subject", "body" }.');
  }
  const b = parsed.data;
  try {
    const files = b.attachments?.length ? await Promise.all(b.attachments.map((r) => fetchApiFile(r, fetcher))) : [];
    if (b.channel === 'whatsapp') {
      const { startWhatsappChat } = await import('./whatsapp');
      const { restoreThreads } = await import('./removed');
      const t = await startWhatsappChat(a.owner, b.to, b.accountId);
      if (t.removed_at) await restoreThreads(a.owner, [t.id]);
      await assertThreadOpen(a, t.id);
      if (b.body?.trim()) {
        const { sendToThread } = await import('./send');
        await sendToThread(a.owner, t.id, b.body);
      }
      if (files.length) await sendWaFiles(a, t.id, files);
      return NextResponse.json({ data: publicThread(await getThread(a.owner, t.id, loadInternalSet(a.ws, { inboxOwner: a.owner }))) }, { status: 201 });
    }
    const mail = (await listAccounts(a.owner)).filter((x) => x.kind === 'gmail' && x.status === 'connected');
    const account = b.accountId ? mail.find((x) => x.id === b.accountId) : mail[0];
    if (!account) throw new InboxError('not_connected', 409);
    if (!b.body.trim() && !files.length) throw new InboxError('invalid_input', 400);
    const { emailProvider } = await import('./email-provider');
    const { applyAutoReminder } = await import('./auto-remind');
    const uploads = await emailUploadsOf(a, files);
    const t = await emailProvider(account).compose(account, { to: b.to, cc: b.cc ?? '', bcc: b.bcc ?? '', subject: b.subject, text: b.body, uploads });
    await applyAutoReminder(account, t, b.body);
    return NextResponse.json({ data: publicThread(await getThread(a.owner, t.id, loadInternalSet(a.ws, { inboxOwner: a.owner }))) }, { status: 201 });
  } catch (err) {
    return fail(err);
  }
}

// --------------------------------------------------------------------------------------------------------------------
// Mandar a un chat: archivos y tarjetas (encuesta, contactos, evento)

/** Lo que llega a POST /api/v1/inbox/threads/:id/messages que no es solo texto (lo resuelve inboxThreadSendV1). */
export function isRichSend(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Record<string, unknown>;
  return Array.isArray(r.attachments) || !!r.poll || !!r.contacts || !!r.event || typeof r.replyTo === 'string' || Array.isArray(r.mentions) || r.linkPreview === false;
}

export const v1RichSendSchema = z
  .object({
    body: z.string().max(LIMITS.message).default(''),
    attachments: z.array(fileRef).max(API_MEDIA_PER_SEND).optional(),
    /** Id (nuestro) del mensaje que se responde (cita). */
    replyTo: z.string().max(60).optional(),
    /** Grupos: teléfonos (o "all") mencionados como "@<dígitos>" en el texto. */
    mentions: z.array(z.string().max(40)).max(50).optional(),
    linkPreview: z.boolean().optional(),
    clientId: z
      .string()
      .regex(/^[\w-]{8,40}$/)
      .optional(),
  })
  .strict();

/** Archivos (JSON con URLs o multipart), respuesta con cita, menciones o sin vista previa del link. */
export async function richSendV1(a: InboxApiOwner, threadId: string, input: { body: string; files: FetchedFile[]; replyTo?: string; mentions?: string[]; linkPreview?: boolean; clientId?: string }): Promise<NextResponse> {
  try {
    await assertThreadOpen(a, threadId);
    const thread = await getThreadRow(a.owner, threadId);
    const { body, files } = input;
    if (!body.trim() && !files.length) throw new InboxError('invalid_input', 400);
    if (thread.channel === 'whatsapp') {
      if (input.replyTo && (await getMessageRow(a.owner, input.replyTo)).thread_id !== threadId) throw new InboxError('invalid_input', 400);
      if (files.length) {
        // Un texto con archivos va de pie del primero (como en WhatsApp). Si ese ya trae el suyo, el texto sale
        // antes, solo, y la cita va con él.
        let replyTo = input.replyTo;
        if (body.trim() && !files[0].caption) files[0] = { ...files[0], caption: body };
        else if (body.trim()) {
          const { sendWaMessage } = await import('./wa-actions');
          await sendWaMessage(a.owner, threadId, body, { replyTo, mentions: input.mentions, clientId: input.clientId });
          replyTo = undefined;
        }
        await sendWaFiles(a, threadId, files, { replyTo, mentions: input.mentions, clientId: input.clientId });
      } else {
        const { sendWaMessage } = await import('./wa-actions');
        await sendWaMessage(a.owner, threadId, body, { replyTo: input.replyTo, mentions: input.mentions, clientId: input.clientId, ...(input.linkPreview === false ? { linkPreview: false } : {}) });
      }
    } else {
      // Correo: los archivos como adjuntos de la respuesta (citar y menciones son de WhatsApp).
      if (input.replyTo || input.mentions?.length) throw new InboxError('invalid_input', 400);
      const { sendToThread } = await import('./send');
      await sendToThread(a.owner, threadId, body, input.clientId, await emailUploadsOf(a, files));
    }
    const page = await listMessages(a.owner, threadId, { limit: 20 });
    return NextResponse.json({ data: page.messages.filter((m) => m.fromMe).slice(-Math.max(1, files.length + (body.trim() ? 1 : 0))).map(publicMessage) }, { status: 201 });
  } catch (err) {
    return fail(err);
  }
}

/** JSON con archivos por URL (o respuesta/menciones) o una tarjeta. */
export async function jsonRichSendV1(a: InboxApiOwner, threadId: string, raw: unknown, fetcher: typeof safeFetch = safeFetch): Promise<NextResponse> {
  const r = raw as Record<string, unknown>;
  if (r.poll || r.contacts || r.event) {
    const card = sendCardSchema.safeParse(r);
    if (!card.success) return apiError(400, 'invalid_input', 'Send one of { "poll": { "question", "options" } }, { "contacts": [{ "name", "phone" }] } or { "event": { "name", "start" } }.');
    try {
      await assertThreadOpen(a, threadId);
      const { sendWaCard } = await import('./wa-actions');
      await sendWaCard(a.owner, threadId, card.data, card.data.clientId);
      const page = await listMessages(a.owner, threadId, { limit: 20 });
      const sent = [...page.messages].reverse().find((m) => m.fromMe);
      return NextResponse.json({ data: sent ? [publicMessage(sent)] : [] }, { status: 201 });
    } catch (err) {
      return fail(err);
    }
  }
  const parsed = v1RichSendSchema.safeParse(raw);
  if (!parsed.success) return apiError(400, 'invalid_input', 'Send { "body"?, "attachments"?: [{ "url", "filename"?, "caption"?, "kind"? }], "replyTo"?, "mentions"? }.');
  try {
    const files = parsed.data.attachments?.length ? await Promise.all(parsed.data.attachments.map((f) => fetchApiFile(f, fetcher))) : [];
    return richSendV1(a, threadId, { ...parsed.data, files });
  } catch (err) {
    return fail(err);
  }
}

/** multipart/form-data: `file` (uno o varios, hasta 4 MB cada uno), `body`, `caption`, `kind`, `replyTo`. */
export async function multipartSendV1(req: Request, a: InboxApiOwner, threadId: string): Promise<NextResponse> {
  if (Number(req.headers.get('content-length') ?? 0) > INLINE_MEDIA_MAX + 256 * 1024) return apiError(413, 'file_too_large', 'Up to 4 MB per request in multipart; send larger files as { "attachments": [{ "url" }] }.');
  const form = await req.formData().catch(() => null);
  if (!form) return apiError(400, 'invalid_input', 'Invalid multipart body.');
  try {
    const files = await filesFromForm(form);
    const replyTo = String(form.get('replyTo') ?? '') || undefined;
    const clientId = /^[\w-]{8,40}$/.test(String(form.get('clientId') ?? '')) ? String(form.get('clientId')) : undefined;
    return richSendV1(a, threadId, { body: String(form.get('body') ?? '').replace(/\r\n?/g, '\n').slice(0, LIMITS.message), files, replyTo, clientId });
  } catch (err) {
    return fail(err);
  }
}

// --------------------------------------------------------------------------------------------------------------------
// Acciones sobre un mensaje

export const v1MessageActionSchema = z.discriminatedUnion('action', [
  /** Emoji vacío saca la reacción. */
  z.object({ action: z.literal('react'), emoji: z.string().max(16) }).strict(),
  z.object({ action: z.literal('edit'), body: z.string().min(1).max(LIMITS.message) }).strict(),
  z.object({ action: z.enum(['star', 'unstar', 'hide', 'unhide', 'unpin']) }).strict(),
  z.object({ action: z.literal('pin'), duration: z.union([z.literal(86400), z.literal(604800), z.literal(2592000)]).optional() }).strict(),
  /** Reenviar a otros chats de la bandeja (ids), hasta 5 por vez, como en WhatsApp. */
  z.object({ action: z.literal('forward'), to: z.array(z.string().min(1).max(60)).min(1).max(5) }).strict(),
  z.object({ action: z.literal('forwardEmail'), to: z.string().min(3).max(1000), cc: z.string().max(2000).optional(), bcc: z.string().max(2000).optional(), body: z.string().max(LIMITS.message).default('') }).strict(),
  z.object({ action: z.literal('vote'), options: z.array(z.string().max(100)).max(12) }).strict(),
  z.object({ action: z.literal('rsvp'), response: z.enum(['going', 'maybe', 'not_going']) }).strict(),
]);

/** POST /api/v1/inbox/messages/:id/actions */
export async function inboxMessageActionV1(req: Request, a: InboxApiOwner, id: string): Promise<NextResponse> {
  const parsed = v1MessageActionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return apiError(400, 'invalid_input', 'Send { "action": "react" | "edit" | "star" | "unstar" | "pin" | "unpin" | "hide" | "unhide" | "forward" | "forwardEmail" | "vote" | "rsvp", ... }.');
  const b = parsed.data;
  try {
    await ownMessage(a, id);
    const w = await import('./wa-actions');
    switch (b.action) {
      case 'react':
        await w.reactToMessage(a.owner, id, b.emoji);
        break;
      case 'edit':
        await w.editOwnMessage(a.owner, id, b.body);
        break;
      case 'star':
      case 'unstar':
        await w.starMessage(a.owner, id, b.action === 'star');
        break;
      case 'hide':
        await w.hideMessage(a.owner, id);
        break;
      case 'unhide':
        await w.unhideMessage(a.owner, id);
        break;
      case 'pin':
        return NextResponse.json({ data: await w.pinMessage(a.owner, id, true, new Date(), b.duration) });
      case 'unpin':
        return NextResponse.json({ data: await w.pinMessage(a.owner, id, false) });
      case 'forward': {
        for (const t of b.to) await assertThreadOpen(a, t);
        return NextResponse.json({ data: await w.forwardMessage(a.owner, id, b.to) });
      }
      case 'forwardEmail': {
        const { forwardEmail } = await import('./forward');
        const t = await forwardEmail(a.owner, id, { to: b.to, cc: b.cc ?? '', bcc: b.bcc ?? '', note: b.body, uploads: [] });
        return NextResponse.json({ data: publicThread(await getThread(a.owner, t.id)) }, { status: 201 });
      }
      case 'vote': {
        const { voteOnInboxPoll } = await import('./wa-polls');
        return NextResponse.json({ data: await voteOnInboxPoll(a.owner, id, b.options) });
      }
      case 'rsvp': {
        const { respondToInboxEvent } = await import('./wa-polls');
        return NextResponse.json({ data: await respondToInboxEvent(a.owner, id, b.response) });
      }
    }
    return NextResponse.json({ data: { ok: true } });
  } catch (err) {
    return fail(err);
  }
}

/** DELETE /api/v1/inbox/messages/:id : borrar para todos (solo lo que mandó la cuenta, dentro del plazo de WhatsApp). */
export async function inboxMessageDeleteV1(a: InboxApiOwner, id: string): Promise<NextResponse> {
  try {
    await ownMessage(a, id);
    const { deleteForEveryone } = await import('./wa-actions');
    await deleteForEveryone(a.owner, id);
    return NextResponse.json({ data: { ok: true } });
  } catch (err) {
    return fail(err);
  }
}

const SAFE_MEDIA_TYPE = /^(image\/(jpeg|png|gif|webp|heic|heif)|audio\/[\w.+-]+|video\/[\w.+-]+|application\/pdf)$/;

/** GET /api/v1/inbox/messages/:id/media : el archivo de un mensaje de WhatsApp (siempre como descarga). */
export async function inboxMessageMediaV1(a: InboxApiOwner, id: string): Promise<NextResponse> {
  try {
    const msg = await ownMessage(a, id);
    const thread = await getThreadRow(a.owner, msg.thread_id);
    if (thread.channel !== 'whatsapp' || !msg.media_ref) throw new InboxError('not_found', 404);
    const { inboxMedia } = await import('./media-store');
    const file = await inboxMedia(await getAccount(a.owner, thread.account_id), a.owner, msg);
    const name = (file.filename || msg.media_name || 'file').replace(/[^\w.-]+/g, '_').slice(0, 120);
    const mime = (file.mimetype || 'application/octet-stream').split(';')[0].trim().toLowerCase().slice(0, 100);
    return new NextResponse(new Uint8Array(file.data), {
      headers: {
        // El tipo real solo si no se puede ejecutar en el navegador (nada de HTML, SVG ni scripts); igual va como descarga.
        'content-type': SAFE_MEDIA_TYPE.test(mime) ? mime : 'application/octet-stream',
        'x-media-type': mime,
        'content-security-policy': "default-src 'none'; sandbox",
        'content-disposition': `attachment; filename="${name}"`,
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, no-store',
      },
    });
  } catch (err) {
    return fail(err);
  }
}

// --------------------------------------------------------------------------------------------------------------------
// Escribiendo… / grabando

export const v1PresenceSchema = z.object({ state: z.enum(['composing', 'recording', 'paused']) }).strict();

/** POST /api/v1/inbox/threads/:id/presence { state } : "escribiendo…" o "grabando audio…" en el chat de WhatsApp. */
export async function inboxPresenceV1(req: Request, a: InboxApiOwner, id: string): Promise<NextResponse> {
  const parsed = v1PresenceSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return apiError(400, 'invalid_input', 'Send { "state": "composing" | "recording" | "paused" }.');
  try {
    await assertThreadOpen(a, id);
    const { sendMyPresence } = await import('./wa-meta');
    await sendMyPresence(a.owner, id, parsed.data.state);
    return NextResponse.json({ data: { ok: true } });
  } catch (err) {
    return fail(err);
  }
}
