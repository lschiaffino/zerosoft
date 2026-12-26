/**
 * Gmail API (REST) — lo que necesita el CRM: perfil + historyId, history
 * incremental, listado para el sync completo, mensaje completo parseado
 * (headers, cuerpo texto/HTML) y envío como el usuario (gmail.send).
 * Sin SDK: fetch directo, así los tests mockean `fetch` y nada sale a la red.
 * Server-only.
 */
import { parseListUnsubscribe, type UnsubInfo } from './inbox/unsubscribe-header';
import { isAutomatedMail } from './inbox/away-rules';

const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const GMAIL_UPLOAD_API = 'https://gmail.googleapis.com/upload/gmail/v1/users/me';

export const GMAIL_READ_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';

/** El token tiene permiso de envío (conexiones viejas solo tenían lectura). */
export function scopeAllowsSend(scope: string | null | undefined): boolean {
  return (scope ?? '').split(/\s+/).includes(GMAIL_SEND_SCOPE);
}

export class GmailApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function gmailRequest<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${GMAIL_API}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
  }).catch(() => null);
  if (!res) throw new GmailApiError(0, 'network_error');
  if (!res.ok) throw new GmailApiError(res.status, `gmail_${res.status}`);
  return (await res.json().catch(() => ({}))) as T;
}

export async function gmailProfile(token: string): Promise<{ emailAddress: string; historyId: string }> {
  const p = await gmailRequest<{ emailAddress?: string; historyId?: string }>(token, '/profile');
  return { emailAddress: p.emailAddress ?? '', historyId: String(p.historyId ?? '') };
}

export interface GmailHistoryPage {
  /** Ids de mensajes agregados, en orden, con el id del registro de history. */
  added: Array<{ id: string; threadId: string; historyId: string }>;
  nextPageToken: string | null;
  historyId: string;
}

/**
 * Cambios desde startHistoryId (solo messageAdded). Si el historyId es muy
 * viejo Gmail responde 404: quien llama hace un sync completo.
 */
export async function gmailListHistory(
  token: string,
  startHistoryId: string,
  pageToken?: string | null,
): Promise<GmailHistoryPage> {
  const params = new URLSearchParams({ startHistoryId, historyTypes: 'messageAdded', maxResults: '100' });
  if (pageToken) params.set('pageToken', pageToken);
  const data = await gmailRequest<{
    history?: Array<{ id: string; messagesAdded?: Array<{ message: { id: string; threadId: string } }> }>;
    nextPageToken?: string;
    historyId?: string;
  }>(token, `/history?${params.toString()}`);
  const added: GmailHistoryPage['added'] = [];
  for (const h of data.history ?? []) {
    for (const m of h.messagesAdded ?? []) {
      added.push({ id: m.message.id, threadId: m.message.threadId, historyId: String(h.id) });
    }
  }
  return { added, nextPageToken: data.nextPageToken ?? null, historyId: String(data.historyId ?? startHistoryId) };
}

export async function gmailListMessages(
  token: string,
  q: string,
  maxResults: number,
  pageToken?: string | null,
): Promise<{ messages: Array<{ id: string; threadId: string }>; nextPageToken: string | null }> {
  const params = new URLSearchParams({ q, maxResults: String(Math.min(Math.max(maxResults, 1), 500)) });
  if (pageToken) params.set('pageToken', pageToken);
  const data = await gmailRequest<{ messages?: Array<{ id: string; threadId: string }>; nextPageToken?: string }>(
    token,
    `/messages?${params.toString()}`,
  );
  return { messages: data.messages ?? [], nextPageToken: data.nextPageToken ?? null };
}

// ---------- Parseo de mensajes ----------

interface GmailPart {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: Array<{ name: string; value: string }>;
  body?: { data?: string; size?: number; attachmentId?: string };
  parts?: GmailPart[];
}

/** Un adjunto de un correo: la parte del mensaje (partId) para pedirlo después, nombre, tipo y tamaño en bytes. */
export interface GmailAttachmentRef {
  part: string;
  name: string;
  type: string;
  size: number;
  /** Content-ID sin los <>: una imagen puesta dentro del HTML (src="cid:…"), como el logo de una firma. */
  cid?: string;
}

