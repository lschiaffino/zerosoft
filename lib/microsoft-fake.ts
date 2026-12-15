/**
 * Microsoft Graph falso para tests y demo: un `fetch` que imita lo que usa el
 * CRM (perfil, delta de Bandeja/Enviados/calendario, borrador + send) con un
 * buzón en memoria. Solo se activa con MS_GRAPH_FAKE=1 y además NODE_ENV=test
 * o DEMO_MODE=true (mismo patrón que CRM_IMPORT_FAKE). En producción nunca.
 *
 * El buzón trae un hilo con ana@fake-outlook.test (uno entrante y uno
 * enviado) y una reunión con ella mañana. Lo enviado por el CRM se agrega a
 * Enviados y sale en el próximo delta.
 *
 * Para Inbox (lib/inbox/outlook.ts) además: más conversaciones (con adjuntos,
 * una imagen inline por cid y un hilo de ida y vuelta), carpetas (Bandeja,
 * Archivo, Enviados...), leído / no leído, mover, adjuntos al mandar (chicos
 * en base64 y grandes por sesión de subida) y el delta por versión: cada
 * cambio sube la versión y el delta devuelve lo que cambió desde el cursor,
 * con "@removed" para lo que salió de la carpeta. El listado de todo el buzón
 * (/me/messages paginado) y, con INBOX_FAKE_HISTORY=1, correo viejo en Archivo
 * para la importación de todo el correo.
 */

export const FAKE_OUTLOOK_EMAIL = 'demo.outlook@fake-outlook.test';
export const FAKE_OUTLOOK_CONTACT = 'ana@fake-outlook.test';
/** Calendarios del buzón falso para Cal: el principal y uno de equipo con un evento mañana. */
export const FAKE_OUTLOOK_DEFAULT_CALENDAR = 'fake-cal-default';
export const FAKE_OUTLOOK_TEAM_CALENDAR = 'fake-cal-team';
const GRAPH = 'https://graph.microsoft.com/v1.0';
/** Host de las sesiones de subida falsas (las de verdad son de outlook.office.com). */
export const FAKE_UPLOAD_BASE = 'https://outlook.office.com/fake-upload';
/** Ids de las carpetas del buzón falso (las de verdad son opacas; acá se reconocen). */
export const FAKE_FOLDERS = {
  inbox: 'fake-folder-inbox',
  archive: 'fake-folder-archive',
  sentitems: 'fake-folder-sent',
  deleteditems: 'fake-folder-deleted',
  junkemail: 'fake-folder-junk',
  drafts: 'fake-folder-drafts',
} as const;

export function fakeMicrosoftAllowed(): boolean {
  if (process.env.MS_GRAPH_FAKE !== '1') return false;
  return process.env.NODE_ENV === 'test' || process.env.DEMO_MODE === 'true';
}

interface FakeMessage {
  id: string;
  conversationId: string;
  internetMessageId: string;
  subject: string;
  bodyPreview: string;
  body: { contentType: string; content: string };
  from: { emailAddress: { address: string; name?: string } };
  toRecipients: Array<{ emailAddress: { address: string } }>;
  ccRecipients: Array<{ emailAddress: { address: string } }>;
  /** Solo en lo que se manda (Graph no lo muestra a quien recibe). */
  bccRecipients?: Array<{ emailAddress: { address: string } }>;
  receivedDateTime: string;
  sentDateTime: string;
  isDraft: boolean;
  isRead: boolean;
  parentFolderId: string;
  hasAttachments: boolean;
  /** Encabezados del correo (Graph los da con $select=internetMessageHeaders): List-Unsubscribe en el boletín. */
  internetMessageHeaders?: Array<{ name: string; value: string }>;
  attachments: FakeAttachment[];
  /** Versión del buzón en la que cambió por última vez (el delta devuelve lo que cambió después del cursor). */
  changedAt: number;
}

interface FakeAttachment {
  id: string;
  name: string;
  contentType: string;
  size: number;
  isInline: boolean;
  contentId?: string;
  bytes: Buffer;
}

