/**
 * Inbox: Outlook y Microsoft 365 por Microsoft Graph (la misma app de Entra ID que el CRM y Cal: MS_CLIENT_ID,
 * MS_CLIENT_SECRET y opcional MS_TENANT_ID; el redirect es el del CRM, /api/integrations/outlook/callback, que
 * reconoce el state "inbox." y pasa la vuelta acá).
 *
 * Una cuenta de Outlook es una cuenta de correo de Inbox como Gmail: `kind` 'gmail' (el canal de correo; el nombre
 * quedó de cuando Gmail era el único) con `provider` 'microsoft'. Así todo lo que Inbox hace con un hilo de correo
 * (lista, carpetas, búsqueda, IA, firma, confirmación de lectura) vale igual, y lo que habla con el proveedor pasa
 * por lib/inbox/email-provider.ts.
 *
 * - Hilos: las conversaciones de Graph (conversationId) que tienen algo en la Bandeja de entrada.
 * - Sincronización: delta query de Bandeja y Enviados. La primera vez, los últimos 60 días (hasta 80
 *   conversaciones); después, solo lo que cambió (nuevo, leído, movido). Cada conversación tocada se vuelve a leer
 *   entera y se guarda con lo mismo que Gmail (applyGmailThread): en la Bandeja = no está en Hecho; leído igual.
 * - Hecho mueve los mensajes de la Bandeja a Archivo; volver a la bandeja los trae de Archivo. Leído / no leído
 *   cambia isRead.
 * - Adjuntos recibidos: la referencia (id del adjunto en Graph) en el mensaje; los bytes se piden al bajarlo.
 * - Todo el correo: al conectar una cuenta nueva arranca sola la importación de lib/inbox/import-jobs.ts (como
 *   Gmail): lista todos los mensajes del buzón de a páginas (@odata.nextLink), del más nuevo al más viejo, y trae
 *   entera cada conversación que todavía no está. Lo que no está en la Bandeja queda en Hecho.
 *
 * Tokens cifrados en inbox_accounts.config. Sin SDK: fetch directo por lib/microsoft.ts, que con MS_GRAPH_FAKE=1
 * (tests y demo) va contra el Graph simulado de lib/microsoft-fake.ts. Server-only.
 */
import type { GmailAttachmentRef, ParsedGmailMessage } from '../gmail';
import { parseListUnsubscribe } from './unsubscribe-header';
import { isAutomatedMail } from './away-rules';
import { getDb } from '../db';
import { seal } from '../secret-box';
import {
  GraphApiError,
  graphBytes,
  graphMe,
  graphRequest,
  microsoftAuthUrl,
  microsoftConfigured,
  microsoftTokenRequest,
  outlookRedirectUri,
  type GraphMessage,
} from '../microsoft';
import { createAccount, findThread, listAccounts, nowIso, readAccountConfig, setAccountState, writeAccountConfig, type AccountRow, type ThreadRow } from './core';
import { applyGmailThread } from './gmail';
import { InboxError } from './types';
import type { EmailBin } from './email-bin';

/** El `provider` de una cuenta de Outlook en inbox_accounts. */
export const OUTLOOK_INBOX_PROVIDER = 'microsoft';
/** Correo (leer, mover, borradores y enviar) y refresh token. Sin calendario: eso es de Cal. */
export const INBOX_OUTLOOK_SCOPES = ['openid', 'email', 'offline_access', 'User.Read', 'Mail.ReadWrite', 'Mail.Send'];
/** El state de Inbox empieza así: el callback de Outlook del CRM lo reconoce y lo pasa acá. */
export const INBOX_OUTLOOK_STATE_PREFIX = 'inbox.';
export const INBOX_OUTLOOK_STATE_COOKIE = 'zs-inbox-outlook-state';

const INITIAL_DAYS = 60;
const MAX_THREADS = 80;
/** Páginas de delta por sincronización (50 mensajes cada una): lo que sobra sigue en la próxima. */
const MAX_DELTA_PAGES = 20;

