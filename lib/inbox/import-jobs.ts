/**
 * Inbox: importaciones largas que siguen solas y se retoman.
 *
 * - whatsapp: todo el historial que guardó el servidor de WhatsApp
 *   (Evolution): recorre todos los chats (findChats), los contactos
 *   (findContacts: nombres y lids para la libreta, lib/wa-contacts.ts) y, de
 *   cada chat, todas las páginas de mensajes (findMessages), de la más nueva a
 *   la más vieja.
 *   Espera a que WhatsApp termine de mandar el historial al vincular. Pide de
 *   a una página por vez, con una pausa entre pedidos, y corta a tiempo.
 * - gmail: todo el correo de una cuenta de Gmail (sin spam, papelera ni
 *   borradores): recorre el listado de hilos página por página, del más nuevo
 *   al más viejo, y trae cada hilo entero. Lo que en Gmail no está en la
 *   bandeja queda en Hecho.
 * - outlook: lo mismo para una cuenta de Outlook o Microsoft 365 (Graph): recorre
 *   el listado de todos los mensajes del buzón página por página
 *   (@odata.nextLink), del más nuevo al más viejo, y trae entera cada
 *   conversación que todavía no está guardada (las de la sincronización y las
 *   que ya trajo esta importación no se vuelven a pedir).
 * - file: una exportación de inbox-zero en NDJSON subida a Blob. Lee el
 *   archivo por rangos de bytes (nunca entero) y procesa línea por línea.
 *
 * La de WhatsApp, la de Gmail y la de Outlook arrancan solas la primera vez que se conecta
 * la cuenta (ensureAutoImport): traer todo el historial es lo normal, no un
 * paso aparte. El tope de WhatsApp lo pone WhatsApp: un dispositivo
 * vinculado solo recibe el historial que el teléfono le manda al vincular.
 *
 * Cada paso reclama la importación con compare-and-set (claimed_until): dos
 * corridas (el cron y la pantalla abierta) nunca la procesan a la vez. Todo es
 * idempotente: reimportar no duplica mensajes. Server-only.
 */
import { createHash } from 'crypto';
import { getDb } from '../db';
import { ProviderError, type GroupsProvider } from '../groups-provider';
import { deleteOwnedUploads } from '../uploads';
import { isFileUrlPath } from '../files/url';
import { listAccounts, newId, nowIso, upsertThread, type AccountRow } from './core';
import { importGmailThread, isGmailRateLimit, listGmailThreadPage } from './gmail';
import { importOutlookConversation, isOutlookAuthError, isOutlookRateLimit, listOutlookConversationPage } from './outlook';
import { importPart, parseImport, type ImportResult } from './import';
import { InboxError } from './types';
import { bookChatId, ingestWhatsappEvents, waProviderFor } from './whatsapp';
import { IMPORT_IDLE_MS } from '../wa-import-notice';
import { fillInboxTitles, learnFromHistoryContacts } from './wa-names';
import { phoneDigits } from '../groups-provider';

export type ImportKind = 'whatsapp' | 'gmail' | 'outlook' | 'file';
export type ImportStatus = 'running' | 'waiting' | 'paused' | 'done' | 'failed' | 'cancelled';

/** Tope del archivo de inbox-zero subido a Blob. */
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024 * 1024;
/** Mensajes por página de findMessages. */
export const MESSAGE_PAGE = 100;
const CHAT_PAGE = 100;
/** Contactos por página de findContacts. */
const CONTACT_PAGE = 500;
/** Tope de páginas de contactos (500 × 100 = 50.000 contactos). */
const MAX_CONTACT_PAGES = 100;
/** Pausa entre pedidos al servidor de WhatsApp (no saturarlo). */
const REQUEST_GAP_MS = 250;
/** Pedidos por paso como máximo (el resto, en el próximo). */
const MAX_REQUESTS = 40;
/** Páginas por chat como máximo (100 × 1000 = 100.000 mensajes). */
const MAX_PAGES_PER_CHAT = 1000;
/** Fallos seguidos del servidor antes de dar la importación por fallida. */
const MAX_FAILURES = 8;
/** Hilos de Gmail por página del listado y por paso como máximo. */
const GMAIL_PAGE = 100;
const GMAIL_MAX_THREADS = 60;
/** Mensajes por página del listado de Outlook (Graph corta en 50 por la preferencia de lib/microsoft.ts) y conversaciones por paso. */
const OUTLOOK_PAGE = 100;
const OUTLOOK_MAX_THREADS = 60;
/** Bytes que se leen del archivo por pedido. */
const FILE_CHUNK = 2 * 1024 * 1024;
const MAX_LINE = 16 * 1024 * 1024;