/** El Content-ID de una parte, sin los <> y en minúsculas (así lo busca el HTML). */
function contentIdOf(part: GmailPart): string {
  const raw = part.headers?.find((h) => h.name.toLowerCase() === 'content-id')?.value ?? '';
  return raw.trim().replace(/^<|>$/g, '').trim().toLowerCase().slice(0, 200);
}

interface GmailMessage {
  id: string;
  threadId?: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: GmailPart;
}

export interface ParsedGmailMessage {
  id: string;
  threadId: string;
  labelIds: string[];
  subject: string;
  from: string;
  to: string;
  cc: string;
  /** Copia oculta: Gmail la deja solo en la copia de quien lo mandó (Enviados). */
  bcc?: string;
  messageId: string;
  inReplyTo: string;
  references: string;
  snippet: string;
  text: string;
  html: string;
  internalDate: string; // ISO
  /** Adjuntos (no los inline del HTML, como la imagen de una firma). Hasta 20. */
  attachments?: GmailAttachmentRef[];
  /**
   * Imágenes del HTML sin nombre de archivo, solo con Content-ID (src="cid:…"). Aparte de los adjuntos: no ocupan sus
   * 20 lugares ni salen en la lista para bajar; el documento del correo las pone en su lugar. Hasta 20.
   */
  inline?: GmailAttachmentRef[];
  /** Cómo darse de baja de la lista (List-Unsubscribe y List-Unsubscribe-Post), si el correo lo dice. */
  unsub?: UnsubInfo;
  /** Lo mandó una máquina (Auto-Submitted, Precedence bulk...; lib/inbox/away-rules.ts): sin respuesta automática. */
  auto?: boolean;
}