export function isOutlookAccount(a: Pick<AccountRow, 'kind' | 'provider'>): boolean {
  return a.kind === 'gmail' && a.provider === OUTLOOK_INBOX_PROVIDER;
}

/** Hay app de Microsoft configurada (o el Graph simulado): sin eso el botón de conectar explica qué falta. */
export function outlookAvailable(): boolean {
  return microsoftConfigured();
}

export function inboxOutlookAuthUrl(state: string): string {
  return microsoftAuthUrl({ redirectUri: outlookRedirectUri(), scopes: INBOX_OUTLOOK_SCOPES, state });
}

type Folders = { inbox: string; archive: string; sentitems: string; deleteditems: string; junkemail: string; drafts: string };

type OutlookConfig = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  scope: string;
  /** Ids de las carpetas conocidas (se piden una vez). */
  folders: Folders;
};

/** El cursor de la sincronización: los deltaLink (o nextLink a medio camino) de Bandeja y Enviados. */
type Cursor = { inbox?: string; sent?: string };

function readCursor(raw: string): Cursor {
  if (!raw) return {};
  try {
    const c = JSON.parse(raw) as Cursor;
    return c && typeof c === 'object' ? c : {};
  } catch {
    return {};
  }
}

function hasScope(scope: string | undefined, name: string): boolean {
  return (scope ?? '')
    .toLowerCase()
    .split(/\s+/)
    .some((s) => s === name || s.endsWith(`/${name}`));
}

export async function outlookAccessToken(account: AccountRow): Promise<string> {
  const cfg = readAccountConfig<OutlookConfig>(account);
  if (cfg.accessToken && (cfg.expiresAt ?? 0) > Date.now() + 60_000) return cfg.accessToken;
  if (!cfg.refreshToken) throw new InboxError('outlook_reconnect', 409);
  const tok = await microsoftTokenRequest({ grant_type: 'refresh_token', refresh_token: cfg.refreshToken, scope: INBOX_OUTLOOK_SCOPES.join(' ') });
  if (!tok.access_token) {
    await setAccountState(account.id, { status: 'error', error: 'outlook_reconnect' });
    throw new InboxError('outlook_reconnect', 409);
  }
  // Microsoft rota el refresh token: se guarda el nuevo si vino.
  const next = { ...cfg, accessToken: tok.access_token, refreshToken: tok.refresh_token || cfg.refreshToken, expiresAt: Date.now() + (tok.expires_in ?? 3600) * 1000 };
  await writeAccountConfig(account.id, next);
  account.config = seal(JSON.stringify(next));
  return tok.access_token;
}

/** Los ids de las carpetas conocidas de la cuenta (Graph los da por nombre; se guardan la primera vez). */
async function folderIds(account: AccountRow, token: string): Promise<Folders> {
  const cfg = readAccountConfig<OutlookConfig>(account);
  if (cfg.folders?.inbox) return cfg.folders;
  const names: Array<keyof Folders> = ['inbox', 'archive', 'sentitems', 'deleteditems', 'junkemail', 'drafts'];
  const ids = await Promise.all(
    names.map((n) =>
      graphRequest<{ id?: string }>(token, `/me/mailFolders/${n}?$select=id`)
        .then((r) => String(r.id ?? ''))
        // Una cuenta sin carpeta Archivo (algunas personales): Hecho la crea Graph al mover con el nombre conocido.
        .catch(() => ''),
    ),
  );
  const folders = Object.fromEntries(names.map((n, i) => [n, ids[i]])) as Folders;
  if (!folders.inbox) throw new InboxError('outlook_reconnect', 409);
  const next = { ...cfg, folders };
  await writeAccountConfig(account.id, next);
  account.config = seal(JSON.stringify(next));
  return folders;
}

/**
 * Vuelta de OAuth (la llama /api/integrations/outlook/callback cuando el state empieza con "inbox."): cambia el
 * code por tokens y crea o actualiza la cuenta de Outlook de la persona.
 */
