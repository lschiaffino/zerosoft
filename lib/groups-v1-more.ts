/**
 * Lines en la API pública v1, lo que antes solo hacía la pantalla: subir archivos (multipart o desde una URL) para
 * mandarlos, las acciones sobre un mensaje (reaccionar, editar, destacar, fijar, reenviar, votar, responder un
 * evento, ocultar para mí), borrar para todos y bajar el archivo de un mensaje.
 *
 * Usa las mismas funciones que la pantalla (lib/groups-message-actions.ts, lib/groups-media-serve.ts): la key actúa
 * como la persona que la creó, con su acceso por etiqueta y sus teléfonos ocultos. Server-only.
 */
import { NextResponse } from 'next/server';
import { apiError, type ApiKeyAuth } from '@/lib/api-auth';
import { getMessageRow } from '@/lib/groups';
import { canSeeChat, type GroupsViewer } from '@/lib/groups-access';
import { imageSize, parseMediaKind } from '@/lib/groups-media';
import { runMessageAction, runMessageDelete, type MessageActor } from '@/lib/groups-message-actions';
import { v1Error, v1Json, v1Viewer } from '@/lib/groups-v1';
import { readBytesCapped } from '@/lib/notes-clip';
import { safeFetch, UnsafeUrlError } from '@/lib/safe-fetch';
import { roleAtLeast } from '@/lib/teams';
import { MAX_UPLOAD_SIZE, UploadError, chatAttachmentMime, saveUpload } from '@/lib/uploads';
import { limitWrites } from '@/lib/write-limit';

/** Lo más grande que se baja de una URL (un video o audio de WhatsApp llega a 16 MB). */
export const V1_URL_MEDIA_MAX = 16 * 1024 * 1024;

function actor(auth: ApiKeyAuth): MessageActor {
  return { ws: auth.user.id, me: auth.personId, isAdmin: roleAtLeast(auth.role, 'admin') };
}

/** El mensaje existe y la key ve su chat; si no, 404 (no se distingue "no existe" de "no lo ves"). */
async function v1Message(auth: ApiKeyAuth, id: string): Promise<{ res: NextResponse } | { viewer: GroupsViewer }> {
  const msg = await getMessageRow(auth.user.id, id);
  const viewer = await v1Viewer(auth);
  if (!msg || !(await canSeeChat(viewer, msg.chat_id))) return { res: apiError(404, 'not_found', 'Message not found.') };
  return { viewer };
}

// --------------------------------------------------------------------------------------------------------------------
// Acciones sobre un mensaje

const V1_ACTIONS = new Set(['react', 'edit', 'star', 'unstar', 'pin', 'unpin', 'hide', 'unhide', 'forward', 'vote', 'rsvp', 'event_edit']);

/** POST /api/v1/groups/messages/:id/actions { action, ... } */
export async function groupsMessageActionV1(req: Request, auth: ApiKeyAuth, id: string): Promise<NextResponse> {
  const limited = await limitWrites('groups', auth.personId);
  if (limited) return limited;
  const m = await v1Message(auth, id);
  if ('res' in m) return m.res;
  const b = await v1Json(req);
  if (typeof b.action !== 'string' || !V1_ACTIONS.has(b.action)) {
    return apiError(400, 'invalid_action', `action must be one of: ${[...V1_ACTIONS].join(', ')}.`);
  }
  try {
    const r = await runMessageAction(actor(auth), m.viewer, id, b);
    return NextResponse.json({ data: r.body }, { status: r.status });
  } catch (err) {
    return v1Error(err);
  }
}

/** DELETE /api/v1/groups/messages/:id : borra una nota, o un mensaje propio para todos en WhatsApp. */
export async function groupsMessageDeleteV1(auth: ApiKeyAuth, id: string): Promise<NextResponse> {
  const limited = await limitWrites('groups', auth.personId);
  if (limited) return limited;
  const m = await v1Message(auth, id);
  if ('res' in m) return m.res;
  try {
    return NextResponse.json({ data: await runMessageDelete(actor(auth), m.viewer, id) });
  } catch (err) {
    return v1Error(err);
  }
}

/** GET /api/v1/groups/messages/:id/media : el archivo del mensaje (?download=1 lo baja siempre como archivo). */
export async function groupsMessageMediaV1(req: Request, auth: ApiKeyAuth, id: string): Promise<Response> {
  const { serveMessageMedia } = await import('@/lib/groups-media-serve');
  const viewer = await v1Viewer(auth);
  return serveMessageMedia(req, auth.user.id, id, async (chatId) => ((await canSeeChat(viewer, chatId)) ? null : apiError(404, 'not_found', 'Message not found.')));
}