interface FakeState {
  seq: number;
  /** Versión del buzón: sube con cada cambio de un mensaje. */
  version: number;
  inbox: FakeMessage[];
  sent: FakeMessage[];
  /** Lo archivado (Inbox: "Hecho" mueve acá) y lo borrado. */
  archive: FakeMessage[];
  deleted: FakeMessage[];
  /** Correo no deseado (Inbox: reportar spam mueve acá). */
  junk: FakeMessage[];
  /** Lo que salió de una carpeta (para el "@removed" del delta). */
  removed: Array<{ id: string; folder: 'inbox' | 'sentitems'; at: number }>;
  drafts: Map<string, FakeMessage>;
  /** Sesiones de subida de adjuntos grandes: el borrador, el archivo y lo recibido hasta ahora. */
  uploads: Map<string, { draftId: string; name: string; contentType: string; size: number; received: number; chunks: Buffer[] }>;
  events: Array<Record<string, unknown>>;
  /** Calendario de Cal: eventos por calendario (aparte de los del CRM). */
  calEvents: Array<Record<string, unknown> & { calendarId: string }>;
}

const g = globalThis as unknown as { __zsFakeGraph?: FakeState };

function msg(
  id: string,
  conv: string,
  from: string,
  to: string,
  subject: string,
  text: string,
  at: Date,
): FakeMessage {
  return {
    id,
    conversationId: conv,
    internetMessageId: `<${id}@fake-outlook.test>`,
    subject,
    bodyPreview: text.slice(0, 200),
    body: { contentType: 'html', content: `<p>${text}</p>` },
    from: { emailAddress: { address: from, name: from === FAKE_OUTLOOK_CONTACT ? 'Ana Outlook' : 'Demo' } },
    toRecipients: [{ emailAddress: { address: to } }],
    ccRecipients: [],
    receivedDateTime: at.toISOString(),
    sentDateTime: at.toISOString(),
    isDraft: false,
    isRead: true,
    parentFolderId: from === FAKE_OUTLOOK_EMAIL ? FAKE_FOLDERS.sentitems : FAKE_FOLDERS.inbox,
    hasAttachments: false,
    attachments: [],
    changedAt: 0,
  };
}

/** Correos de ejemplo para Inbox: otras personas (ninguna es contacto del CRM), con adjuntos y una imagen inline. */
function inboxSeed(now: number): { inbox: FakeMessage[]; sent: FakeMessage[] } {
  const at = (h: number) => new Date(now - h * 3_600_000);
  const unread = (m: FakeMessage) => ({ ...m, isRead: false });
  const invoice = unread(msg('fake-ol-in-2', 'fake-ol-conv-2', 'facturas@proveedor.fake-outlook.test', FAKE_OUTLOOK_EMAIL, 'Factura de noviembre', 'Te adjunto la factura de noviembre y el detalle de horas.', at(1)));
  invoice.from.emailAddress.name = 'Proveedor Demo';
  invoice.hasAttachments = true;
  invoice.attachments = [
    { id: 'fake-att-pdf', name: 'factura-noviembre.pdf', contentType: 'application/pdf', size: 52_114, isInline: false, bytes: Buffer.from('%PDF-1.4 factura de ejemplo\n') },
    { id: 'fake-att-big', name: 'detalle-de-horas.xlsx', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 6_300_000, isInline: false, bytes: Buffer.from('xlsx de ejemplo') },
  ];
  const news = unread(msg('fake-ol-in-3', 'fake-ol-conv-3', 'novedades@club.fake-outlook.test', FAKE_OUTLOOK_EMAIL, 'Novedades del club', 'Este mes hay torneo y clase abierta.', at(5)));
  news.from.emailAddress.name = 'Club Demo';
  news.body = {
    contentType: 'html',
    content: '<h2>Novedades</h2><p>Este mes hay <b>torneo</b> y clase abierta.</p><p><img src="cid:logo@club.fake-outlook.test" alt="Logo del club" width="40" height="40"></p>',
  };
  // Un boletín: se da de baja por correo (List-Unsubscribe con mailto, sin la baja en un clic).
  news.internetMessageHeaders = [{ name: 'List-Unsubscribe', value: '<mailto:baja@club.fake-outlook.test?subject=Baja>' }];
  // Una imagen solo inline: Outlook dice hasAttachments=false igual.
  news.attachments = [{ id: 'fake-att-logo', name: 'logo.png', contentType: 'image/png', size: 70, isInline: true, contentId: 'logo@club.fake-outlook.test', bytes: FAKE_PNG }];
  const q1 = msg('fake-ol-in-4a', 'fake-ol-conv-4', 'bruno@fake-outlook.test', FAKE_OUTLOOK_EMAIL, 'Mudanza del sábado', '¿Te sirve que pasemos a las 10?', at(30));
  q1.from.emailAddress.name = 'Bruno Demo';
  const r1 = msg('fake-ol-out-4', 'fake-ol-conv-4', FAKE_OUTLOOK_EMAIL, 'bruno@fake-outlook.test', 'Re: Mudanza del sábado', 'Sí, a las 10 está bien.', at(29));
  const q2 = unread(msg('fake-ol-in-4b', 'fake-ol-conv-4', 'bruno@fake-outlook.test', FAKE_OUTLOOK_EMAIL, 'Re: Mudanza del sábado', 'Genial. Llevo cajas de más por las dudas.', at(3)));
  q2.from.emailAddress.name = 'Bruno Demo';
  return { inbox: [invoice, news, q1, q2], sent: [r1] };
}