export async function completeOutlookConnect(owner: string, code: string): Promise<AccountRow> {
  const tok = await microsoftTokenRequest({ grant_type: 'authorization_code', code, redirect_uri: outlookRedirectUri(), scope: INBOX_OUTLOOK_SCOPES.join(' ') });
  if (!tok.access_token) throw new InboxError('outlook_denied', 400);
  if (!hasScope(tok.scope, 'mail.readwrite') || !hasScope(tok.scope, 'mail.send')) throw new InboxError('outlook_scope', 400);
  const me = await graphMe(tok.access_token).catch(() => null);
  if (!me?.email) throw new InboxError('outlook_denied', 400);
  const existing = (await listAccounts(owner)).find((a) => isOutlookAccount(a) && a.address === me.email);
  const account = existing ?? (await createAccount(owner, { kind: 'gmail', provider: OUTLOOK_INBOX_PROVIDER, label: me.email, address: me.email }));
  const prev = readAccountConfig<OutlookConfig>(account);
  await writeAccountConfig(account.id, {
    accessToken: tok.access_token,
    refreshToken: tok.refresh_token || prev.refreshToken || '',
    expiresAt: Date.now() + (tok.expires_in ?? 3600) * 1000,
    scope: tok.scope ?? '',
  });
  await setAccountState(account.id, { status: 'connected', error: '', provider: OUTLOOK_INBOX_PROVIDER });
  // Cuenta nueva: además de la bandeja reciente, todo el correo viejo entra en segundo plano (una vez por cuenta), como Gmail.
  if (!existing) {
    const { ensureAutoImport } = await import('./import-jobs');
    await ensureAutoImport(account, 'outlook').catch(() => null);
  }
  return (await listAccounts(owner)).find((a) => a.id === account.id) ?? account;
}

/** Deja la cuenta sin credenciales (Microsoft no tiene un endpoint para revocar un token de una app así). */
export async function disconnectOutlook(account: AccountRow): Promise<void> {
  await writeAccountConfig(account.id, {});
  await setAccountState(account.id, { status: 'disconnected', error: '', sync_cursor: '' });
}

// ---------------------------------------------------------------------------
// Sync
// ---------------------------------------------------------------------------

const MESSAGE_SELECT = [
  'id',
  'conversationId',
  'internetMessageId',
  'subject',
  'bodyPreview',
  'body',
  'from',
  'sender',
  'toRecipients',
  'ccRecipients',
  'bccRecipients',
  'receivedDateTime',
  'sentDateTime',
  'isDraft',
  'isRead',
  'parentFolderId',
  'hasAttachments',
  // Solo para List-Unsubscribe y List-Unsubscribe-Post (la baja de una lista, lib/inbox/unsubscribe.ts) y para saber
  // si lo mandó una máquina (Auto-Submitted, Precedence; lib/inbox/away-rules.ts).
  'internetMessageHeaders',
].join(',');

interface GraphAttachment {
  id?: string;
  name?: string;
  contentType?: string;
  size?: number;
  isInline?: boolean;
  contentId?: string;
}

function addr(a: GraphMessage['from']): string {
  const e = a?.emailAddress;
  if (!e?.address) return '';
  return e.name && e.name !== e.address ? `${e.name} <${e.address}>` : e.address;
}

/** "Mi" mensaje: está en Enviados o lo mandó la cuenta. */
function fromMe(m: GraphMessage, me: string, folders: Folders): boolean {
  return (!!folders.sentitems && m.parentFolderId === folders.sentitems) || (m.from?.emailAddress?.address ?? '').toLowerCase() === me;
}