function b64urlDecode(data: string): string {
  return Buffer.from(data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
}

function collectBodies(part: GmailPart | undefined, out: { text: string[]; html: string[]; attachments: GmailAttachmentRef[]; inline: GmailAttachmentRef[] }): void {
  if (!part) return;
  // Un adjunto: solo su referencia (el archivo se pide al bajarlo). También las imágenes puestas dentro del texto (inline
  // con Content-ID): Inbox muestra el correo como texto, así que si no se listan no hay forma de verlas.
  const mime = (part.mimeType ?? '').toLowerCase();
  const cid = contentIdOf(part);
  const size = Math.max(0, Math.round(Number(part.body?.size ?? 0)) || 0);
  // Una imagen dentro del HTML sin nombre de archivo (solo con Content-ID): va aparte (ver `inline`).
  if (!part.filename && cid && mime.startsWith('image/')) {
    if (part.partId !== undefined && out.inline.length < 20) {
      out.inline.push({ part: part.partId.slice(0, 40), name: `image.${mime.slice(6).replace(/[^a-z0-9]/g, '').slice(0, 8) || 'img'}`, type: mime.slice(0, 100), size, cid });
    }
    return;
  }
  if (part.filename) {
    if (part.partId !== undefined && out.attachments.length < 20) {
      out.attachments.push({
        part: part.partId.slice(0, 40),
        // Cortado por caracteres (no por mitades de un emoji).
        name: Array.from(part.filename.replace(/[\r\n]+/g, ' ')).slice(0, 200).join(''),
        type: (part.mimeType ?? 'application/octet-stream').slice(0, 100),
        size,
        ...(cid ? { cid } : {}),
      });
    }
    return;
  }
  // Una invitación de calendario puesta en el cuerpo, sin nombre de archivo (Outlook y otros): se lista como invite.ics,
  // para bajarla y para que el correo entre en la división Calendario.
  if (mime === 'text/calendar') {
    if (part.partId !== undefined && out.attachments.length < 20) {
      out.attachments.push({ part: part.partId.slice(0, 40), name: 'invite.ics', type: 'text/calendar', size: Math.max(0, Math.round(Number(part.body?.size ?? 0)) || 0) });
    }
    return;
  }
  if (part.body?.data) {
    if (mime === 'text/plain') out.text.push(b64urlDecode(part.body.data));
    else if (mime === 'text/html') out.html.push(b64urlDecode(part.body.data));
  }
  for (const p of part.parts ?? []) collectBodies(p, out);
}

export function parseGmailMessage(data: GmailMessage): ParsedGmailMessage {
  const headers = new Map((data.payload?.headers ?? []).map((h) => [h.name.toLowerCase(), h.value]));
  const bodies = { text: [] as string[], html: [] as string[], attachments: [] as GmailAttachmentRef[], inline: [] as GmailAttachmentRef[] };
  collectBodies(data.payload, bodies);
  const internalMs = Number(data.internalDate ?? 0);
  const unsub = parseListUnsubscribe(headers.get('list-unsubscribe'), headers.get('list-unsubscribe-post'));
  const auto = isAutomatedMail((name) => headers.get(name));
  return {
    id: data.id,
    threadId: data.threadId ?? '',
    labelIds: data.labelIds ?? [],
    subject: headers.get('subject') ?? '',
    from: headers.get('from') ?? '',
    to: headers.get('to') ?? '',
    cc: headers.get('cc') ?? '',
    bcc: headers.get('bcc') ?? '',
    messageId: headers.get('message-id') ?? '',
    inReplyTo: headers.get('in-reply-to') ?? '',
    references: headers.get('references') ?? '',
    snippet: data.snippet ?? '',
    text: bodies.text.join('\n'),
    html: bodies.html.join('\n'),
    internalDate: internalMs ? new Date(internalMs).toISOString() : new Date().toISOString(),
    ...(bodies.attachments.length ? { attachments: bodies.attachments } : {}),
    ...(bodies.inline.length ? { inline: bodies.inline } : {}),
    ...(unsub ? { unsub } : {}),
    ...(auto ? { auto } : {}),
  };
}

function findPart(part: GmailPart | undefined, partId: string): GmailPart | null {
  if (!part) return null;
  if (part.partId === partId) return part;
  for (const p of part.parts ?? []) {
    const hit = findPart(p, partId);
    if (hit) return hit;
  }
  return null;
}

/**
 * Los bytes de un adjunto: se relee el mensaje para tomar el attachmentId de esa parte (Gmail puede cambiarlo entre
 * lecturas) y se pide el archivo. null si la parte ya no está o no es un adjunto.
 */
export async function gmailAttachmentBytes(token: string, messageId: string, partId: string): Promise<Buffer | null> {
  const data = await gmailRequest<GmailMessage>(token, `/messages/${encodeURIComponent(messageId)}?format=full`);
  const part = findPart(data.payload, partId);
  // Un adjunto, la invitación de calendario puesta en el cuerpo (listada como invite.ics) o una imagen del HTML (Content-ID).
  if (!part || (!part.filename && (part.mimeType ?? '').toLowerCase() !== 'text/calendar' && !contentIdOf(part))) return null;
  if (part.body?.data) return Buffer.from(part.body.data.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  const id = part.body?.attachmentId;
  if (!id) return null;
  const att = await gmailRequest<{ data?: string }>(token, `/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(id)}`);
  return att.data ? Buffer.from(att.data.replace(/-/g, '+').replace(/_/g, '/'), 'base64') : null;
}

/**
 * Los bytes de varias partes de un mensaje con un solo pedido del mensaje (y, para las que vienen aparte, sus pedidos en
 * paralelo). Solo partes con Content-ID o nombre de archivo; la que falla queda afuera.
 */
export async function gmailPartsBytes(token: string, messageId: string, partIds: string[]): Promise<Map<string, Buffer>> {
  const out = new Map<string, Buffer>();
  const data = await gmailRequest<GmailMessage>(token, `/messages/${encodeURIComponent(messageId)}?format=full`);
  const decode = (b64: string) => Buffer.from(b64.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  await Promise.all(
    [...new Set(partIds)].slice(0, 20).map(async (id) => {
      const part = findPart(data.payload, id);
      if (!part || (!part.filename && !contentIdOf(part))) return;
      if (part.body?.data) {
        out.set(id, decode(part.body.data));
        return;
      }
      const att = part.body?.attachmentId;
      if (!att) return;
      const r = await gmailRequest<{ data?: string }>(token, `/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(att)}`).catch(() => null);
      if (r?.data) out.set(id, decode(r.data));
    }),
  );
  return out;
}

export async function gmailGetMessage(token: string, id: string): Promise<ParsedGmailMessage> {
  const data = await gmailRequest<GmailMessage>(token, `/messages/${encodeURIComponent(id)}?format=full`);
  return parseGmailMessage(data);
}

/** Emails (minúsculas) de un header From/To/Cc: "Ana <ana@x.com>, bob@y.com". */
export function parseAddressList(header: string): string[] {
  const out = new Set<string>();
  for (const m of header.matchAll(/[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) {
    out.add(m[0].toLowerCase());
  }
  return [...out];
}

// ---------- Envío ----------

/** Header con caracteres no ASCII → encoded-word UTF-8 (RFC 2047). */
function encodeHeader(value: string): string {
  const clean = value.replace(/[\r\n]+/g, ' ');
  // eslint-disable-next-line no-control-regex
  if (/^[\x00-\x7F]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
}

function wrap76(b64: string): string {
  return b64.replace(/(.{76})/g, '$1\r\n');
}

export interface MimeInput {
  from: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
  inReplyTo?: string;
  references?: string;
  messageId?: string;
  headers?: Record<string, string>;
  /** Adjuntos: con ellos el mensaje va como multipart/mixed (el cuerpo primero, parte "0"; los archivos, "1", "2"...). */
  attachments?: Array<{ filename: string; mimetype: string; data: Buffer }>;
  /**
   * Imágenes dentro del HTML (src="cid:…"): con HTML, el cuerpo va como multipart/related (el texto y el HTML primero,
   * después cada imagen con su Content-ID). Sin adjuntos son las partes "1", "2"...; con adjuntos, "0.1", "0.2"...
   */
  inline?: MimeInlineImage[];
}

/** Una imagen puesta dentro del HTML de un correo: `cid` sin los <>. */
export interface MimeInlineImage {
  cid: string;
  filename: string;
  mimetype: string;
  data: Buffer;
}

/** Las partes de Gmail de las imágenes de `inline` en el correo que arma buildMime (en el mismo orden). */
export function inlinePartIds(count: number, withAttachments: boolean): string[] {
  return Array.from({ length: count }, (_, i) => (withAttachments ? `0.${i + 1}` : String(i + 1)));
}

const safeMimeType = (t: string) => (/^[\w.+-]+\/[\w.+-]+$/.test(t) ? t : 'application/octet-stream');

/** El texto, o el texto y el HTML (multipart/alternative), como parte MIME (sus encabezados, línea vacía y contenido). */
function mimeAlternative(text: string, html?: string): string[] {
  const textPart = wrap76(Buffer.from(text, 'utf8').toString('base64'));
  if (!html) return ['Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', textPart];
  const boundary = `zs_${crypto.randomUUID().replace(/-/g, '')}`;
  return [
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    textPart,
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(Buffer.from(html, 'utf8').toString('base64')),
    `--${boundary}--`,
  ];
}

/** El cuerpo: texto y HTML y, si el HTML tiene imágenes propias, todo dentro de un multipart/related. */
function mimeBody(text: string, html?: string, inline: MimeInlineImage[] = []): string[] {
  if (!html || !inline.length) return mimeAlternative(text, html);
  const related = `zs_${crypto.randomUUID().replace(/-/g, '')}`;
  const lines = [`Content-Type: multipart/related; boundary="${related}"`, '', `--${related}`, ...mimeAlternative(text, html)];
  for (const img of inline) {
    // El Content-ID sin <, >, espacios ni saltos (lo arma el servidor, pero nunca puede romper el encabezado).
    const cid = img.cid.replace(/[^\w.@+-]/g, '').slice(0, 200) || 'image';
    lines.push(
      `--${related}`,
      `Content-Type: ${safeMimeType(img.mimetype)}`,
      `Content-Disposition: inline; ${dispositionFilename(img.filename)}`,
      `Content-ID: <${cid}>`,
      'Content-Transfer-Encoding: base64',
      '',
      wrap76(img.data.toString('base64')),
    );
  }
  lines.push(`--${related}--`);
  return lines;
}

/** Nombre de archivo para Content-Disposition: ASCII seguro y, si hace falta, la versión UTF-8 (RFC 2231). */
function dispositionFilename(name: string): string {
  const clean = name.replace(/[\r\n"\\]+/g, ' ').trim() || 'file';
  const ascii = clean.replace(/[^\x20-\x7E]/g, '_');
  // eslint-disable-next-line no-control-regex
  return /^[\x20-\x7E]*$/.test(clean) ? `filename="${ascii}"` : `filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(clean)}`;
}

/** Mensaje RFC 822 (multipart/alternative si hay HTML, related si tiene imágenes, mixed si tiene adjuntos), listo para base64url. */
export function buildMime(input: MimeInput): string {
  const lines: string[] = [
    `From: ${encodeHeader(input.from)}`,
    `To: ${encodeHeader(input.to)}`,
    `Subject: ${encodeHeader(input.subject)}`,
    'MIME-Version: 1.0',
  ];
  if (input.messageId) lines.push(`Message-ID: ${input.messageId}`);
  if (input.inReplyTo) lines.push(`In-Reply-To: ${input.inReplyTo}`);
  if (input.references) lines.push(`References: ${input.references}`);
  for (const [k, v] of Object.entries(input.headers ?? {})) lines.push(`${k}: ${encodeHeader(v)}`);
  const body = mimeBody(input.text, input.html, input.inline);
  if (input.attachments?.length) {
    // multipart/mixed: el cuerpo (texto, o texto y HTML, con sus imágenes) y después cada archivo.
    const mixed = `zs_${crypto.randomUUID().replace(/-/g, '')}`;
    lines.push(`Content-Type: multipart/mixed; boundary="${mixed}"`, '', `--${mixed}`, ...body);
    for (const a of input.attachments) {
      lines.push(
        `--${mixed}`,
        `Content-Type: ${safeMimeType(a.mimetype)}`,
        `Content-Disposition: attachment; ${dispositionFilename(a.filename)}`,
        'Content-Transfer-Encoding: base64',
        '',
        wrap76(a.data.toString('base64')),
      );
    }
    lines.push(`--${mixed}--`);
    return lines.join('\r\n');
  }
  lines.push(...body);
  return lines.join('\r\n');
}

export async function gmailSend(
  token: string,
  mime: string,
  threadId?: string | null,
): Promise<{ id: string; threadId: string }> {
  // Grande (con adjuntos): por la subida de Gmail (hasta 35 MB); el envío con JSON corta en unos 5 MB.
  if (mime.length > 3_000_000) {
    const boundary = `zs_${crypto.randomUUID().replace(/-/g, '')}`;
    const body = [
      `--${boundary}`,
      'Content-Type: application/json; charset=UTF-8',
      '',
      JSON.stringify(threadId ? { threadId } : {}),
      `--${boundary}`,
      'Content-Type: message/rfc822',
      '',
      mime,
      `--${boundary}--`,
    ].join('\r\n');
    const res = await fetch(`${GMAIL_UPLOAD_API}/messages/send?uploadType=multipart`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': `multipart/related; boundary=${boundary}` },
      body,
    }).catch(() => null);
    if (!res) throw new GmailApiError(0, 'network_error');
    if (!res.ok) throw new GmailApiError(res.status, `gmail_${res.status}`);
    const data = (await res.json().catch(() => ({}))) as { id?: string; threadId?: string };
    return { id: data.id ?? '', threadId: data.threadId ?? '' };
  }
  const raw = Buffer.from(mime, 'utf8').toString('base64url');
  const data = await gmailRequest<{ id?: string; threadId?: string }>(token, '/messages/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(threadId ? { raw, threadId } : { raw }),
  });
  return { id: data.id ?? '', threadId: data.threadId ?? '' };
}

/** Message-ID del mensaje enviado (Gmail lo genera): se lee con format=metadata. */
export async function gmailMessageIdHeader(token: string, id: string): Promise<string> {
  const params = new URLSearchParams({ format: 'metadata', metadataHeaders: 'Message-ID' });
  const data = await gmailRequest<GmailMessage>(token, `/messages/${encodeURIComponent(id)}?${params.toString()}`).catch(
    () => null,
  );
  const h = data?.payload?.headers?.find((x) => x.name.toLowerCase() === 'message-id');
  return h?.value ?? '';
}