/** Un PNG de 1×1 de verdad (la imagen inline del correo del club). */
const FAKE_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

function state(): FakeState {
  if (!g.__zsFakeGraph) {
    const now = Date.now();
    const tomorrow = new Date(now + 86_400_000);
    tomorrow.setUTCHours(15, 0, 0, 0);
    const end = new Date(tomorrow.getTime() + 30 * 60_000);
    const seed = inboxSeed(now);
    const old = oldMail(now);
    g.__zsFakeGraph = {
      seq: 0,
      version: 0,
      inbox: [
        msg('fake-in-1', 'fake-conv-1', FAKE_OUTLOOK_CONTACT, FAKE_OUTLOOK_EMAIL, 'Question about the proposal', 'Hi! Can we review the pricing on Thursday?', new Date(now - 2 * 3_600_000)),
        ...seed.inbox,
      ],
      sent: [
        msg('fake-out-1', 'fake-conv-1', FAKE_OUTLOOK_EMAIL, FAKE_OUTLOOK_CONTACT, 'Re: Question about the proposal', 'Sure, Thursday works for me.', new Date(now - 3_600_000)),
        ...seed.sent,
      ],
      archive: old.archive,
      deleted: old.deleted,
      junk: [],
      removed: [],
      drafts: new Map(),
      uploads: new Map(),
      calEvents: [
        {
          id: 'fake-cal-team-1',
          calendarId: FAKE_OUTLOOK_TEAM_CALENDAR,
          subject: 'Team offsite',
          showAs: 'busy',
          isCancelled: false,
          start: { dateTime: new Date(tomorrow.getTime() - 2 * 3_600_000).toISOString().replace('Z', ''), timeZone: 'UTC' },
          end: { dateTime: new Date(tomorrow.getTime() - 3_600_000).toISOString().replace('Z', ''), timeZone: 'UTC' },
        },
      ],
      events: [
        {
          id: 'fake-event-1',
          iCalUId: 'fake-ical-1',
          subject: 'Pricing review with Ana',
          bodyPreview: 'Walk through the proposal',
          start: { dateTime: tomorrow.toISOString().replace('Z', ''), timeZone: 'UTC' },
          end: { dateTime: end.toISOString().replace('Z', ''), timeZone: 'UTC' },
          isCancelled: false,
          isOnlineMeeting: true,
          onlineMeeting: { joinUrl: 'https://teams.microsoft.com/l/meetup-join/fake' },
          organizer: { emailAddress: { address: FAKE_OUTLOOK_EMAIL } },
          attendees: [{ type: 'required', emailAddress: { address: FAKE_OUTLOOK_CONTACT, name: 'Ana Outlook' } }],
        },
      ],
    };
  }
  return g.__zsFakeGraph;
}

/** Eventos que Cal creó en el Outlook falso (para tests). */
export function fakeOutlookCalEvents(): Array<Record<string, unknown> & { calendarId: string }> {
  return state().calEvents;
}

/** Lo enviado por el CRM en el buzón falso (para tests). */
export function fakeOutlookSent(): FakeMessage[] {
  return state().sent;
}

export function resetFakeOutlook(): void {
  g.__zsFakeGraph = undefined;
}

export function fakeTokenResponse(params: Record<string, string>): {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
} {
  if (params.grant_type === 'authorization_code' && params.code !== 'fake-code') return { error: 'invalid_grant' };
  return {
    access_token: `fake-ms-access-${Date.now()}`,
    refresh_token: 'fake-ms-refresh',
    expires_in: 3600,
    scope: params.scope || 'openid email offline_access User.Read Mail.ReadWrite Mail.Send Calendars.Read',
  };
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}

function deltaPage(items: unknown[], kind: string, cursor: number): Response {
  return json({ value: items, '@odata.deltaLink': `${GRAPH}/fake-delta/${kind}?cursor=${cursor}` });
}