/** Las referencias de los adjuntos de un mensaje: los archivos aparte y las imágenes inline (cid:) aparte, como Gmail. */
async function attachmentRefs(token: string, m: GraphMessage): Promise<{ attachments: GmailAttachmentRef[]; inline: GmailAttachmentRef[] }> {
  const out = { attachments: [] as GmailAttachmentRef[], inline: [] as GmailAttachmentRef[] };
  const html = m.body?.contentType?.toLowerCase() === 'html' ? (m.body.content ?? '') : '';
  // hasAttachments no cuenta las imágenes inline: con un "cid:" en el HTML también se miran.
  if (!m.hasAttachments && !/\bcid:/i.test(html)) return out;
  const list = await graphRequest<{ value?: GraphAttachment[] }>(
    token,
    `/me/messages/${encodeURIComponent(m.id)}/attachments?$select=id,name,contentType,size,isInline`,
  ).catch(() => ({ value: [] as GraphAttachment[] }));
  for (const a of (list.value ?? []).slice(0, 40)) {
    if (!a.id) continue;
    const ref: GmailAttachmentRef = { part: a.id, name: (a.name ?? '').slice(0, 200) || 'file', type: a.contentType || 'application/octet-stream', size: Number(a.size) || 0 };
    if (a.isInline) {
      if (out.inline.length >= 5) continue;
      // El Content-ID solo viene en el adjunto completo (fileAttachment); las imágenes inline son chicas.
      const full = await graphRequest<GraphAttachment>(token, `/me/messages/${encodeURIComponent(m.id)}/attachments/${encodeURIComponent(a.id)}`).catch(() => null);
      const cid = String(full?.contentId ?? '')
        .trim()
        .replace(/^<|>$/g, '')
        .toLowerCase()
        .slice(0, 200);
      if (cid) out.inline.push({ ...ref, cid });
      else if (out.attachments.length < 20) out.attachments.push(ref);
    } else if (out.attachments.length < 20) out.attachments.push(ref);
  }
  return out;
}

/** Un mensaje de Graph en la forma que guarda Inbox para un correo (la de Gmail, con las "etiquetas" equivalentes). */
async function toParsed(token: string, m: GraphMessage, me: string, folders: Folders): Promise<ParsedGmailMessage> {
  const isHtml = m.body?.contentType?.toLowerCase() === 'html';
  const mine = fromMe(m, me, folders);
  const labels: string[] = [];
  if (m.parentFolderId === folders.inbox) labels.push('INBOX');
  if (mine) labels.push('SENT');
  else if (m.isRead === false) labels.push('UNREAD');
  const refs = await attachmentRefs(token, m);
  const header = (name: string) => m.internetMessageHeaders?.find((h) => (h.name ?? '').toLowerCase() === name)?.value ?? '';
  const unsub = mine ? null : parseListUnsubscribe(header('list-unsubscribe'), header('list-unsubscribe-post'));
  const auto = !mine && isAutomatedMail(header);
  return {
    id: m.id,
    threadId: m.conversationId ?? '',
    labelIds: labels,
    subject: m.subject ?? '',
    from: addr(m.from ?? m.sender),
    to: (m.toRecipients ?? []).map(addr).filter(Boolean).join(', '),
    cc: (m.ccRecipients ?? []).map(addr).filter(Boolean).join(', '),
    // Graph devuelve la copia oculta solo en la copia de quien lo mandó.
    ...(mine && m.bccRecipients?.length ? { bcc: m.bccRecipients.map(addr).filter(Boolean).join(', ') } : {}),
    messageId: m.internetMessageId ?? '',
    inReplyTo: '',
    references: '',
    snippet: (m.bodyPreview ?? '').slice(0, 500),
    text: isHtml ? '' : (m.body?.content ?? ''),
    html: isHtml ? (m.body?.content ?? '') : '',
    internalDate: new Date(m.receivedDateTime || m.sentDateTime || Date.now()).toISOString(),
    ...(refs.attachments.length ? { attachments: refs.attachments } : {}),
    ...(refs.inline.length ? { inline: refs.inline } : {}),
    ...(unsub ? { unsub } : {}),
    ...(auto ? { auto } : {}),
  };
}

/**
 * Los mensajes de una conversación (todas las carpetas menos Eliminados, Correo no deseado y Borradores). Con `only`,
 * solo los de esa carpeta (sacar de la papelera o del spam).
 */