// --------------------------------------------------------------------------------------------------------------------
// Subir un archivo para mandarlo

export interface V1Uploaded {
  url: string;
  mimetype: string;
  filename: string;
  size: number;
  kind?: string;
  width?: number;
  height?: number;
  duration?: number;
}

/** Guarda el archivo en Lines (privado: solo quien lo sube lo ve por /api/files; ya mandado, el chat lo sirve). */
async function store(auth: ApiKeyAuth, filename: string, declared: string, data: Buffer, extra: { kind?: string | null; duration?: number }): Promise<V1Uploaded> {
  const mimetype = chatAttachmentMime(filename, declared);
  const url = await saveUpload('chat', filename, declared, data, { app: 'groups', access: 'user', anyType: true, userId: auth.personId, workspaceId: auth.user.id });
  const out: V1Uploaded = { url, mimetype, filename, size: data.length };
  if (extra.kind) out.kind = extra.kind;
  if (mimetype.startsWith('image/')) {
    const dims = imageSize(data);
    if (dims && dims.width > 0 && dims.height > 0) Object.assign(out, dims);
  }
  if ((mimetype.startsWith('audio/') || mimetype.startsWith('video/')) && extra.duration && extra.duration > 0 && extra.duration <= 86_400) out.duration = Math.round(extra.duration);
  return out;
}

function nameFromUrl(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '').slice(0, 120) || 'file';
  } catch {
    return 'file';
  }
}

/**
 * POST /api/v1/groups/uploads : multipart (`file`, hasta 4 MB por pedido en Vercel; `kind`, `duration`) o JSON
 * { url, filename?, mimetype?, kind? } con una URL https pública que el servidor baja (safe-fetch: nada de la red
 * interna; hasta 16 MB). Devuelve el objeto `media` para POST /api/v1/groups/chats/:id/messages.
 */
export async function groupsUploadV1(req: Request, auth: ApiKeyAuth, fetcher: typeof safeFetch = safeFetch): Promise<NextResponse> {
  const limited = await limitWrites('groups', auth.personId);
  if (limited) return limited;
  try {
    if ((req.headers.get('content-type') ?? '').startsWith('multipart/form-data')) {
      const form = await req.formData().catch(() => null);
      const file = form?.get('file');
      if (!form || !(file instanceof File) || file.size === 0) return apiError(400, 'invalid_input', 'Send the file in the "file" field.');
      if (file.size > MAX_UPLOAD_SIZE) return apiError(413, 'file_too_large', 'File too large: send it as { "url" } instead.');
      const name = (file.name || 'file').slice(0, 200);
      const data = Buffer.from(await file.arrayBuffer());
      const out = await store(auth, name, (file.type || 'application/octet-stream').slice(0, 100), data, { kind: parseMediaKind(form.get('kind')), duration: Number(form.get('duration')) });
      return NextResponse.json({ data: out }, { status: 201 });
    }
    const b = await v1Json(req);
    const url = typeof b.url === 'string' ? b.url.slice(0, 2000) : '';
    if (!/^https:\/\//.test(url)) return apiError(400, 'invalid_url', 'url must be a public https URL.');
    let res: Response;
    try {
      res = await fetcher(url, { headers: { 'user-agent': 'zerosoft-api' } }, 20_000, { maxRedirects: 3, pinDns: true });
    } catch (err) {
      if (err instanceof UnsafeUrlError) throw err;
      return apiError(400, 'file_unreachable', 'The file URL could not be read.');
    }
    if (!res.ok) return apiError(400, 'file_unreachable', 'The file URL did not answer 200.');
    const data = await readBytesCapped(res, V1_URL_MEDIA_MAX);
    if (!data) return apiError(413, 'file_too_large', `Up to ${V1_URL_MEDIA_MAX / 1024 / 1024} MB.`);
    if (!data.length) return apiError(400, 'invalid_input', 'The file is empty.');
    const name = (typeof b.filename === 'string' && b.filename.trim().slice(0, 200)) || nameFromUrl(url);
    const declared = ((typeof b.mimetype === 'string' && b.mimetype) || res.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim().slice(0, 100);
    const out = await store(auth, name, declared, data, { kind: parseMediaKind(b.kind), duration: typeof b.duration === 'number' ? b.duration : undefined });
    return NextResponse.json({ data: out }, { status: 201 });
  } catch (err) {
    if (err instanceof UnsafeUrlError) return apiError(400, 'invalid_url', 'url must be a public https URL.');
    if (err instanceof UploadError) return apiError(err.status, err.code, err.code);
    return v1Error(err);
  }
}