/** Lo que devuelve Graph de un mensaje: sin los bytes de los adjuntos ni la versión interna. */
function wire(m: FakeMessage): Record<string, unknown> {
  const { attachments, changedAt, ...rest } = m;
  void attachments;
  void changedAt;
  return rest;
}

function attachmentWire(a: FakeAttachment, withBytes: boolean): Record<string, unknown> {
  return {
    '@odata.type': '#microsoft.graph.fileAttachment',
    id: a.id,
    name: a.name,
    contentType: a.contentType,
    size: a.size,
    isInline: a.isInline,
    ...(a.contentId ? { contentId: a.contentId } : {}),
    ...(withBytes ? { contentBytes: a.bytes.toString('base64') } : {}),
  };
}

function folderList(s: FakeState, folderId: string): FakeMessage[] | null {
  if (folderId === FAKE_FOLDERS.inbox) return s.inbox;
  if (folderId === FAKE_FOLDERS.sentitems) return s.sent;
  if (folderId === FAKE_FOLDERS.archive) return s.archive;
  if (folderId === FAKE_FOLDERS.deleteditems) return s.deleted;
  if (folderId === FAKE_FOLDERS.junkemail) return (s.junk ??= []);
  return null;
}

function allMessages(s: FakeState): FakeMessage[] {
  return [...s.inbox, ...s.sent, ...s.archive, ...s.deleted, ...(s.junk ?? [])];
}

function touch(s: FakeState, m: FakeMessage): void {
  s.version += 1;
  m.changedAt = s.version;
}

/** Mueve un mensaje de carpeta (el id no cambia: ids inmutables). */
function moveMessage(s: FakeState, m: FakeMessage, dest: string): boolean {
  const from = folderList(s, m.parentFolderId);
  const to = folderList(s, dest);
  if (!from || !to) return false;
  if (from === to) return true;
  from.splice(from.indexOf(m), 1);
  const left = m.parentFolderId === FAKE_FOLDERS.inbox ? 'inbox' : m.parentFolderId === FAKE_FOLDERS.sentitems ? 'sentitems' : null;
  m.parentFolderId = dest;
  to.push(m);
  touch(s, m);
  if (left) s.removed.push({ id: m.id, folder: left, at: s.version });
  return true;
}

/** Delta de Bandeja o Enviados: todo al empezar; después, lo que cambió desde el cursor y lo que salió de la carpeta. */
function mailDelta(s: FakeState, folder: 'inbox' | 'sentitems', cursor: number | null): Response {
  const list = folder === 'inbox' ? s.inbox : s.sent;
  const items: unknown[] =
    cursor === null
      ? list.map(wire)
      : [
          ...list.filter((m) => m.changedAt > cursor).map(wire),
          ...s.removed.filter((r) => r.folder === folder && r.at > cursor).map((r) => ({ id: r.id, '@removed': { reason: 'deleted' } })),
        ];
  return deltaPage(items, folder, s.version);
}

/**
 * El listado de todo el buzón (GET /me/messages sin $filter): del más nuevo al más viejo, de a `$top` (como mucho 50,
 * la preferencia odata.maxpagesize), con `@odata.nextLink` por `$skip` y `@odata.count` si se pide `$count=true`.
 */
function listAll(s: FakeState, url: URL): Response {
  const all = allMessages(s).sort((a, b) => b.receivedDateTime.localeCompare(a.receivedDateTime));
  const top = Math.min(Math.max(Number(url.searchParams.get('$top')) || 10, 1), 50);
  const skip = Math.max(Number(url.searchParams.get('$skip')) || 0, 0);
  const page = all.slice(skip, skip + top);
  const next = new URLSearchParams(url.searchParams);
  next.delete('$count');
  next.set('$skip', String(skip + top));
  return json({
    value: page.map((m) => ({ id: m.id, conversationId: m.conversationId, parentFolderId: m.parentFolderId, isDraft: m.isDraft, receivedDateTime: m.receivedDateTime })),
    ...(url.searchParams.get('$count') === 'true' ? { '@odata.count': all.length } : {}),
    ...(skip + top < all.length ? { '@odata.nextLink': `${GRAPH}/me/messages?${next.toString()}` } : {}),
  });
}

/**
 * Correo viejo para probar la importación de todo el buzón (INBOX_FAKE_HISTORY=1): 12 conversaciones de hace más
 * de 100 días en Archivo (la primera de ida y vuelta, con dos mensajes) y una en Eliminados, que no se importa.
 */