export interface ImportProgress {
  chats?: number;
  chatsDone?: number;
  messages?: number;
  pages?: number;
  /** Outlook: mensajes del listado ya mirados (de `total`, los que tiene el buzón). */
  scanned?: number;
  bytes?: number;
  total?: number;
  failures?: number;
  folders?: number;
  scheduled?: number;
  drafts?: number;
  snoozes?: number;
  notes?: number;
  archived?: number;
}

export interface ImportJobDto {
  id: string;
  kind: ImportKind;
  status: ImportStatus;
  sourceName: string;
  progress: ImportProgress;
  error: string;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
  /** En curso, pero sin ningún avance guardado hace rato: el aviso de la lista lo dice (lib/wa-import-notice.ts). */
  idle?: boolean;
}

interface JobRow {
  id: string;
  owner_id: string;
  account_id: string | null;
  kind: ImportKind;
  status: ImportStatus;
  source_url: string;
  source_name: string;
  source_size: number;
  cursor: string;
  progress: string;
  error: string;
  created_at: string;
  updated_at: string;
  finished_at: string | null;
}

interface WaCursor {
  phase: 'chats' | 'contacts' | 'messages' | 'done';
  chatPage: number;
  /** Página de findContacts (fase contacts). */
  contactPage?: number;
  queue: string[];
  jid?: string;
  page: number;
  /**
   * Sync después de una caída (lib/wa-outage-resync.ts), en segundos: solo los chats con movimiento desde acá, y de
   * cada uno las páginas hasta esa hora. Sin libreta. No se lista (la pantalla no la muestra).
   */
  since?: number;
}

/** ¿Es el sync de después de una caída? (no se muestra, y una importación completa lo reemplaza). */
function isResync(r: Pick<JobRow, 'kind' | 'cursor'>): boolean {
  return r.kind === 'whatsapp' && typeof parse<Partial<WaCursor>>(r.cursor, {}).since === 'number';
}