async function conversationMessages(token: string, conversationId: string, folders: Folders, only?: string): Promise<GraphMessage[]> {
  const filter = `conversationId eq '${conversationId.replace(/'/g, "''")}'`;
  let url: string | null = `/me/messages?${new URLSearchParams({ $filter: filter, $select: MESSAGE_SELECT, $top: '50' }).toString()}`;
  const out: GraphMessage[] = [];
  for (let page = 0; url && page < 4; page++) {
    const data: { value?: GraphMessage[]; '@odata.nextLink'?: string } = await graphRequest(token, url);
    out.push(...(data.value ?? []));
    url = data['@odata.nextLink'] ?? null;
  }
  if (only) return out.filter((m) => m.id && !m.isDraft && m.parentFolderId === only);
  const skip = new Set([folders.deleteditems, folders.junkemail, folders.drafts].filter(Boolean));
  return out.filter((m) => m.id && !m.isDraft && !skip.has(m.parentFolderId ?? ''));
}

/** Lee la conversación entera de Graph y la guarda. Sin mensajes (se borró o se fue a no deseado): el hilo queda en Hecho. */
async function applyConversation(account: AccountRow, token: string, conversationId: string, folders: Folders, initial: boolean): Promise<ThreadRow | null> {
  const msgs = await conversationMessages(token, conversationId, folders);
  if (!msgs.length) {
    const existing = await findThread(account.id, conversationId);
    // Uno mandado a la papelera o al spam desde Inbox no pasa a Hecho: recuperarlo lo devuelve a donde estaba.
    if (existing && !existing.done_at && !existing.email_bin) await getDb().prepare('UPDATE inbox_threads SET done_at = ?, unread = 0 WHERE id = ?').run(nowIso(), existing.id);
    return existing;
  }
  const me = account.address.toLowerCase();
  const parsed: ParsedGmailMessage[] = [];
  for (const m of msgs) parsed.push(await toParsed(token, m, me, folders));
  return applyGmailThread(account, conversationId, parsed, { initial });
}

interface DeltaItem {
  id: string;
  conversationId?: string;
  receivedDateTime?: string;
  '@removed'?: { reason: string };
}

/** Recorre un delta desde `start` hasta el deltaLink (o hasta el tope de páginas: devuelve el nextLink para seguir). */
async function walkDelta(token: string, start: string): Promise<{ items: DeltaItem[]; cursor: string }> {
  const items: DeltaItem[] = [];
  let url = start;
  for (let page = 0; page < MAX_DELTA_PAGES; page++) {
    const data: { value?: DeltaItem[]; '@odata.nextLink'?: string; '@odata.deltaLink'?: string } = await graphRequest(token, url);
    items.push(...(data.value ?? []));
    if (data['@odata.deltaLink']) return { items, cursor: data['@odata.deltaLink'] };
    if (!data['@odata.nextLink']) return { items, cursor: url };
    url = data['@odata.nextLink'];
  }
  return { items, cursor: url };
}