function oldMail(now: number): { archive: FakeMessage[]; deleted: FakeMessage[] } {
  if (process.env.INBOX_FAKE_HISTORY !== '1') return { archive: [], deleted: [] };
  const at = (d: number) => new Date(now - d * 86_400_000);
  const archive: FakeMessage[] = [];
  for (let i = 0; i < 12; i++) {
    const m = msg(`fake-ol-old-${i}`, `fake-ol-old-conv-${i}`, `viejo${i + 1}@fake-outlook.test`, FAKE_OUTLOOK_EMAIL, `Correo viejo ${i + 1}`, `Texto del correo viejo ${i + 1}`, at(100 + i * 7));
    m.from.emailAddress.name = `Contacto Viejo ${i + 1}`;
    m.parentFolderId = FAKE_FOLDERS.archive;
    archive.push(m);
  }
  const reply = msg('fake-ol-old-0r', 'fake-ol-old-conv-0', FAKE_OUTLOOK_EMAIL, 'viejo1@fake-outlook.test', 'Re: Correo viejo 1', 'Respuesta al correo viejo 1', at(99));
  reply.parentFolderId = FAKE_FOLDERS.archive;
  archive.push(reply);
  const gone = msg('fake-ol-old-deleted', 'fake-ol-old-conv-deleted', 'borrado@fake-outlook.test', FAKE_OUTLOOK_EMAIL, 'Correo borrado', 'Esto está en Eliminados', at(120));
  gone.parentFolderId = FAKE_FOLDERS.deleteditems;
  return { archive, deleted: [gone] };
}

/** Una sesión de subida falsa: recibe los pedazos en orden (Content-Range) y al completar agrega el adjunto al borrador. */
async function fakeUpload(s: FakeState, url: URL, init: RequestInit): Promise<Response> {
  const id = url.pathname.split('/').pop() ?? '';
  const up = s.uploads.get(id);
  if (!up || (init.method ?? 'GET').toUpperCase() !== 'PUT') return json({ error: { code: 'ErrorItemNotFound' } }, 404);
  const headers = new Headers(init.headers);
  // La subida de verdad no lleva el token (la URL ya autoriza): mandarlo es un error del cliente.
  if (headers.get('authorization')) return json({ error: { code: 'InvalidAuthenticationToken' } }, 401);
  const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(headers.get('content-range') ?? '');
  if (!range || Number(range[1]) !== up.received || Number(range[3]) !== up.size) return json({ error: { code: 'InvalidRange' } }, 416);
  const chunk = Buffer.from(new Uint8Array(await new Response(init.body as BodyInit).arrayBuffer()));
  if (chunk.length !== Number(range[2]) - Number(range[1]) + 1) return json({ error: { code: 'InvalidRange' } }, 416);
  up.chunks.push(chunk);
  up.received += chunk.length;
  if (up.received < up.size) return json({ nextExpectedRanges: [`${up.received}-`] }, 200);
  s.uploads.delete(id);
  const draft = s.drafts.get(up.draftId);
  if (!draft) return json({ error: { code: 'ErrorItemNotFound' } }, 404);
  s.seq += 1;
  draft.attachments.push({ id: `fake-att-up-${s.seq}`, name: up.name, contentType: up.contentType, size: up.size, isInline: false, bytes: Buffer.concat(up.chunks) });
  draft.hasAttachments = true;
  return new Response(null, { status: 201 });
}

/** Sesiones de subida abiertas sin terminar en el buzón falso (tests: no tiene que quedar ninguna). */
export function fakeOutlookUploadsOpen(): number {
  return state().uploads.size;
}

/** Un mensaje del buzón falso por id, con sus adjuntos (tests). */
export function fakeOutlookMessage(id: string): FakeMessage | undefined {
  return allMessages(state()).find((m) => m.id === id);
}

/** Lo que entra al buzón falso mientras Inbox está conectado (tests: el delta lo trae en la próxima sincronización). */
export function fakeOutlookReceive(input: { id: string; conversationId: string; from: string; subject: string; text: string; to?: string[]; cc?: string[] }): void {
  const s = state();
  const m = msg(input.id, input.conversationId, input.from, FAKE_OUTLOOK_EMAIL, input.subject, input.text, new Date());
  if (input.to) m.toRecipients = input.to.map((address) => ({ emailAddress: { address } }));
  if (input.cc) m.ccRecipients = input.cc.map((address) => ({ emailAddress: { address } }));
  m.isRead = false;
  touch(s, m);
  s.inbox.push(m);
}