function parse<T>(raw: string, fallback: T): T {
  try {
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function dto(r: JobRow): ImportJobDto {
  return {
    id: r.id,
    kind: r.kind,
    status: r.status,
    sourceName: r.source_name,
    progress: parse<ImportProgress>(r.progress, {}),
    error: r.error,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    finishedAt: r.finished_at,
    idle: (r.status === 'running' || r.status === 'waiting') && Date.now() - Date.parse(r.updated_at) > IMPORT_IDLE_MS,
  };
}

async function getJob(owner: string, id: string): Promise<JobRow> {
  const r = (await getDb().prepare('SELECT * FROM inbox_imports WHERE id = ? AND owner_id = ?').get(id, owner)) as JobRow | undefined;
  if (!r) throw new InboxError('not_found', 404);
  return r;
}

export async function listImports(owner: string): Promise<ImportJobDto[]> {
  const rows = (await getDb().prepare('SELECT * FROM inbox_imports WHERE owner_id = ? ORDER BY created_at DESC LIMIT 20').all(owner)) as unknown as JobRow[];
  return rows
    .filter((r) => !isResync(r))
    .slice(0, 10)
    .map(dto);
}

const ACTIVE = "('running','waiting','paused')";

/** Empieza (o retoma, si ya hay una) la importación de todo el historial de WhatsApp. */
export async function startWhatsappImport(owner: string, now = new Date()): Promise<ImportJobDto> {
  const account = (await listAccounts(owner)).find((a) => a.kind === 'whatsapp');
  if (!account || account.status !== 'connected') throw new InboxError('not_connected', 409);
  const db = getDb();
  let open = (await db.prepare(`SELECT * FROM inbox_imports WHERE owner_id = ? AND kind = 'whatsapp' AND status IN ${ACTIVE} ORDER BY created_at DESC LIMIT 1`).get(owner)) as JobRow | undefined;
  // El sync de después de una caída es parcial: la importación completa que se pide lo reemplaza.
  if (open && isResync(open)) {
    await db.prepare("UPDATE inbox_imports SET status = 'cancelled', updated_at = ?, finished_at = ? WHERE id = ?").run(nowIso(now), nowIso(now), open.id);
    open = undefined;
  }
  if (open) {
    if (open.status === 'paused') await db.prepare("UPDATE inbox_imports SET status = 'running', updated_at = ? WHERE id = ?").run(nowIso(now), open.id);
    return dto(await getJob(owner, open.id));
  }
  const id = newId('ibi');
  const nowS = nowIso(now);
  const cursor: WaCursor = { phase: 'chats', chatPage: 0, queue: [], page: 1 };
  await db
    .prepare("INSERT INTO inbox_imports (id, owner_id, account_id, kind, status, source_name, cursor, progress, created_at, updated_at) VALUES (?, ?, ?, 'whatsapp', 'running', 'WhatsApp', ?, ?, ?, ?)")
    .run(id, owner, account.id, JSON.stringify(cursor), JSON.stringify({ chats: 0, chatsDone: 0, messages: 0, pages: 0 }), nowS, nowS);
  return dto(await getJob(owner, id));
}

/**
 * Después de una caída (lib/wa-outage-resync.ts): trae de WhatsApp lo que llegó desde `sinceSec` en esta cuenta, si no
 * tiene ya una importación en curso. Devuelve si la dejó en marcha.
 */
export async function startWhatsappResync(account: { id: string; owner_id: string }, sinceSec: number, now = new Date()): Promise<boolean> {
  const db = getDb();
  const open = await db.prepare(`SELECT 1 AS x FROM inbox_imports WHERE account_id = ? AND kind = 'whatsapp' AND status IN ${ACTIVE} LIMIT 1`).get(account.id);
  if (open) return false;
  const nowS = nowIso(now);
  const cursor: WaCursor = { phase: 'chats', chatPage: 0, queue: [], page: 1, since: Math.max(0, Math.floor(sinceSec)) };
  const res = await db
    .prepare("INSERT INTO inbox_imports (id, owner_id, account_id, kind, status, source_name, cursor, progress, created_at, updated_at) VALUES (?, ?, ?, 'whatsapp', 'running', 'WhatsApp', ?, ?, ?, ?)")
    .run(newId('ibi'), account.owner_id, account.id, JSON.stringify(cursor), JSON.stringify({ chats: 0, chatsDone: 0, messages: 0, pages: 0 }), nowS, nowS);
  return res.changes === 1;
}

interface GmailCursor {
  /** Token de la página del listado que sigue ('' = la primera; en Outlook, el @odata.nextLink). */
  pageToken: string;
  /** Hilos de la página actual que faltan traer. */
  pending: string[];
  /** Ya no hay más páginas que listar. */
  listed: boolean;
}

/** Las cuentas de correo de cada importación: Gmail (google o la falsa) u Outlook (microsoft). */
function isMailAccountOf(kind: 'gmail' | 'outlook', a: Pick<AccountRow, 'kind' | 'provider'>): boolean {
  return a.kind === 'gmail' && (kind === 'outlook') === (a.provider === 'microsoft');
}

/** Empieza (o retoma, si ya hay una) la importación de todo el correo de una cuenta de Gmail u Outlook (la primera conectada si no se dice cuál). */
async function startMailImport(kind: 'gmail' | 'outlook', owner: string, accountId?: string, now = new Date()): Promise<ImportJobDto> {
  const accounts = (await listAccounts(owner)).filter((a) => isMailAccountOf(kind, a));
  const account = accountId ? accounts.find((a) => a.id === accountId) : accounts.find((a) => a.status === 'connected');
  if (!account) throw new InboxError(accountId ? 'not_found' : 'not_connected', accountId ? 404 : 409);
  if (account.status !== 'connected') throw new InboxError('not_connected', 409);
  const db = getDb();
  const open = (await db.prepare(`SELECT * FROM inbox_imports WHERE owner_id = ? AND kind = ? AND account_id = ? AND status IN ${ACTIVE} ORDER BY created_at DESC LIMIT 1`).get(owner, kind, account.id)) as JobRow | undefined;
  if (open) {
    if (open.status === 'paused') await db.prepare("UPDATE inbox_imports SET status = 'running', updated_at = ? WHERE id = ?").run(nowIso(now), open.id);
    return dto(await getJob(owner, open.id));
  }
  const id = newId('ibi');
  const nowS = nowIso(now);
  const cursor: GmailCursor = { pageToken: '', pending: [], listed: false };
  await db
    .prepare("INSERT INTO inbox_imports (id, owner_id, account_id, kind, status, source_name, cursor, progress, created_at, updated_at) VALUES (?, ?, ?, ?, 'running', ?, ?, ?, ?, ?)")
    .run(id, owner, account.id, kind, account.address.slice(0, 200), JSON.stringify(cursor), JSON.stringify({ chats: 0, chatsDone: 0, messages: 0, pages: 0 }), nowS, nowS);
  return dto(await getJob(owner, id));
}

/** Empieza (o retoma) la importación de todo el correo de una cuenta de Gmail. */
export function startGmailImport(owner: string, accountId?: string, now = new Date()): Promise<ImportJobDto> {
  return startMailImport('gmail', owner, accountId, now);
}

/** Empieza (o retoma) la importación de todo el correo de una cuenta de Outlook o Microsoft 365. */
export function startOutlookImport(owner: string, accountId?: string, now = new Date()): Promise<ImportJobDto> {
  return startMailImport('outlook', owner, accountId, now);
}

/**
 * Primera conexión de una cuenta: deja en marcha la importación de todo su
 * historial, una sola vez (el id sale de la cuenta: dos pedidos a la vez no
 * crean dos, y si la persona la canceló no vuelve a arrancar sola). La de
 * WhatsApp espera a que WhatsApp termine de mandar el historial de la
 * vinculación y sigue sola con el cron.
 */
export async function ensureAutoImport(account: Pick<AccountRow, 'id' | 'owner_id' | 'address'>, kind: 'whatsapp' | 'gmail' | 'outlook', now = new Date()): Promise<boolean> {
  const id = `ibi_${createHash('sha256').update(`auto:${kind}:${account.id}`).digest('hex').slice(0, 20)}`;
  const nowS = nowIso(now);
  const cursor = kind === 'whatsapp' ? ({ phase: 'chats', chatPage: 0, queue: [], page: 1 } satisfies WaCursor) : ({ pageToken: '', pending: [], listed: false } satisfies GmailCursor);
  const r = await getDb()
    .prepare(
      `INSERT OR IGNORE INTO inbox_imports (id, owner_id, account_id, kind, status, source_name, cursor, progress, error, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      account.owner_id,
      account.id,
      kind,
      kind === 'whatsapp' ? 'waiting' : 'running',
      kind === 'whatsapp' ? 'WhatsApp' : account.address.slice(0, 200),
      JSON.stringify(cursor),
      JSON.stringify({ chats: 0, chatsDone: 0, messages: 0, pages: 0 }),
      kind === 'whatsapp' ? 'history_syncing' : '',
      nowS,
      nowS,
    );
  return r.changes > 0;
}

/**
 * ¿La URL es una exportación subida para Inbox? Lo de ahora: /api/files/…
 * (privada; al leerla se chequea que sea de la persona). Las de antes: Blob,
 * bajo inbox-import/, .ndjson.
 */
export function isInboxImportUrl(url: string): boolean {
  if (isFileUrlPath(url)) return true;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && /\.public\.blob\.vercel-storage\.com$/.test(u.hostname) && /^\/inbox-import\/[A-Za-z0-9._%-]{1,200}\.ndjson$/.test(u.pathname);
  } catch {
    return false;
  }
}

/** Importación de un archivo NDJSON de inbox-zero ya subido a Blob. */
export async function startFileImport(owner: string, input: { url: string; name: string; size: number }, now = new Date()): Promise<ImportJobDto> {
  if (!isInboxImportUrl(input.url)) throw new InboxError('invalid_input', 400);
  if (isFileUrlPath(input.url)) {
    // El archivo tiene que ser de esta persona; el tamaño es el que quedó guardado.
    const { ownedFileRow } = await import('../files/store');
    const row = await ownedFileRow(input.url, { userId: owner });
    if (!row || row.app !== 'inbox') throw new InboxError('invalid_input', 400);
    input = { ...input, size: row.size };
  }
  if (!(input.size > 0) || input.size > MAX_IMPORT_BYTES) throw new InboxError('too_large', 413);
  const db = getDb();
  const dup = (await db.prepare(`SELECT id FROM inbox_imports WHERE owner_id = ? AND source_url = ? AND status IN ${ACTIVE}`).get(owner, input.url)) as { id: string } | undefined;
  if (dup) return dto(await getJob(owner, dup.id));
  const id = newId('ibi');
  const nowS = nowIso(now);
  await db
    .prepare("INSERT INTO inbox_imports (id, owner_id, kind, status, source_url, source_name, source_size, cursor, progress, created_at, updated_at) VALUES (?, ?, 'file', 'running', ?, ?, ?, ?, ?, ?, ?)")
    .run(id, owner, input.url, input.name.slice(0, 200), Math.floor(input.size), JSON.stringify({ offset: 0 }), JSON.stringify({ bytes: 0, total: Math.floor(input.size), messages: 0 }), nowS, nowS);
  return dto(await getJob(owner, id));
}

/** Pausar, seguir o cancelar. Cancelar un archivo lo borra de Blob. */
export async function setImportState(owner: string, id: string, action: 'pause' | 'resume' | 'cancel', now = new Date()): Promise<ImportJobDto> {
  const job = await getJob(owner, id);
  const db = getDb();
  const nowS = nowIso(now);
  if (action === 'pause') await db.prepare("UPDATE inbox_imports SET status = 'paused', updated_at = ? WHERE id = ? AND status IN ('running','waiting')").run(nowS, id);
  else if (action === 'resume')
    await db
      .prepare("UPDATE inbox_imports SET status = 'running', error = '', progress = json_set(progress, '$.failures', 0), updated_at = ? WHERE id = ? AND status IN ('paused','failed')")
      .run(nowS, id);
  else {
    const r = await db.prepare(`UPDATE inbox_imports SET status = 'cancelled', finished_at = ?, updated_at = ? WHERE id = ? AND status IN ${ACTIVE.replace(')', ",'failed')")}`).run(nowS, nowS, id);
    if (r.changes && job.kind === 'file' && job.source_url) await deleteOwnedUploads({ userId: owner }, [job.source_url], { app: 'inbox' });
  }
  return dto(await getJob(owner, id));
}

/** Reclama la importación para un paso (compare-and-set). */
async function claim(id: string, now: Date): Promise<JobRow | null> {
  const nowS = nowIso(now);
  const r = await getDb()
    .prepare("UPDATE inbox_imports SET claimed_until = ? WHERE id = ? AND status IN ('running','waiting') AND (claimed_until IS NULL OR claimed_until < ?)")
    .run(new Date(now.getTime() + 2 * 60_000).toISOString(), id, nowS);
  if (r.changes === 0) return null;
  return ((await getDb().prepare('SELECT * FROM inbox_imports WHERE id = ?').get(id)) as JobRow | undefined) ?? null;
}

async function save(job: JobRow, patch: { status?: ImportStatus; cursor?: unknown; progress?: ImportProgress; error?: string }, now: Date) {
  const done = patch.status === 'done' || patch.status === 'failed';
  await getDb()
    .prepare(
      // No pisa una pausa o cancelación que llegó mientras corría el paso.
      `UPDATE inbox_imports SET status = CASE WHEN status IN ('paused','cancelled') THEN status ELSE ? END, cursor = ?, progress = ?, error = ?, claimed_until = NULL, updated_at = ?,
         finished_at = CASE WHEN ? = 1 AND status NOT IN ('paused','cancelled') THEN ? ELSE finished_at END WHERE id = ?`,
    )
    .run(
      patch.status ?? job.status,
      patch.cursor === undefined ? job.cursor : JSON.stringify(patch.cursor),
      JSON.stringify(patch.progress ?? parse<ImportProgress>(job.progress, {})),
      patch.error ?? '',
      nowIso(now),
      done ? 1 : 0,
      nowIso(now),
      job.id,
    );
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** ¿WhatsApp sigue mandando el historial de la vinculación? (la importación espera). */
function historyStillArriving(account: AccountRow, now: Date): boolean {
  const c = parse<{ phase?: string; after?: number }>(account.sync_cursor, {});
  return !!c.phase && c.phase !== 'done' && !!c.after && c.after > now.getTime();
}

/** El mensaje más viejo de una página (segundos); 0 si no trae ninguno con hora. */
function oldestSec(events: readonly unknown[]): number {
  let min = Infinity;
  for (const raw of events) {
    const e = raw as { type?: unknown; timestamp?: unknown };
    if (e.type !== 'message' || typeof e.timestamp !== 'string') continue;
    const t = Date.parse(e.timestamp) / 1000;
    if (Number.isFinite(t) && t < min) min = t;
  }
  return Number.isFinite(min) ? min : 0;
}

async function stepWhatsapp(job: JobRow, deadline: number, now: Date): Promise<void> {
  const account = (await listAccounts(job.owner_id)).find((a) => a.id === job.account_id);
  if (!account || account.status !== 'connected') {
    await save(job, { status: 'waiting', error: 'not_connected' }, now);
    return;
  }
  if (historyStillArriving(account, now)) {
    await save(job, { status: 'waiting', error: 'history_syncing' }, now);
    return;
  }
  let provider: GroupsProvider;
  try {
    provider = waProviderFor(account);
  } catch {
    await save(job, { status: 'waiting', error: 'not_connected' }, now);
    return;
  }
  const history = provider.history;
  if (!history) {
    await save(job, { status: 'failed', error: 'history_unavailable' }, now);
    return;
  }
  const cursor = parse<WaCursor>(job.cursor, { phase: 'chats', chatPage: 0, queue: [], page: 1 });
  const progress = parse<ImportProgress>(job.progress, {});
  let requests = 0;
  let error = '';
  try {
    while (cursor.phase !== 'done' && requests < MAX_REQUESTS && Date.now() + 3_000 < deadline) {
      if (requests > 0) await sleep(REQUEST_GAP_MS);
      requests++;
      if (cursor.phase === 'chats') {
        const rows = await history.chats(cursor.chatPage, CHAT_PAGE);
        const seen = new Set(cursor.queue);
        for (const c of rows) {
          // Sync de después de una caída: solo los chats con movimiento desde entonces.
          if (cursor.since !== undefined && !(Number(c.lastAt) >= cursor.since)) continue;
          // Un chat que el servidor tiene por lid va al del teléfono si la libreta ya lo sabe (no se abre uno aparte).
          const chatId = await bookChatId(account, c.chatId);
          await upsertThread(account, { externalId: chatId, kind: c.isGroup ? 'group' : 'dm', title: c.name || undefined, handle: c.isGroup ? '' : phoneDigits(chatId) });
          if (!seen.has(c.remoteJid)) {
            cursor.queue.push(c.remoteJid);
            seen.add(c.remoteJid);
          }
        }
        progress.chats = cursor.queue.length + (progress.chatsDone ?? 0);
        if (rows.length < CHAT_PAGE) {
          // El sync de una caída no relee la libreta (ya está); va derecho a los mensajes.
          if (cursor.since !== undefined) cursor.phase = cursor.queue.length ? 'messages' : 'done';
          else {
            cursor.phase = 'contacts';
            cursor.contactPage = 0;
          }
        } else cursor.chatPage++;
        continue;
      }
      if (cursor.phase === 'contacts') {
        // La libreta: nombres (de la agenda y de perfil) y lid ↔ teléfono, para nombrar chats, participantes y menciones.
        const page = cursor.contactPage ?? 0;
        const rows = await history.contacts(page, CONTACT_PAGE);
        await learnFromHistoryContacts(account, rows);
        if (rows.length < CONTACT_PAGE || page + 1 >= MAX_CONTACT_PAGES) {
          await fillInboxTitles(account.id);
          cursor.phase = 'messages';
          cursor.contactPage = undefined;
        } else cursor.contactPage = page + 1;
        continue;
      }
      const jid = cursor.jid ?? cursor.queue.shift();
      if (!jid) {
        cursor.phase = 'done';
        break;
      }
      cursor.jid = jid;
      let more = false;
      if (history.messagePage) {
        const r = await history.messagePage(jid, MESSAGE_PAGE, cursor.page);
        progress.messages = (progress.messages ?? 0) + (await ingestWhatsappEvents(account, r.events, { history: true })).messages;
        more = r.more && cursor.page < MAX_PAGES_PER_CHAT;
        // Sync de una caída: la página siguiente solo si esta todavía no llegó a antes de la caída.
        if (more && cursor.since !== undefined) more = oldestSec(r.events) >= cursor.since;
      } else {
        const events = await history.messages(jid, 500);
        progress.messages = (progress.messages ?? 0) + (await ingestWhatsappEvents(account, events, { history: true })).messages;
      }
      progress.pages = (progress.pages ?? 0) + 1;
      if (more) cursor.page++;
      else {
        cursor.jid = undefined;
        cursor.page = 1;
        progress.chatsDone = (progress.chatsDone ?? 0) + 1;
        // Era el último chat: termina en este mismo paso. Si no, con el tope de pedidos o de tiempo justo acá quedaba
        // "en curso" con todos los chats contados hasta el próximo paso del cron.
        if (cursor.queue.length === 0) cursor.phase = 'done';
      }
    }
    progress.failures = 0;
  } catch (err) {
    // El servidor falló (caído, límite): se sigue en el próximo paso desde el mismo punto.
    progress.failures = (progress.failures ?? 0) + 1;
    error = err instanceof ProviderError && err.code === 'not_connected' ? 'not_connected' : 'whatsapp_unreachable';
  }
  const failed = (progress.failures ?? 0) >= MAX_FAILURES;
  await save(job, { status: cursor.phase === 'done' ? 'done' : failed ? 'failed' : 'running', cursor, progress, error }, now);
}

/** Lo que cambia entre la importación de Gmail y la de Outlook: con quién se habla y cómo se dicen sus errores. */
interface MailSource {
  list(account: AccountRow, pageToken: string): Promise<{ ids: string[]; next: string; total: number; scanned?: number }>;
  importThread(account: AccountRow, id: string): Promise<number>;
  isRateLimit(err: unknown): boolean;
  isReconnect(err: unknown): boolean;
  reconnect: string;
  unavailable: string;
  maxThreads: number;
  /** Se saltean los hilos que la cuenta ya tiene guardados (Outlook: la sincronización los trae enteros). */
  skipSaved: boolean;
}

const MAIL_SOURCES: Record<'gmail' | 'outlook', MailSource> = {
  gmail: {
    list: (a, token) => listGmailThreadPage(a, token, GMAIL_PAGE),
    importThread: importGmailThread,
    isRateLimit: isGmailRateLimit,
    isReconnect: (err) => err instanceof InboxError && err.code === 'gmail_reconnect',
    reconnect: 'gmail_reconnect',
    unavailable: 'gmail_unavailable',
    maxThreads: GMAIL_MAX_THREADS,
    skipSaved: false,
  },
  outlook: {
    list: (a, link) => listOutlookConversationPage(a, link, OUTLOOK_PAGE),
    importThread: importOutlookConversation,
    isRateLimit: isOutlookRateLimit,
    isReconnect: isOutlookAuthError,
    reconnect: 'outlook_reconnect',
    unavailable: 'outlook_unavailable',
    maxThreads: OUTLOOK_MAX_THREADS,
    skipSaved: true,
  },
};

/** Páginas del listado por paso como máximo (con todo ya guardado, una página no trae nada que pedir). */
const MAIL_MAX_PAGES = 20;

/** De estos hilos, los que la cuenta todavía no tiene guardados (en el mismo orden). */
async function notSaved(accountId: string, ids: string[]): Promise<string[]> {
  if (!ids.length) return ids;
  const rows = (await getDb()
    .prepare(`SELECT external_id FROM inbox_threads WHERE account_id = ? AND external_id IN (${ids.map(() => '?').join(',')})`)
    .all(accountId, ...ids)) as Array<{ external_id: string }>;
  const saved = new Set(rows.map((r) => r.external_id));
  return ids.filter((id) => !saved.has(id));
}

/** Un paso de la importación de todo el correo de Gmail u Outlook: lista una página de hilos y los trae de a uno. */
async function stepMail(kind: 'gmail' | 'outlook', job: JobRow, deadline: number, now: Date): Promise<void> {
  const src = MAIL_SOURCES[kind];
  const account = (await listAccounts(job.owner_id)).find((a) => a.id === job.account_id && isMailAccountOf(kind, a));
  if (!account || account.status !== 'connected') {
    await save(job, { status: 'waiting', error: account?.error === src.reconnect ? src.reconnect : 'not_connected' }, now);
    return;
  }
  const cursor = parse<GmailCursor>(job.cursor, { pageToken: '', pending: [], listed: false });
  const progress = parse<ImportProgress>(job.progress, {});
  let error = '';
  let wait = false;
  let fetched = 0;
  let pages = 0;
  try {
    while (Date.now() + 4_000 < deadline && fetched < src.maxThreads) {
      if (cursor.pending.length === 0) {
        if (cursor.listed || pages >= MAIL_MAX_PAGES) break;
        const page = await src.list(account, cursor.pageToken);
        pages++;
        cursor.pending = src.skipSaved ? await notSaved(account.id, page.ids) : page.ids;
        cursor.pageToken = page.next;
        cursor.listed = !page.next;
        if (page.scanned !== undefined) {
          // Outlook: Graph no dice cuántas conversaciones hay; el avance es de mensajes mirados sobre los del buzón.
          progress.scanned = (progress.scanned ?? 0) + page.scanned;
          if (page.total) progress.total = page.total;
          if (progress.total) progress.total = Math.max(progress.total, progress.scanned);
          progress.chats = (progress.chatsDone ?? 0) + cursor.pending.length;
        } else if (page.total) progress.chats = Math.max(page.total, progress.chatsDone ?? 0);
        progress.pages = (progress.pages ?? 0) + 1;
        continue;
      }
      // El hilo sale de la lista después de guardarlo: si el paso se corta en el medio, se vuelve a traer (no duplica).
      progress.messages = (progress.messages ?? 0) + (await src.importThread(account, cursor.pending[0]));
      cursor.pending.shift();
      progress.chatsDone = (progress.chatsDone ?? 0) + 1;
      fetched++;
    }
    progress.failures = 0;
  } catch (err) {
    if (src.isReconnect(err)) {
      wait = true;
      error = src.reconnect;
    } else {
      // El proveedor falló o pidió ir más despacio: se sigue en el próximo paso desde el mismo hilo.
      const slow = src.isRateLimit(err);
      progress.failures = (progress.failures ?? 0) + (slow ? 0 : 1);
      error = slow ? 'rate_limited' : src.unavailable;
    }
  }
  const done = cursor.listed && cursor.pending.length === 0;
  if (done) {
    progress.chats = progress.chatsDone ?? 0;
    if (progress.scanned !== undefined) progress.total = progress.scanned;
  }
  const failed = (progress.failures ?? 0) >= MAX_FAILURES;
  await save(job, { status: done ? 'done' : failed ? 'failed' : wait ? 'waiting' : 'running', cursor, progress, error }, now);
}

/** Lee `size` bytes desde `offset` (Range; si el servidor lo ignora, salta lo leído). `owner`: de quién es el archivo. */
async function readRange(url: string, offset: number, size: number, owner: string): Promise<Buffer> {
  if (isFileUrlPath(url)) {
    const { ownedFileRow, readFileRange } = await import('../files/store');
    const row = await ownedFileRow(url, { userId: owner });
    if (!row) throw new InboxError('media_unavailable', 410);
    return readFileRange(row, offset, size);
  }
  const res = await fetch(url, { headers: { range: `bytes=${offset}-${offset + size - 1}` }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok || !res.body) throw new InboxError('media_unavailable', 410);
  const skip = res.status === 206 ? 0 : offset;
  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let skipped = 0;
  let got = 0;
  while (got < size) {
    const { done, value } = await reader.read();
    if (done) break;
    let buf = Buffer.from(value);
    if (skipped < skip) {
      const drop = Math.min(buf.length, skip - skipped);
      skipped += drop;
      buf = buf.subarray(drop);
    }
    if (buf.length) {
      chunks.push(buf);
      got += buf.length;
    }
  }
  await reader.cancel().catch(() => undefined);
  return Buffer.concat(chunks).subarray(0, size);
}

function addCounts(p: ImportProgress, r: ImportResult) {
  for (const k of ['folders', 'scheduled', 'drafts', 'snoozes', 'notes', 'archived', 'messages'] as const) p[k] = (p[k] ?? 0) + r[k];
  p.chats = (p.chats ?? 0) + r.chats;
}

async function stepFile(job: JobRow, deadline: number, now: Date): Promise<void> {
  const cursor = parse<{ offset: number }>(job.cursor, { offset: 0 });
  const progress = parse<ImportProgress>(job.progress, {});
  const size = Number(job.source_size);
  let chunk = FILE_CHUNK;
  try {
    while (cursor.offset < size && Date.now() + 5_000 < deadline) {
      const buf = await readRange(job.source_url, cursor.offset, Math.min(chunk, size - cursor.offset), job.owner_id);
      if (!buf.length) break;
      const atEnd = cursor.offset + buf.length >= size;
      const cut = atEnd ? buf.length : buf.lastIndexOf(0x0a) + 1;
      if (cut <= 0) {
        // Una línea más larga que el pedazo: se pide más grande, hasta el tope.
        if (chunk >= MAX_LINE) throw new InboxError('invalid_file', 400);
        chunk = Math.min(MAX_LINE, chunk * 4);
        continue;
      }
      const lines = buf.subarray(0, cut).toString('utf8').split('\n');
      for (const line of lines) {
        const raw = line.trim();
        if (!raw) continue;
        let json: unknown;
        try {
          json = JSON.parse(raw);
        } catch {
          throw new InboxError('invalid_file', 400);
        }
        addCounts(progress, await importPart(job.owner_id, parseImport(json), now));
      }
      cursor.offset += cut;
      progress.bytes = cursor.offset;
      progress.total = size;
    }
  } catch (err) {
    const code = err instanceof InboxError ? err.code : 'import_failed';
    const fatal = code === 'invalid_file';
    progress.failures = (progress.failures ?? 0) + 1;
    await save(job, { status: fatal || (progress.failures ?? 0) >= MAX_FAILURES ? 'failed' : 'running', cursor, progress, error: code }, now);
    return;
  }
  const done = cursor.offset >= size;
  progress.failures = 0;
  await save(job, { status: done ? 'done' : 'running', cursor, progress }, now);
  if (done) await deleteOwnedUploads({ userId: job.owner_id }, [job.source_url], { app: 'inbox' });
}

/** Un paso de una importación (si nadie la tiene tomada). Devuelve cómo quedó. */
export async function runImportStep(id: string, deadline: number, now = new Date()): Promise<boolean> {
  const job = await claim(id, now);
  if (!job) return false;
  try {
    if (job.kind === 'whatsapp') await stepWhatsapp(job, deadline, now);
    else if (job.kind === 'gmail' || job.kind === 'outlook') await stepMail(job.kind, job, deadline, now);
    else await stepFile(job, deadline, now);
  } catch {
    await save(job, { error: 'import_failed' }, now);
  }
  return true;
}

/** Paso pedido desde la pantalla (solo de una importación propia). */
export async function stepOwnImport(owner: string, id: string, budgetMs = 20_000): Promise<ImportJobDto> {
  await getJob(owner, id);
  await runImportStep(id, Date.now() + budgetMs);
  return dto(await getJob(owner, id));
}

/** Cron: las importaciones que siguen (cada una reclamada por fila). */
export async function runInboxImports(now = new Date(), deadline = Date.now() + 25_000): Promise<number> {
  const rows = (await getDb()
    .prepare("SELECT id FROM inbox_imports WHERE status IN ('running','waiting') AND (claimed_until IS NULL OR claimed_until < ?) ORDER BY updated_at LIMIT 5")
    .all(nowIso(now))) as Array<{ id: string }>;
  let n = 0;
  for (const r of rows) {
    if (Date.now() + 5_000 > deadline) break;
    if (await runImportStep(r.id, deadline, now)) n++;
  }
  return n;
}