function initialDelta(folder: 'inbox' | 'sentitems'): string {
  const since = new Date(Date.now() - INITIAL_DAYS * 86_400_000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const params = new URLSearchParams({ $select: 'id,conversationId,receivedDateTime', $filter: `receivedDateTime ge ${since}` });
  return `/me/mailFolders/${folder}/messages/delta?${params.toString()}`;
}

/** El hilo (conversationId) de un mensaje ya guardado de la cuenta: para lo que el delta da como "@removed" (solo id). */
async function conversationOfMessage(accountId: string, messageId: string): Promise<string | null> {
  const row = (await getDb()
    .prepare('SELECT t.external_id FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id WHERE t.account_id = ? AND m.external_id = ? LIMIT 1')
    .get(accountId, messageId)) as { external_id: string } | undefined;
  return row?.external_id ?? null;
}

/**
 * Sincroniza una cuenta de Outlook: la primera vez, las conversaciones de la Bandeja de los últimos 60 días (hasta
 * 80, las más nuevas); después, las que cambiaron desde el último delta. Devuelve cuántas conversaciones tocó.
 */
export async function syncOutlook(account: AccountRow, opts: { maxThreads?: number } = {}): Promise<number> {
  if (!isOutlookAccount(account) || account.status === 'disconnected') return 0;
  const token = await outlookAccessToken(account);
  const folders = await folderIds(account, token);
  const max = opts.maxThreads ?? MAX_THREADS;
  let cursor = readCursor(account.sync_cursor);
  const run = async (c: Cursor) => {
    const initial = !c.inbox;
    const inbox = await walkDelta(token, c.inbox || initialDelta('inbox'));
    // Enviados: lo que se respondió desde Outlook. La primera vez solo se toma el punto de partida.
    const sent = await walkDelta(token, c.sent || initialDelta('sentitems'));
    return { initial, inbox, sent };
  };
  let res: Awaited<ReturnType<typeof run>>;
  try {
    res = await run(cursor);
  } catch (err) {
    // Delta vencido (410 Gone, o 400 con un link que ya no vale): se rehace la carga inicial.
    if (!(err instanceof GraphApiError && (err.status === 410 || err.status === 400)) || !cursor.inbox) throw err;
    cursor = {};
    res = await run(cursor);
  }
  // Conversación → la fecha más nueva vista (para quedarse con las más recientes en la carga inicial).
  const touched = new Map<string, string>();
  const note = (conv: string | null | undefined, at = '') => {
    if (!conv) return;
    const prev = touched.get(conv);
    if (prev === undefined || at > prev) touched.set(conv, at);
  };
  const deltaItems = res.initial ? res.inbox.items : [...res.inbox.items, ...res.sent.items];
  for (const it of deltaItems) {
    if (it['@removed']) note(await conversationOfMessage(account.id, it.id));
    else note(it.conversationId, it.receivedDateTime ?? '');
  }
  const ids = [...touched.entries()].sort((a, b) => b[1].localeCompare(a[1])).map(([id]) => id);
  let n = 0;
  for (const id of ids.slice(0, max)) {
    try {
      await applyConversation(account, token, id, folders, res.initial);
      n++;
    } catch (err) {
      // Un 401/403 corta todo (hay que volver a conectar); una conversación que falla sola se saltea.
      if (err instanceof GraphApiError && (err.status === 401 || err.status === 403)) throw err;
    }
  }
  const next = JSON.stringify({ inbox: res.inbox.cursor, sent: res.sent.cursor } satisfies Cursor);
  await setAccountState(account.id, { sync_cursor: next, last_sync_at: nowIso(), status: 'connected', error: '' });
  account.sync_cursor = next;
  return n;
}

// ---------------------------------------------------------------------------
// Todo el correo (la importación de lib/inbox/import-jobs.ts, como la de Gmail)
// ---------------------------------------------------------------------------

interface ListedMessage {
  id?: string;
  conversationId?: string;
  parentFolderId?: string;
  isDraft?: boolean;
}

/** Lo que se pide del listado de todo el correo: lo justo para saber de qué conversación es y si cuenta. */
const LIST_SELECT = 'id,conversationId,parentFolderId,isDraft,receivedDateTime';

/**
 * Una página del listado de todos los mensajes del buzón (todas las carpetas), del más nuevo al más viejo, convertida
 * en conversaciones: sin repetir dentro de la página y sin lo que está en Eliminados, Correo no deseado o Borradores.
 * `pageUrl` es el `@odata.nextLink` de la página anterior ('' = la primera). Devuelve las conversaciones, cuántos
 * mensajes se miraron, el link de la página que sigue ('' si no hay más) y, solo en la primera, cuántos mensajes
 * dice Graph que tiene el buzón (0 si no lo dice).
 */
export async function listOutlookConversationPage(account: AccountRow, pageUrl = '', size = 100): Promise<{ ids: string[]; scanned: number; next: string; total: number }> {
  const token = await outlookAccessToken(account);
  const folders = await folderIds(account, token);
  const first = (count: boolean) =>
    `/me/messages?${new URLSearchParams({ $select: LIST_SELECT, $orderby: 'receivedDateTime desc', $top: String(Math.min(Math.max(size, 1), 100)), ...(count ? { $count: 'true' } : {}) }).toString()}`;
  let data: { value?: ListedMessage[]; '@odata.nextLink'?: string; '@odata.count'?: number };
  if (pageUrl) data = await graphRequest(token, pageUrl);
  else {
    try {
      data = await graphRequest(token, first(true));
    } catch (err) {
      // Un buzón que no acepta $count: se lista igual, sin el total.
      if (!(err instanceof GraphApiError && err.status === 400)) throw err;
      data = await graphRequest(token, first(false));
    }
  }
  const skip = new Set([folders.deleteditems, folders.junkemail, folders.drafts].filter(Boolean));
  const ids: string[] = [];
  const seen = new Set<string>();
  const value = data.value ?? [];
  for (const m of value) {
    const conv = m.conversationId ?? '';
    if (!conv || m.isDraft || skip.has(m.parentFolderId ?? '') || seen.has(conv)) continue;
    seen.add(conv);
    ids.push(conv);
  }
  return { ids, scanned: value.length, next: String(data['@odata.nextLink'] ?? ''), total: pageUrl ? 0 : Math.max(0, Number(data['@odata.count']) || 0) };
}

/**
 * Trae una conversación entera y la guarda como historial (sin avisos; en la Bandeja = no está en Hecho, leído igual
 * que en Outlook). Importarla dos veces no duplica nada. Devuelve cuántos mensajes tiene (0 si ya no existe).
 */
export async function importOutlookConversation(account: AccountRow, conversationId: string): Promise<number> {
  const token = await outlookAccessToken(account);
  const folders = await folderIds(account, token);
  const msgs = await conversationMessages(token, conversationId, folders);
  if (!msgs.length) return 0;
  const me = account.address.toLowerCase();
  const parsed: ParsedGmailMessage[] = [];
  for (const m of msgs) parsed.push(await toParsed(token, m, me, folders));
  await applyGmailThread(account, conversationId, parsed, { initial: true });
  return parsed.length;
}

/** ¿Graph pidió ir más despacio (429) o está ocupado (503)? La importación espera y sigue sin contarlo como falla. */
export function isOutlookRateLimit(err: unknown): boolean {
  return err instanceof GraphApiError && (err.status === 429 || err.status === 503);
}

/** ¿Graph rechazó el token (401/403)? Hay que volver a conectar la cuenta. */
export function isOutlookAuthError(err: unknown): boolean {
  return (err instanceof InboxError && err.code === 'outlook_reconnect') || (err instanceof GraphApiError && (err.status === 401 || err.status === 403));
}

// ---------------------------------------------------------------------------
// Acciones: Hecho / bandeja y leído / no leído
// ---------------------------------------------------------------------------

/**
 * Refleja en Outlook una acción de Inbox, con los mismos cambios que Gmail: quitar INBOX archiva (mueve a Archivo),
 * agregar INBOX lo trae de vuelta, quitar UNREAD marca leído y agregar UNREAD deja sin leer el último recibido.
 * Mejor esfuerzo: si falla, queda el cambio local.
 */
export async function pushOutlookLabels(account: AccountRow, conversationId: string, change: { add?: string[]; remove?: string[] }): Promise<void> {
  if (!isOutlookAccount(account) || account.status !== 'connected') return;
  const token = await outlookAccessToken(account);
  const folders = await folderIds(account, token);
  const msgs = await conversationMessages(token, conversationId, folders);
  const me = account.address.toLowerCase();
  const add = new Set(change.add ?? []);
  const remove = new Set(change.remove ?? []);
  const patch = (m: GraphMessage, isRead: boolean) =>
    graphRequest(token, `/me/messages/${encodeURIComponent(m.id)}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ isRead }) }).catch(() => null);
  const move = (m: GraphMessage, destinationId: string) =>
    graphRequest(token, `/me/messages/${encodeURIComponent(m.id)}/move`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ destinationId }) }).catch(() => null);
  if (remove.has('UNREAD')) for (const m of msgs.filter((x) => x.isRead === false)) await patch(m, true);
  if (add.has('UNREAD')) {
    const last = [...msgs].filter((m) => !fromMe(m, me, folders)).sort((a, b) => String(b.receivedDateTime).localeCompare(String(a.receivedDateTime)))[0];
    if (last && last.isRead !== false) await patch(last, false);
  }
  if (remove.has('INBOX')) for (const m of msgs.filter((x) => x.parentFolderId === folders.inbox)) await move(m, folders.archive || 'archive');
  if (add.has('INBOX')) {
    const inArchive = msgs.filter((x) => !!folders.archive && x.parentFolderId === folders.archive && !fromMe(x, me, folders));
    for (const m of inArchive) await move(m, folders.inbox);
  }
}

/**
 * Papelera o spam en Outlook (lib/inbox/email-bin.ts): mueve la conversación a Elementos eliminados o a Correo no
 * deseado. Con `back` la saca de ahí: lo enviado a Enviados y lo recibido a la Bandeja (`toInbox`) o al Archivo.
 */
export async function binOutlookConversation(account: AccountRow, conversationId: string, bin: EmailBin, opts: { back: boolean; toInbox?: boolean }): Promise<void> {
  if (!isOutlookAccount(account) || account.status !== 'connected') return;
  const token = await outlookAccessToken(account);
  const folders = await folderIds(account, token);
  const binFolder = bin === 'trash' ? folders.deleteditems || 'deleteditems' : folders.junkemail || 'junkemail';
  const move = (m: GraphMessage, destinationId: string) =>
    graphRequest(token, `/me/messages/${encodeURIComponent(m.id)}/move`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ destinationId }) }).catch(() => null);
  if (!opts.back) {
    for (const m of await conversationMessages(token, conversationId, folders)) await move(m, binFolder);
    return;
  }
  const me = account.address.toLowerCase();
  for (const m of await conversationMessages(token, conversationId, folders, binFolder)) {
    const dest = fromMe(m, me, folders) ? folders.sentitems || 'sentitems' : opts.toInbox ? folders.inbox : folders.archive || 'archive';
    await move(m, dest);
  }
}

// ---------------------------------------------------------------------------
// Adjuntos recibidos
// ---------------------------------------------------------------------------

/** Los bytes de un adjunto (`part` es el id del adjunto en Graph). */
export async function outlookAttachmentBytes(account: AccountRow, messageId: string, att: GmailAttachmentRef): Promise<Buffer> {
  const token = await outlookAccessToken(account);
  const bytes = await graphBytes(token, `/me/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(att.part)}/$value`).catch((err: unknown) => {
    if (err instanceof InboxError) throw err;
    throw new InboxError('attachment_unavailable', 502);
  });
  if (!bytes) throw new InboxError('not_found', 404);
  return bytes;
}

/** Las imágenes inline (cid:) de un correo, en paralelo. La que falla queda afuera. */
export async function outlookInlineImages(account: AccountRow, messageId: string, refs: GmailAttachmentRef[]): Promise<Map<string, Buffer>> {
  const out = new Map<string, Buffer>();
  if (!refs.length) return out;
  const token = await outlookAccessToken(account).catch(() => '');
  if (!token) return out;
  await Promise.all(
    refs.slice(0, 20).map(async (r) => {
      const b = await graphBytes(token, `/me/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(r.part)}/$value`).catch(() => null);
      if (b) out.set(r.part, b);
    }),
  );
  return out;
}

/** El correo en Outlook en la web (para abrir ahí un adjunto grande). Sin link, Outlook en la web. */
export async function outlookMessageUrl(account: AccountRow, messageId: string): Promise<string> {
  const fallback = 'https://outlook.office.com/mail/';
  const token = await outlookAccessToken(account).catch(() => '');
  if (!token) return fallback;
  const m = await graphRequest<{ webLink?: string }>(token, `/me/messages/${encodeURIComponent(messageId)}?$select=webLink`).catch(() => null);
  const link = String(m?.webLink ?? '');
  // Solo un link https de Outlook: nunca se redirige a otra cosa que devuelva la API.
  return /^https:\/\/([a-z0-9-]+\.)*(office\.com|office365\.com|outlook\.com|live\.com)\//i.test(link) ? link : fallback;
}