export async function fakeGraphFetch(input: string | URL | Request, init: RequestInit = {}): Promise<Response> {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  if (url.href.startsWith(`${FAKE_UPLOAD_BASE}/`)) return fakeUpload(state(), url, init);
  const auth = new Headers(init.headers).get('authorization') ?? '';
  if (!auth.startsWith('Bearer fake-ms-access')) return json({ error: { code: 'InvalidAuthenticationToken' } }, 401);
  const s = state();
  const method = (init.method ?? 'GET').toUpperCase();
  const path = url.pathname.replace('/v1.0', '');

  if (path === '/me') return json({ mail: FAKE_OUTLOOK_EMAIL, displayName: 'Demo Outlook', userPrincipalName: FAKE_OUTLOOK_EMAIL });

  const wellKnown = /^\/me\/mailFolders\/(inbox|archive|sentitems|deleteditems|junkemail|drafts)$/.exec(path);
  if (wellKnown && method === 'GET') return json({ id: FAKE_FOLDERS[wellKnown[1] as keyof typeof FAKE_FOLDERS] });

  const folderMatch = /^\/me\/mailFolders\/(inbox|sentitems)\/messages\/delta$/.exec(path);
  if (folderMatch) return mailDelta(s, folderMatch[1] as 'inbox' | 'sentitems', null);
  const deltaMatch = /^\/fake-delta\/(inbox|sentitems|calendar)$/.exec(path);
  if (deltaMatch) {
    const cursor = Number(url.searchParams.get('cursor') ?? 0);
    if (deltaMatch[1] !== 'calendar') return mailDelta(s, deltaMatch[1] as 'inbox' | 'sentitems', cursor);
    return deltaPage(s.events.slice(cursor), 'calendar', s.events.length);
  }

  // ---- Inbox: una conversación, un mensaje, leído, mover y adjuntos ----
  if (path === '/me/messages' && method === 'GET') {
    const filter = url.searchParams.get('$filter');
    if (filter === null) return listAll(s, url);
    const conv = /conversationId eq '((?:[^']|'')*)'/.exec(filter)?.[1]?.replace(/''/g, "'");
    if (conv === undefined) return json({ error: { code: 'BadRequest' } }, 400);
    return json({ value: allMessages(s).filter((m) => m.conversationId === conv).map(wire) });
  }
  const attValue = /^\/me\/messages\/([^/]+)\/attachments\/([^/]+)\/\$value$/.exec(path);
  const attOne = attValue ? null : /^\/me\/messages\/([^/]+)\/attachments\/([^/]+)$/.exec(path);
  if ((attValue || (attOne && attOne[2] !== 'createUploadSession')) && method === 'GET') {
    const [, mid, aid] = (attValue ?? attOne)!;
    const m = [...allMessages(s), ...s.drafts.values()].find((x) => x.id === decodeURIComponent(mid));
    const a = m?.attachments.find((x) => x.id === decodeURIComponent(aid));
    if (!a) return json({ error: { code: 'ErrorItemNotFound' } }, 404);
    if (attValue) return new Response(new Uint8Array(a.bytes), { status: 200, headers: { 'content-type': a.contentType } });
    return json(attachmentWire(a, true));
  }
  const attList = /^\/me\/messages\/([^/]+)\/attachments$/.exec(path);
  if (attList && method === 'GET') {
    const m = allMessages(s).find((x) => x.id === decodeURIComponent(attList[1]));
    if (!m) return json({ error: { code: 'ErrorItemNotFound' } }, 404);
    return json({ value: m.attachments.map((a) => attachmentWire(a, false)) });
  }
  if (attList && method === 'POST') {
    const draft = s.drafts.get(decodeURIComponent(attList[1]));
    if (!draft) return json({ error: { code: 'ErrorItemNotFound' } }, 404);
    const body = JSON.parse(String(init.body ?? '{}')) as { name?: string; contentType?: string; contentBytes?: string; isInline?: boolean; contentId?: string };
    const bytes = Buffer.from(body.contentBytes ?? '', 'base64');
    // Graph no acepta más de 3 MB así: lo más grande va por sesión de subida.
    if (bytes.length > 3 * 1024 * 1024) return json({ error: { code: 'RequestEntityTooLarge' } }, 413);
    s.seq += 1;
    draft.attachments.push({ id: `fake-att-sm-${s.seq}`, name: body.name ?? 'file', contentType: body.contentType ?? 'application/octet-stream', size: bytes.length, isInline: body.isInline === true, ...(body.isInline && body.contentId ? { contentId: String(body.contentId) } : {}), bytes });
    draft.hasAttachments = true;
    return json({ id: `fake-att-sm-${s.seq}` }, 201);
  }
  const session = /^\/me\/messages\/([^/]+)\/attachments\/createUploadSession$/.exec(path);
  if (session && method === 'POST') {
    const draftId = decodeURIComponent(session[1]);
    if (!s.drafts.has(draftId)) return json({ error: { code: 'ErrorItemNotFound' } }, 404);
    const item = (JSON.parse(String(init.body ?? '{}')) as { AttachmentItem?: { name?: string; size?: number; contentType?: string } }).AttachmentItem ?? {};
    s.seq += 1;
    const id = `up-${s.seq}`;
    s.uploads.set(id, { draftId, name: item.name ?? 'file', contentType: item.contentType ?? 'application/octet-stream', size: Number(item.size) || 0, received: 0, chunks: [] });
    return json({ uploadUrl: `${FAKE_UPLOAD_BASE}/${id}`, nextExpectedRanges: ['0-'] }, 201);
  }
  const moveMatch = /^\/me\/messages\/([^/]+)\/move$/.exec(path);
  if (moveMatch && method === 'POST') {
    const m = allMessages(s).find((x) => x.id === decodeURIComponent(moveMatch[1]));
    if (!m) return json({ error: { code: 'ErrorItemNotFound' } }, 404);
    const dest = String((JSON.parse(String(init.body ?? '{}')) as { destinationId?: string }).destinationId ?? '');
    const target = (FAKE_FOLDERS as Record<string, string>)[dest] ?? dest;
    if (!moveMessage(s, m, target)) return json({ error: { code: 'ErrorInvalidIdMalformed' } }, 400);
    return json(wire(m), 201);
  }
  const oneMsg = /^\/me\/messages\/([^/]+)$/.exec(path);
  if (oneMsg && method === 'GET') {
    const m = allMessages(s).find((x) => x.id === decodeURIComponent(oneMsg[1]));
    if (!m) return json({ error: { code: 'ErrorItemNotFound' } }, 404);
    return json({ ...wire(m), webLink: `https://outlook.office365.com/owa/?ItemID=${encodeURIComponent(m.id)}&exvsurl=1&viewmodel=ReadMessageItem` });
  }
  if (oneMsg && method === 'PATCH' && !s.drafts.has(decodeURIComponent(oneMsg[1]))) {
    const m = allMessages(s).find((x) => x.id === decodeURIComponent(oneMsg[1]));
    if (!m) return json({ error: { code: 'ErrorItemNotFound' } }, 404);
    const body = JSON.parse(String(init.body ?? '{}')) as { isRead?: boolean };
    if (typeof body.isRead === 'boolean' && body.isRead !== m.isRead) {
      m.isRead = body.isRead;
      touch(s, m);
    }
    return json(wire(m));
  }
  if (path === '/me/calendarView/delta') return deltaPage(s.events, 'calendar', s.events.length);

  // ---- Calendario de Cal ----
  if (path === '/me/calendars' && method === 'GET') {
    return json({
      value: [
        { id: FAKE_OUTLOOK_DEFAULT_CALENDAR, name: 'Calendar', isDefaultCalendar: true, canEdit: true },
        { id: FAKE_OUTLOOK_TEAM_CALENDAR, name: 'Team', isDefaultCalendar: false, canEdit: false },
      ],
    });
  }
  const viewMatch = /^\/me\/calendars\/([^/]+)\/calendarView$/.exec(path);
  if (viewMatch && method === 'GET') {
    const cal = decodeURIComponent(viewMatch[1]);
    const from = Date.parse(url.searchParams.get('startDateTime') ?? '');
    const to = Date.parse(url.searchParams.get('endDateTime') ?? '');
    const at = (d: unknown) => Date.parse(`${String((d as { dateTime?: string })?.dateTime ?? '')}Z`);
    return json({
      value: s.calEvents.filter((e) => e.calendarId === cal && at(e.start) < to && at(e.end) > from),
    });
  }
  const createMatch = /^\/me\/calendars\/([^/]+)\/events$/.exec(path);
  if ((createMatch || path === '/me/events') && method === 'POST') {
    const body = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
    s.seq += 1;
    const id = `fake-cal-event-${s.seq}`;
    const ev = {
      ...body,
      id,
      calendarId: createMatch ? decodeURIComponent(createMatch[1]) : FAKE_OUTLOOK_DEFAULT_CALENDAR,
      showAs: 'busy',
      onlineMeeting: body.isOnlineMeeting ? { joinUrl: `https://teams.microsoft.com/l/meetup-join/fake-${s.seq}` } : null,
    };
    s.calEvents.push(ev);
    return json(ev, 201);
  }
  const eventMatch = /^\/me\/events\/([^/]+)$/.exec(path);
  if (eventMatch && (method === 'PATCH' || method === 'DELETE')) {
    const i = s.calEvents.findIndex((e) => e.id === decodeURIComponent(eventMatch[1]));
    if (i < 0) return json({ error: { code: 'ErrorItemNotFound' } }, 404);
    if (method === 'DELETE') {
      s.calEvents.splice(i, 1);
      return new Response(null, { status: 204 });
    }
    Object.assign(s.calEvents[i], JSON.parse(String(init.body ?? '{}')));
    return json(s.calEvents[i]);
  }

  if (path === '/me/messages' && method === 'POST') {
    const body = JSON.parse(String(init.body ?? '{}')) as Partial<FakeMessage>;
    s.seq += 1;
    const id = `fake-draft-${s.seq}`;
    const draft: FakeMessage = {
      ...msg(id, `fake-conv-new-${s.seq}`, FAKE_OUTLOOK_EMAIL, '', body.subject ?? '', '', new Date()),
      body: (body.body as FakeMessage['body']) ?? { contentType: 'html', content: '' },
      toRecipients: (body.toRecipients as FakeMessage['toRecipients']) ?? [],
      ccRecipients: (body.ccRecipients as FakeMessage['ccRecipients']) ?? [],
      bccRecipients: (body.bccRecipients as FakeMessage['ccRecipients']) ?? [],
      isDraft: true,
    };
    s.drafts.set(id, draft);
    return json(wire(draft), 201);
  }
  const replyMatch = /^\/me\/messages\/([^/]+)\/createReply$/.exec(path);
  if (replyMatch && method === 'POST') {
    const original = allMessages(s).find((m) => m.id === decodeURIComponent(replyMatch[1]));
    if (!original) return json({ error: { code: 'ErrorItemNotFound' } }, 404);
    s.seq += 1;
    const id = `fake-draft-${s.seq}`;
    const draft: FakeMessage = {
      ...msg(id, original.conversationId, FAKE_OUTLOOK_EMAIL, original.from.emailAddress.address, `Re: ${original.subject.replace(/^Re:\s*/i, '')}`, '', new Date()),
      isDraft: true,
    };
    s.drafts.set(id, draft);
    return json(wire(draft), 201);
  }
  const sendMatch = /^\/me\/messages\/([^/]+)\/send$/.exec(path);
  if (sendMatch && method === 'POST') {
    const id = decodeURIComponent(sendMatch[1]);
    const draft = s.drafts.get(id);
    if (!draft) return json({ error: { code: 'ErrorItemNotFound' } }, 404);
    s.drafts.delete(id);
    const now = new Date().toISOString();
    const sent: FakeMessage = { ...draft, isDraft: false, isRead: true, parentFolderId: FAKE_FOLDERS.sentitems, sentDateTime: now, receivedDateTime: now, bodyPreview: draft.body.content.replace(/<[^>]+>/g, ' ').slice(0, 200) };
    touch(s, sent);
    s.sent.push(sent);
    return new Response(null, { status: 202 });
  }
  const patchMatch = /^\/me\/messages\/([^/]+)$/.exec(path);
  if (patchMatch && method === 'PATCH') {
    const draft = s.drafts.get(decodeURIComponent(patchMatch[1]));
    if (!draft) return json({ error: { code: 'ErrorItemNotFound' } }, 404);
    const body = JSON.parse(String(init.body ?? '{}')) as Partial<FakeMessage>;
    if (body.body) draft.body = body.body as FakeMessage['body'];
    if (body.toRecipients) draft.toRecipients = body.toRecipients as FakeMessage['toRecipients'];
    if (body.ccRecipients) draft.ccRecipients = body.ccRecipients as FakeMessage['ccRecipients'];
    if (body.bccRecipients) draft.bccRecipients = body.bccRecipients as FakeMessage['ccRecipients'];
    if (typeof body.subject === 'string') draft.subject = body.subject;
    return json(wire(draft));
  }
  return json({ error: { code: 'NotFound', path } }, 404);
}
