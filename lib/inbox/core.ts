/**
 * Inbox: cuentas, chats, mensajes, carpetas, snippets y envíos programados.
 * Server-only. Cada función recibe `owner` (el id real de la persona) y todas
 * las consultas filtran por él: no hay forma de pedir datos de otra persona,
 * tampoco siendo admin del workspace.
 */
import { parseEditHistory } from '../wa-edit-history';
import { currentSendOrigin, type SendOrigin } from '../send-origin';
import { resolveFrom, sendAsAddresses } from './send-as';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { dbBatch, getDb, type BatchStatement } from '../db';
import { inboxSortKey } from '../schema/inbox-lines-perf-migration';
import { collapseSameChats, dedupeLineMessages, firstBy, mergedUnread } from '../same-chat';
import { inboxLineRefs, inboxSiblingsByKey, threadKey, threadWithSiblings } from './same-chat';
import { open, seal } from '../secret-box';
import { chatNameHit, chatNameRank, isNameHit, type SearchRank } from '../chat-search-rank';
import { hasFilters, parseSearch, threadIdsMatching } from './message-search';
import { reArchiveKept, sendUnarchiveMark, snoozeWakeMark } from '../wa-archive-sync';
import { recordArchiveEvents, type ArchiveSource } from '../archive-events';
import { readHiddenInWhatsapp } from '../wa-privacy';
import { publicLink } from '../wa-link-thumb';
import { delayNotice, restartableProvider } from '../wa-delivery-delay';
import { cleanWaMentionPicks } from '../wa-compose-mentions';
import { EMPTY_INTERNAL_SET, internalHandleSql, isInternalHandle, type InternalSet } from '../internal-contacts';
import { canMoveFolder, depthOf, descendantIds, MAX_FOLDER_DEPTH, rollupUnread, siblingOrder } from './folder-tree';
import { quoteKind, quoteSnippet } from '../wa-quote';
import { publicUnsub, type UnsubInfo } from './unsubscribe-header';
import { awayActive } from './away-rules';
import { MUTE_ALWAYS } from '../mute';
import { pinActive, pinActiveSql } from '../wa-pins';
import { mediaOf } from '../saved-reply-media';
import { lastReactionField } from '../wa-reaction-preview';
import {
  InboxError,
  LIMITS,
  WAITING_AFTER_MS,
  cleanShortcut,
  parseFolderAi,
  parseRule,
  previewOf,
  type AccountStatus,
  type FolderAi,
  type FolderDto,
  type FolderRule,
  type InboxAccountDto,
  type InboxChannel,
  type InboxView,
  type MentionNames,
  type MessageDto,
  type MessageQuote,
  type MessageReaction,
  type WaMessageMeta,
  type ScheduledDto,
  type ScheduledStatus,
  type SnippetDto,
  type ThreadDto,
  type ThreadKind,
} from './types';

export function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
}

export function nowIso(now = new Date()): string {
  return now.toISOString();
}

// ---------------------------------------------------------------------------
// Cuentas
// ---------------------------------------------------------------------------

export interface AccountRow {
  id: string;
  owner_id: string;
  kind: InboxChannel;
  provider: string;
  label: string;
  address: string;
  status: AccountStatus;
  config: string;
  webhook_secret: string;
  sync_cursor: string;
  sync_claimed_until: string | null;
  last_sync_at: string | null;
  error: string;
  created_at: string;
  updated_at: string;
  /** WhatsApp: "Confirmaciones de lectura" ('all', 'none' o '' sin saber) y cuándo se leyó (lib/wa-privacy.ts). */
  read_receipts?: string;
  privacy_at?: string | null;
  /** WhatsApp: no puede sincronizar el archivado ('app_state_unavailable'; lib/wa-archive-sync.ts). */
  archive_sync_error?: string;
  /** WhatsApp: lo que vio el chequeo de salud del archivado ('' = bien; lib/wa-archive-health.ts). */
  archive_health?: string;
  /** WhatsApp: el último aviso de archivado del teléfono, con una hora de resolución (lib/wa-archive-health.ts). */
  last_archive_event_at?: string | null;
  /** WhatsApp: cuándo se empezó a vincular por última vez (el QR). NULL en las cuentas vinculadas antes de guardarlo. */
  linked_at?: string | null;
  /** Gmail: la firma que se agrega al final de lo que se manda (lib/inbox/email-format.ts). */
  signature?: string;
  /** Gmail: 1 si lo que se manda lleva confirmación de lectura (lib/inbox/read-receipts.ts). */
  email_receipts?: number;
  /** WhatsApp: el episodio de recepción con demora en curso, JSON ('' = recibe bien; lib/wa-delivery-delay.ts). */
  wa_delay?: string;
  /** WhatsApp: el último mensaje recibido en vivo, con 15 minutos de resolución (lib/wa-delivery-delay.ts). */
  wa_last_inbound_at?: string | null;
  /** Correo: a los cuántos días recordar un correo que pide respuesta si nadie contesta; 0 = apagado (lib/inbox/auto-remind.ts). */
  auto_remind_days?: number;
  /** Correo: borradores automáticos de la IA (lib/inbox/auto-drafts.ts). */
  auto_drafts?: number;
  /** Correo: respuesta automática de ausencia (lib/inbox/away.ts): prendida, texto, fechas y cuándo se guardó. */
  away_on?: number;
  away_text?: string;
  away_from?: string | null;
  away_until?: string | null;
  away_since?: string | null;
  /** Gmail: las direcciones "Enviar como" de la cuenta y cuándo se leyeron, JSON ('' = sin leer; lib/inbox/send-as.ts). */
  send_as?: string;
}

/** Credenciales de la cuenta, descifradas. */
export function readAccountConfig<T extends Record<string, unknown>>(row: Pick<AccountRow, 'config'>): Partial<T> {
  const plain = open(row.config);
  if (!plain) return {};
  try {
    const parsed = JSON.parse(plain) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Partial<T>) : {};
  } catch {
    return {};
  }
}

export async function writeAccountConfig(id: string, config: Record<string, unknown>): Promise<void> {
  await getDb().prepare('UPDATE inbox_accounts SET config = ?, updated_at = ? WHERE id = ?').run(seal(JSON.stringify(config)), nowIso(), id);
}

/** La respuesta automática de ausencia de una cuenta de correo, para el navegador (lib/inbox/away.ts). */
function awayDto(r: AccountRow): NonNullable<InboxAccountDto['away']> {
  const away = { on: Number(r.away_on ?? 0) === 1, text: r.away_text ?? '', from: r.away_from ?? null, until: r.away_until ?? null };
  return { ...away, active: awayActive(away, new Date()) };
}

/** Gmail: las direcciones desde las que puede salir una respuesta, solo si hay más de una (lib/inbox/send-as.ts). */
function sendAsDto(r: AccountRow): Pick<InboxAccountDto, 'sendAs'> {
  const list = sendAsAddresses(r);
  return list.length > 1 ? { sendAs: list } : {};
}

export function accountDto(r: AccountRow): InboxAccountDto {
  let backfilling = false;
  try {
    const c = r.sync_cursor ? (JSON.parse(r.sync_cursor) as { phase?: string }) : null;
    backfilling = r.kind === 'whatsapp' && r.provider === 'managed' && !!c?.phase && c.phase !== 'done';
  } catch {
    backfilling = false;
  }
  return {
    id: r.id,
    kind: r.kind,
    label: r.label,
    address: r.address,
    status: r.status,
    error: r.error,
    lastSyncAt: r.last_sync_at,
    backfilling,
    archiveSyncBroken: r.kind === 'whatsapp' && (!!r.archive_sync_error || !!r.archive_health),
    ...(r.kind === 'whatsapp' ? { deliveryDelay: delayNotice(r.wa_delay, Date.now(), restartableProvider(r.provider)) } : {}),
    ...(r.kind === 'gmail' ? { mail: r.provider === 'microsoft' ? ('outlook' as const) : ('gmail' as const), signature: r.signature ?? '', readReceipts: r.email_receipts === 1, autoRemindDays: Number(r.auto_remind_days ?? 0), autoDrafts: Number(r.auto_drafts ?? 0) === 1, away: awayDto(r), ...sendAsDto(r) } : {}),
  };
}

/** Gmail: guarda la firma de la cuenta (de la persona; otra cuenta es 404). */
export async function setAccountSignature(owner: string, id: string, raw: unknown): Promise<AccountRow> {
  const account = await getAccount(owner, id);
  if (account.kind !== 'gmail') throw new InboxError('invalid_account', 400);
  const { cleanSignature } = await import('./email-format');
  await getDb().prepare('UPDATE inbox_accounts SET signature = ?, updated_at = ? WHERE id = ? AND owner_id = ?').run(cleanSignature(raw), nowIso(), id, owner);
  return getAccount(owner, id);
}

/** Gmail: prende o apaga la confirmación de lectura de lo que se manda desde la cuenta (de la persona; otra es 404). */
export async function setAccountReadReceipts(owner: string, id: string, on: boolean): Promise<AccountRow> {
  const account = await getAccount(owner, id);
  if (account.kind !== 'gmail') throw new InboxError('invalid_account', 400);
  await getDb().prepare('UPDATE inbox_accounts SET email_receipts = ?, updated_at = ? WHERE id = ? AND owner_id = ?').run(on ? 1 : 0, nowIso(), id, owner);
  return getAccount(owner, id);
}

/** Correo: recordatorios automáticos de la cuenta (días; 0 apaga). Un valor fuera de las opciones es 400. */
export async function setAccountAutoRemind(owner: string, id: string, raw: unknown): Promise<AccountRow> {
  const account = await getAccount(owner, id);
  if (account.kind !== 'gmail') throw new InboxError('invalid_account', 400);
  const { cleanAutoRemindDays } = await import('./auto-remind-days');
  const days = cleanAutoRemindDays(raw);
  if (days === null) throw new InboxError('invalid_input', 400);
  await getDb().prepare('UPDATE inbox_accounts SET auto_remind_days = ?, updated_at = ? WHERE id = ? AND owner_id = ?').run(days, nowIso(), id, owner);
  return getAccount(owner, id);
}

/** Las cuentas de la persona: WhatsApp primero, en el orden en que las agregó (rowid desempata dos del mismo instante). */
export async function listAccounts(owner: string): Promise<AccountRow[]> {
  return (await getDb().prepare('SELECT * FROM inbox_accounts WHERE owner_id = ? ORDER BY kind DESC, created_at, rowid').all(owner)) as unknown as AccountRow[];
}

export async function getAccount(owner: string, id: string): Promise<AccountRow> {
  const row = (await getDb().prepare('SELECT * FROM inbox_accounts WHERE id = ? AND owner_id = ?').get(id, owner)) as AccountRow | undefined;
  if (!row) throw new InboxError('not_found', 404);
  return row;
}

/** Solo para el webhook y el cron (sin dueño a mano): nunca se expone por API. */
export async function getAccountById(id: string): Promise<AccountRow | null> {
  return ((await getDb().prepare('SELECT * FROM inbox_accounts WHERE id = ?').get(id)) as AccountRow | undefined) ?? null;
}

export async function createAccount(owner: string, input: { kind: InboxChannel; provider: string; label?: string; address?: string }): Promise<AccountRow> {
  const id = newId('iba');
  const now = nowIso();
  await getDb()
    .prepare(
      `INSERT INTO inbox_accounts (id, owner_id, kind, provider, label, address, status, webhook_secret, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'disconnected', ?, ?, ?)`,
    )
    .run(id, owner, input.kind, input.provider, (input.label ?? '').slice(0, 80), (input.address ?? '').slice(0, 200), randomBytes(24).toString('hex'), now, now);
  return getAccount(owner, id);
}

export async function setAccountState(id: string, patch: Partial<Pick<AccountRow, 'status' | 'address' | 'error' | 'provider' | 'label' | 'sync_cursor' | 'last_sync_at'>>): Promise<void> {
  const keys = Object.keys(patch) as Array<keyof typeof patch>;
  if (!keys.length) return;
  await getDb()
    .prepare(`UPDATE inbox_accounts SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
    .run(...keys.map((k) => (patch[k] ?? null) as string | null), nowIso(), id);
}

/** Borra la cuenta con sus chats, mensajes y envíos (cascade). */
export async function deleteAccountRow(owner: string, id: string): Promise<void> {
  const r = await getDb().prepare('DELETE FROM inbox_accounts WHERE id = ? AND owner_id = ?').run(id, owner);
  // La libreta de WhatsApp de la cuenta se va con ella.
  if (r.changes > 0) await import('../wa-contacts').then((m) => m.forgetContacts('inbox', id)).catch(() => null);
  // Y las respuestas a eventos que esperaban a su evento (lib/wa-event-waiting.ts).
  if (r.changes > 0) await import('../wa-event-waiting').then((m) => m.forgetWaitingResponses('inbox', id)).catch(() => null);
  // Y a quién contestó la respuesta automática de ausencia (lib/inbox/away.ts).
  if (r.changes > 0) await getDb().prepare('DELETE FROM inbox_away_replies WHERE account_id = ?').run(id).catch(() => null);
}

// ---------------------------------------------------------------------------
// Chats
// ---------------------------------------------------------------------------

export interface ThreadRow {
  id: string;
  owner_id: string;
  account_id: string;
  channel: InboxChannel;
  kind: ThreadKind;
  external_id: string;
  title: string;
  handle: string;
  preview: string;
  last_message_at: string | null;
  last_inbound_at: string | null;
  last_outbound_at: string | null;
  last_from_me: number;
  unread: number;
  pinned_at: string | null;
  favorite_at?: string | null;
  /** Solo en la lista y en getThread: la persona del chat es VIP (inbox_vips). */
  vip_hit?: number | null;
  /** Solo en la lista: el resumen de una línea de un correo, si sigue al día (LINE_SUMMARY_SQL). */
  line_summary?: string | null;
  /** Solo en getThread: quien escribe el correo está bloqueado (inbox_blocked_senders). */
  blocked_hit?: number | null;
  done_at: string | null;
  archived_at?: string | null;
  /** Correo mandado a la papelera o al spam desde Inbox (lib/inbox/email-bin.ts); NULL en el resto. */
  email_bin?: string | null;
  snoozed_until: string | null;
  /** 1: "Mantener archivado" (ni un mensaje ni el teléfono lo sacan de Archivados; trigger en la base). */
  keep_archived?: number;
  /** 1: el pospuesto archivó el chat (no estaba archivado); al cancelarlo vuelve a la bandeja. */
  snooze_archived?: number;
  woke_at: string | null;
  woke_reason: string;
  follow_up_at: string | null;
  follow_up_since: string | null;
  muted_until: string | null;
  draft: string;
  notes: string;
  created_at: string;
  updated_at: string;
  /** WhatsApp: URL de la foto en su servidor (nunca sale al navegador). */
  avatar_url?: string;
  /** WhatsApp: JSON con "info", descripción y participantes (ver lib/inbox/wa-meta.ts). */
  info?: string;
  info_at?: string | null;
  last_sender?: string;
  last_kind?: string;
  /** La última reacción del chat, para la fila de la lista (JSON de lib/wa-reaction-preview.ts). */
  last_reaction?: string | null;
  last_status?: string;
  presence?: string;
  presence_who?: string;
  presence_at?: string | null;
  last_seen_at?: string | null;
  summary?: string;
  summary_at?: string | null;
  /** Desde cuándo le falta un mensaje que WhatsApp no pudo entregar (lib/wa-history-gaps.ts). */
  history_gap_at?: string | null;
  /** Sacado de Inbox (lib/inbox/removed.ts): fuera de todas las vistas hasta que se recupera o se purga. */
  removed_at?: string | null;
  /** WhatsApp, grupos: desde cuándo la cuenta ya no está en el grupo (salió o la sacaron); el chat queda de solo lectura. */
  left_at?: string | null;
}

/** Versión corta de la URL de la foto: cambia el link (y la caché del navegador) cuando cambia la foto. */
export function avatarVersion(url: string): string {
  return createHash('sha256').update(url).digest('hex').slice(0, 10);
}

/** Presencia que se muestra: escribiendo/grabando (25 s) o en línea (5 min desde el último aviso). */
export function presenceOf(r: Pick<ThreadRow, 'presence' | 'presence_at'>, now = new Date()): ThreadDto['presence'] {
  const at = r.presence_at ? Date.parse(r.presence_at) : NaN;
  if (!r.presence || !Number.isFinite(at)) return '';
  const age = now.getTime() - at;
  if (age < 0 || age > 5 * 60_000) return '';
  if (r.presence === 'composing') return age < 25_000 ? 'typing' : 'online';
  if (r.presence === 'recording') return age < 25_000 ? 'recording' : 'online';
  if (r.presence === 'available' || r.presence === 'paused') return 'online';
  return '';
}

/** El chat de la persona. Uno sacado de Inbox no se abre (404) hasta que se recupera. */
export async function getThreadRow(owner: string, id: string): Promise<ThreadRow> {
  const row = (await getDb().prepare('SELECT * FROM inbox_threads WHERE id = ? AND owner_id = ? AND removed_at IS NULL').get(id, owner)) as ThreadRow | undefined;
  if (!row) throw new InboxError('not_found', 404);
  return row;
}

export async function findThread(accountId: string, externalId: string): Promise<ThreadRow | null> {
  return ((await getDb().prepare('SELECT * FROM inbox_threads WHERE account_id = ? AND external_id = ?').get(accountId, externalId)) as ThreadRow | undefined) ?? null;
}

/** Busca o crea el chat de una cuenta. El título solo se pisa si viene uno y el actual está vacío o `forceTitle`. */
export async function upsertThread(
  account: Pick<AccountRow, 'id' | 'owner_id' | 'kind'>,
  input: ThreadInput,
): Promise<ThreadRow> {
  const db = getDb();
  const insert = threadInsert(account, input);
  await db.prepare(insert.sql).run(...insert.args);
  const row = (await findThread(account.id, input.externalId.slice(0, 300)))!;
  return finishThread(row, input);
}

export interface ThreadInput {
  externalId: string;
  kind: ThreadKind;
  title?: string;
  handle?: string;
  forceTitle?: boolean;
}

/** El INSERT de un chat que puede existir (no pisa nada si ya está). */
function threadInsert(account: Pick<AccountRow, 'id' | 'owner_id' | 'kind'>, input: ThreadInput): BatchStatement {
  const now = nowIso();
  return {
    sql: `INSERT INTO inbox_threads (id, owner_id, account_id, channel, kind, external_id, title, handle, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (account_id, external_id) DO NOTHING`,
    args: [newId('ibt'), account.owner_id, account.id, account.kind, input.kind, input.externalId.slice(0, 300), (input.title ?? '').trim().slice(0, 200), (input.handle ?? '').slice(0, 200), now, now],
  };
}

/** Lo que sigue a tener la fila del chat: completar el nombre y el número si faltaban. */
async function finishThread(row: ThreadRow, input: ThreadInput): Promise<ThreadRow> {
  const db = getDb();
  const title = (input.title ?? '').trim().slice(0, 200);
  if (title && (input.forceTitle || !row.title) && row.title !== title) {
    await db.prepare('UPDATE inbox_threads SET title = ?, updated_at = ? WHERE id = ?').run(title, nowIso(), row.id);
    row.title = title;
  }
  if (input.handle && !row.handle) {
    await db.prepare('UPDATE inbox_threads SET handle = ? WHERE id = ?').run(input.handle.slice(0, 200), row.id);
    row.handle = input.handle;
  }
  return row;
}

export interface NewMessage {
  externalId: string;
  fromMe: boolean;
  senderName?: string;
  senderHandle?: string;
  subject?: string;
  body: string;
  emailTo?: string;
  emailCc?: string;
  emailMessageId?: string;
  mediaType?: string;
  mediaName?: string;
  mediaRef?: string;
  replyTo?: string;
  status?: string;
  sentAt?: string;
  /** Mensaje viejo (historial o importación): no cuenta como no leído ni saca el chat de Hecho. */
  history?: boolean;
  /** Id que puso la pantalla al mandar (único por chat): un reintento del mismo envío encuentra este mensaje. */
  clientId?: string;
  /** Ya leído en el proveedor (Gmail sin UNREAD). */
  read?: boolean;
  /** WhatsApp: datos de la media, ubicación, contactos o encuesta (JSON de WaMessageMeta). */
  meta?: string;
  forwarded?: boolean;
  /** Tipo para la vista previa de la lista (voice, location, contact, poll…); si no, el de la media. */
  kind?: string;
  /** Propio que llegó de otro dispositivo (un correo mandado desde Gmail): avisa como "device", no como la app. */
  viaDevice?: boolean;
}

/**
 * Guarda un mensaje (sin duplicar: único por chat + id del proveedor) y
 * actualiza el chat: vista previa, no leídos y, si llega uno nuevo de la otra
 * persona, el chat vuelve a la bandeja (sale de Hecho) y se cancela el
 * "recordame si no contesta" (contestó). Devuelve false si ya estaba.
 */
const NEW_MESSAGE_COLS = `id, owner_id, thread_id, external_id, from_me, sender_name, sender_handle, subject, body, email_to, email_cc,
         email_message_id, media_type, media_name, media_ref, reply_to, status, sent_at, created_at, meta, forwarded, client_id`;

/** Los valores de un mensaje nuevo después de thread_id, en el orden de NEW_MESSAGE_COLS. */
function messageTail(m: NewMessage, sentAt: string): Array<string | number> {
  return [
    m.externalId.slice(0, 300),
    m.fromMe ? 1 : 0,
    (m.senderName ?? '').slice(0, 200),
    (m.senderHandle ?? '').slice(0, 200),
    (m.subject ?? '').slice(0, 500),
    m.body.slice(0, 100_000),
    (m.emailTo ?? '').slice(0, 2000),
    (m.emailCc ?? '').slice(0, 2000),
    (m.emailMessageId ?? '').slice(0, 500),
    (m.mediaType ?? '').slice(0, 40),
    (m.mediaName ?? '').slice(0, 300),
    (m.mediaRef ?? '').slice(0, 4000),
    (m.replyTo ?? '').slice(0, 300),
    (m.status ?? '').slice(0, 20),
    sentAt,
    nowIso(),
    (m.meta ?? '').slice(0, 40_000),
    m.forwarded ? 1 : 0,
    m.clientId ?? null,
  ] as Array<string | number>;
}

const MESSAGE_TAIL_MARKS = '?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?';

/**
 * Lo que un mensaje nuevo le cambia a su chat en la lista (`where` elige el
 * chat). "Es el más nuevo" se decide en la base, contra la fila como está en
 * ese momento: last_message_at vacío o anterior o igual a la hora del mensaje.
 */
function threadTouch(m: NewMessage, sentAt: string, where: string, whereArgs: string[], fromHere = false): BatchStatement {
  const preview = previewOf(m.subject ? `${m.subject} · ${m.body}` : m.body, m.mediaType, m.mediaName);
  const newer = '(last_message_at IS NULL OR last_message_at <= ?)';
  const live = !m.fromMe && !m.history ? 1 : 0;
  // Un mensaje mío en vivo (desde acá, programado, por la API o desde el teléfono) saca el chat de WhatsApp de
  // Archivados, también si estaba "hecho". Como WhatsApp, que lo desarchiva solo: no se le manda nada. El que llega
  // del teléfono, solo si es el más nuevo del chat (uno viejo que llega tarde no desarchiva); el que sale de acá, siempre.
  const out = outgoingLive(m) ? 1 : 0;
  const sure = fromHere ? 1 : 0;
  const now = nowIso();
  // Un chat sacado de Inbox sigue guardando lo que llega, pero no se mueve: al recuperarlo vuelve a donde estaba.
  const kept = 'removed_at IS NULL AND ';
  return {
    sql: `UPDATE inbox_threads SET
         preview = CASE WHEN ${newer} THEN ? ELSE preview END,
         last_from_me = CASE WHEN ${newer} THEN ? ELSE last_from_me END,
         last_sender = CASE WHEN ${newer} THEN ? ELSE last_sender END,
         last_kind = CASE WHEN ${newer} THEN ? ELSE last_kind END,
         last_status = CASE WHEN ${newer} THEN ? ELSE last_status END,
         last_message_at = CASE WHEN last_message_at IS NULL OR last_message_at < ? THEN ? ELSE last_message_at END,
         last_inbound_at = CASE WHEN ? = 0 AND (last_inbound_at IS NULL OR last_inbound_at < ?) THEN ? ELSE last_inbound_at END,
         last_outbound_at = CASE WHEN ? = 1 AND (last_outbound_at IS NULL OR last_outbound_at < ?) THEN ? ELSE last_outbound_at END,
         unread = CASE WHEN ? = 1 THEN 0 ELSE unread + ? END,
         done_at = CASE WHEN ${kept}(? = 1 OR (? = 1 AND channel = 'whatsapp')) AND (? = 1 OR ${newer}) THEN NULL ELSE done_at END,
         archived_at = CASE WHEN ${kept}(? = 1 OR (? = 1 AND channel = 'whatsapp')) AND (? = 1 OR ${newer}) THEN NULL ELSE archived_at END,
         snoozed_until = CASE WHEN ${kept}(? = 1 OR (? = 1 AND channel = 'whatsapp')) AND (? = 1 OR ${newer}) THEN NULL ELSE snoozed_until END,
         snooze_archived = CASE WHEN ${kept}(? = 1 OR (? = 1 AND channel = 'whatsapp')) AND (? = 1 OR ${newer}) THEN 0 ELSE snooze_archived END,
         follow_up_at = CASE WHEN ${kept}? = 1 THEN NULL ELSE follow_up_at END,
         updated_at = ?
       WHERE ${where}`,
    args: [
      sentAt,
      preview,
      sentAt,
      m.fromMe ? 1 : 0,
      sentAt,
      m.fromMe ? '' : (m.senderName || m.senderHandle || '').slice(0, 200),
      sentAt,
      (m.kind || m.mediaType || '').slice(0, 20),
      sentAt,
      m.fromMe ? (m.status ?? '').slice(0, 20) : '',
      sentAt,
      sentAt,
      m.fromMe ? 1 : 0,
      sentAt,
      sentAt,
      m.fromMe ? 1 : 0,
      sentAt,
      sentAt,
      // Un mensaje mío en vivo (desde el teléfono o desde acá) deja el chat leído.
      m.fromMe && !m.history ? 1 : 0,
      !m.fromMe && !m.history && !m.read ? 1 : 0,
      // Llega algo nuevo de la otra persona: vuelve a la bandeja.
      live,
      out,
      sure,
      sentAt,
      // Como WhatsApp con "Mantener chats archivados" apagado: un mensaje nuevo saca el chat de Archivados, también si
      // está silenciado. Solo "Mantener archivado" del chat lo deja ahí (trigger en la base).
      live,
      out,
      sure,
      sentAt,
      // El pospuesto termina cuando el chat sale de Archivados: llega un mensaje, o sale uno por WhatsApp.
      live,
      out,
      sure,
      sentAt,
      live,
      out,
      sure,
      sentAt,
      live,
      now,
      ...whereArgs,
    ],
  };
}

/** ¿Un mensaje mío en vivo (no del historial)? Es el que desarchiva el chat. */
function outgoingLive(m: NewMessage): boolean {
  return m.fromMe && !m.history;
}

/** Antes de tocar el chat: el desarchivado por envío queda anotado para el eco del teléfono (lib/wa-archive-sync.ts). */
function unarchiveMark(m: NewMessage, sentAt: string, messageId: string, fromHere = false): BatchStatement[] {
  const mine = 'c.id = (SELECT thread_id FROM inbox_messages WHERE id = ?)';
  // Uno que llega a un chat pospuesto lo despierta: el desarchivado va también al teléfono (lib/wa-archive-sync.ts).
  if (!m.fromMe && !m.history) return [snoozeWakeMark('inbox', `${mine} AND (c.last_message_at IS NULL OR c.last_message_at <= ?)`, [messageId, sentAt])];
  if (!outgoingLive(m)) return [];
  return [fromHere ? sendUnarchiveMark('inbox', mine, [messageId]) : sendUnarchiveMark('inbox', `${mine} AND (c.last_message_at IS NULL OR c.last_message_at <= ?)`, [messageId, sentAt])];
}

/** Lo que cambia en la fila que ya tiene quien llama (así el próximo mensaje de la tanda compara contra lo nuevo). */
function noteNewest(thread: ThreadRow, m: NewMessage, sentAt: string): void {
  if (thread.last_message_at && sentAt < thread.last_message_at) return;
  thread.last_message_at = sentAt;
  thread.preview = previewOf(m.subject ? `${m.subject} · ${m.body}` : m.body, m.mediaType, m.mediaName);
  thread.last_from_me = m.fromMe ? 1 : 0;
  if (outgoingLive(m) && thread.channel === 'whatsapp') {
    thread.archived_at = null;
    thread.done_at = null;
    thread.snoozed_until = null;
  }
}

/**
 * Webhooks personales de Inbox (lib/inbox/webhooks.ts): un mensaje de otro que entra en vivo avisa a los de la dueña.
 * Después de responder; nunca frena ni rompe la ingesta.
 */
function notifyInboxWebhooks(thread: ThreadRow, id: string, m: NewMessage, sentAt: string, sent?: SendOrigin | 'echo'): void {
  if (m.history) return;
  if (!m.fromMe) {
    void import('./webhooks').then((w) => w.emitInboxMessageLater(thread, id, m, sentAt)).catch(() => null);
    return;
  }
  // Propio: una sola vez por mensaje (inbox.message.sent). Lo mandado desde acá avisa al guardarlo; lo que llega del
  // teléfono espera un momento por si era el eco de un envío de acá (lib/inbox/webhooks.ts).
  if (!sent) return;
  void import('./webhooks').then((w) => w.emitInboxSentLater(thread, id, m, sentAt, sent)).catch(() => null);
}

/** Desde dónde salió un propio guardado por addMessage (lib/send-origin.ts). */
function ownOrigin(m: NewMessage): SendOrigin {
  return m.viaDevice ? { via: 'device' } : currentSendOrigin();
}

/**
 * Guarda un mensaje y lo que le cambia a su chat en la lista, en una sola ida
 * a la base (todo o nada). false si ya estaba (mismo id del proveedor en el
 * chat): el chat no se toca.
 */
export async function addMessage(thread: ThreadRow, m: NewMessage): Promise<boolean> {
  const sentAt = validIso(m.sentAt) ?? nowIso();
  const id = newId('ibm');
  const origin = m.fromMe && !m.history ? ownOrigin(m) : null;
  const res = await dbBatch([
    {
      sql: `INSERT INTO inbox_messages (${NEW_MESSAGE_COLS})
       VALUES (?, ?, ?, ${MESSAGE_TAIL_MARKS})
       ON CONFLICT DO NOTHING`,
      args: [id, thread.owner_id, thread.id, ...messageTail(m, sentAt)],
    },
    // Lo guarda quien lo mandó desde acá (o la sincronización de Gmail y la importación, que no desarchivan).
    ...unarchiveMark(m, sentAt, id, true),
    // Solo si el mensaje entró: uno repetido no existe con este id.
    threadTouch(m, sentAt, 'id = ? AND EXISTS (SELECT 1 FROM inbox_messages WHERE id = ?)', [thread.id, id], true),
    // Propio en vivo: desde dónde salió, para los webhooks de enviado.
    ...(origin ? [{ sql: 'UPDATE inbox_messages SET sent_via = ?, sent_key = ? WHERE id = ?', args: [origin.via, origin.key ?? '', id] }] : []),
  ]);
  if (res[0].changes === 0) {
    // Ganó el eco del teléfono (ya guardado, en este chat o en el del lid): queda anotado que salió de acá, y el
    // aviso que espera ese eco lo manda con esto (una sola vez).
    if (origin && m.externalId) {
      await getDb()
        .prepare("UPDATE inbox_messages SET sent_via = ?, sent_key = ? WHERE owner_id = ? AND external_id = ? AND from_me = 1 AND sent_via IN ('', 'phone')")
        .run(origin.via, origin.key ?? '', thread.owner_id, m.externalId)
        .catch(() => null);
    }
    return false;
  }
  notifyInboxWebhooks(thread, id, m, sentAt, origin ?? undefined);
  // "Mantener archivado": WhatsApp lo saca de Archivados en el teléfono con este mensaje; se vuelve a archivar
  // (una vez por chat cada 20 s, después de responder; lib/wa-archive-sync.ts). Nunca falla.
  if (!m.history && thread.channel === 'whatsapp' && thread.keep_archived === 1) await reArchiveKept('inbox', thread.id);
  noteNewest(thread, m, sentAt);
  // Lo que mandé desde la app a un chat por teléfono: si el eco de WhatsApp llegó antes solo con el lid y abrió otro
  // chat, se juntan (lib/wa-dedupe-run.ts). Después de responder: nunca suma espera al envío.
  if (m.fromMe && !m.history && thread.channel === 'whatsapp' && thread.kind === 'dm' && /@s\.whatsapp\.net$/.test(thread.external_id)) {
    const job = () => import('../wa-dedupe-run').then((d) => d.mergeAfterOwnSend(thread, m.externalId)).catch(() => null);
    try {
      const { after } = await import('next/server');
      after(job);
    } catch {
      // Fuera de un request (crons, pruebas): en segundo plano.
      void job();
    }
  }
  return true;
}

/**
 * Un mensaje que llega por webhook, en una sola ida a la base: el chat (se
 * crea si no estaba), el mensaje y lo que le cambia al chat en la lista (que
 * es lo que avisa a la pantalla abierta). Todo o nada. Devuelve el chat y si
 * el mensaje era nuevo.
 */
export async function addMessageToChat(
  account: Pick<AccountRow, 'id' | 'owner_id' | 'kind'>,
  input: ThreadInput,
  m: NewMessage,
): Promise<{ thread: ThreadRow; added: boolean; id: string }> {
  const sentAt = validIso(m.sentAt) ?? nowIso();
  const id = newId('ibm');
  const external = input.externalId.slice(0, 300);
  const res = await dbBatch([
    threadInsert(account, input),
    { sql: 'SELECT * FROM inbox_threads WHERE account_id = ? AND external_id = ?', args: [account.id, external] },
    {
      sql: `INSERT INTO inbox_messages (${NEW_MESSAGE_COLS})
       VALUES (?, ?, (SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?), ${MESSAGE_TAIL_MARKS})
       ON CONFLICT DO NOTHING`,
      args: [id, account.owner_id, account.id, external, ...messageTail(m, sentAt)],
    },
    ...unarchiveMark(m, sentAt, id),
    threadTouch(m, sentAt, 'id = (SELECT thread_id FROM inbox_messages WHERE id = ?)', [id]),
  ]);
  const thread = await finishThread(res[1].rows[0] as unknown as ThreadRow, input);
  const added = res[2].changes > 0;
  if (added && !m.history && thread.channel === 'whatsapp' && thread.keep_archived === 1) await reArchiveKept('inbox', thread.id);
  if (added) noteNewest(thread, m, sentAt);
  if (added) notifyInboxWebhooks(thread, id, m, sentAt, 'echo');
  return { thread, added, id };
}

function validIso(s: string | undefined | null): string | null {
  if (!s) return null;
  const t = Date.parse(s);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

function likeArg(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Condición SQL de la regla de una carpeta (sobre el alias t). */
function ruleSql(rule: FolderRule | null): { sql: string; args: string[] } | null {
  if (!rule) return null;
  const parts: string[] = [];
  const args: string[] = [];
  if (rule.channel) {
    parts.push('t.channel = ?');
    args.push(rule.channel);
  }
  if (rule.kind) {
    parts.push('t.kind = ?');
    args.push(rule.kind);
  }
  if (rule.from) {
    parts.push("(t.title LIKE ? ESCAPE '\\' OR t.handle LIKE ? ESCAPE '\\')");
    args.push(likeArg(rule.from), likeArg(rule.from));
  }
  return parts.length ? { sql: parts.join(' AND '), args } : null;
}

export interface ListOptions {
  view?: InboxView;
  folderId?: string;
  q?: string;
  limit?: number;
  now?: Date;
  /** Cursor de la página anterior (`next`): trae los chats que siguen. */
  cursor?: string | null;
  /**
   * Lo interno del workspace de quien mira (lib/internal-contacts.ts): los chats con alguien interno no entran en
   * "Por responder" ni en "Esperando", tienen su vista y la marca `internal`. Sin esto, nadie es interno.
   */
  internal?: InternalSet;
  /**
   * Solo los chats de una cuenta (uno de los números de WhatsApp de la persona, como la línea elegida en Lines). Sin
   * esto, todas. Con esto, el mismo chat en otro número no se junta en esta fila.
   */
  accountId?: string;
}

/** Columnas que usa una fila de la lista (sin info del contacto, notas ni resumen: no viajan en cada consulta). */
/**
 * Segundos de la nota de voz que es el último mensaje del chat: la fila la muestra con el micrófono ("🎤 0:07"), como
 * WhatsApp Web y Lines. Solo se lee cuando el último es una nota de voz (last_kind), así el resto de la lista no paga.
 */
const LAST_DURATION_SQL = `CASE WHEN t.last_kind = 'voice' THEN (SELECT json_extract(m.meta, '$.duration') FROM inbox_messages m WHERE m.thread_id = t.id AND m.hidden_at IS NULL AND json_valid(m.meta) ORDER BY m.sent_at DESC LIMIT 1) END`;

const LIST_COLS = [
  'id', 'account_id', 'channel', 'kind', 'external_id', 'title', 'handle', 'preview', 'last_message_at', 'last_from_me', 'unread', 'pinned_at', 'favorite_at', 'done_at',
  'archived_at', 'keep_archived', 'snoozed_until', 'woke_at', 'woke_reason', 'follow_up_at', 'muted_until', 'draft', 'avatar_url', 'last_sender', 'last_kind', 'last_status',
  'last_reaction', 'presence', 'presence_who', 'presence_at', 'last_seen_at',
]
  .map((c) => `t.${c}`)
  .join(', ');

/**
 * El resumen de una línea de un hilo de correo (lib/inbox/wa-summary.ts) para la fila de la lista: solo mientras no
 * llegaron correos después (si no, ya no dice lo último). Corto, así la lista que se consulta seguido no pesa.
 */
const LINE_SUMMARY_SQL = "CASE WHEN t.channel = 'gmail' AND t.summary_at IS NOT NULL AND t.summary_at >= COALESCE(t.last_message_at, '') THEN substr(t.summary, 1, 200) END";

const SORT_KEY = inboxSortKey('t');

/** Tope de fijados que entran en la primera página (son pocos: se fijan a mano). */
const MAX_PINNED = 200;
/**
 * Un hilo con una invitación de calendario: algún mensaje guarda un adjunto .ics o text/calendar (lib/gmail.ts lista
 * también la invitación puesta en el cuerpo). Se mira el JSON de meta como texto: los adjuntos son lo único con
 * "type" y nombre de archivo ahí.
 */
/**
 * El resumen de una línea de un hilo de correo: en la lista, el que sigue al día (line_summary); en el chat abierto
 * (getThread lee la fila entera), también uno viejo, marcado `summaryStale`.
 */
function emailSummary(r: ThreadRow): Pick<ThreadDto, 'summary' | 'summaryStale'> {
  if (r.channel !== 'gmail') return {};
  if (r.line_summary) return { summary: r.line_summary };
  if (!r.summary || !r.summary_at) return {};
  return { summary: r.summary.slice(0, 200), ...(r.last_message_at && r.last_message_at > r.summary_at ? { summaryStale: true } : {}) };
}
/** Correos de boletines y listas: alguno recibido trae List-Unsubscribe (guardado como `unsub` en el meta; lib/inbox/unsubscribe-header.ts). */
export const NEWSLETTER_THREAD_SQL = `EXISTS (SELECT 1 FROM inbox_messages nm WHERE nm.thread_id = t.id AND nm.from_me = 0 AND nm.meta IS NOT NULL AND nm.meta LIKE '%"unsub":%')`;

export const CALENDAR_THREAD_SQL = `EXISTS (SELECT 1 FROM inbox_messages cm WHERE cm.thread_id = t.id AND cm.meta IS NOT NULL AND (cm.meta LIKE '%"type":"text/calendar%' OR cm.meta LIKE '%"type":"application/ics%' OR lower(cm.meta) LIKE '%.ics"%'))`;

interface ListCursor {
  k: string;
  id: string;
}

export function encodeListCursor(c: ListCursor): string {
  return Buffer.from(JSON.stringify([c.k, c.id]), 'utf8').toString('base64url');
}

export function decodeListCursor(raw: string | null | undefined): ListCursor | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as unknown;
    if (Array.isArray(v) && typeof v[0] === 'string' && typeof v[1] === 'string' && v[0].length <= 80 && v[1].length <= 80) return { k: v[0], id: v[1] };
  } catch {
    /* cursor roto: primera página */
  }
  return null;
}

export interface ThreadPage {
  threads: ThreadDto[];
  /** Cursor para la página que sigue; null si no hay más. */
  next: string | null;
  /** Cuántos de `threads` son los fijados que van adelante en la primera página (no cuentan para `limit`). */
  pinned: number;
}

/**
 * Chats de una vista o carpeta, fijados primero y después por último
 * mensaje. Con búsqueda, mira en todas las vistas (también Hecho) y en el
 * texto de los mensajes.
 */
export async function listThreads(owner: string, opts: ListOptions = {}): Promise<ThreadDto[]> {
  return (await listThreadsPage(owner, opts)).threads;
}

/**
 * Una página de la lista, con cursor (keyset): los fijados entran todos en la
 * primera; el resto va por (orden, id), así lo que llega mientras se baja no
 * repite ni saltea filas. Cada consulta lee solo su página (índices
 * idx_inbox_threads_list y idx_inbox_threads_unread).
 */
export async function listThreadsPage(owner: string, opts: ListOptions = {}): Promise<ThreadPage> {
  const now = opts.now ?? new Date();
  if (opts.view === 'removed' && !opts.folderId) {
    const { listRemoved } = await import('./removed');
    // Como la lista: menciones con nombre, títulos de lid, nombres y fotos (la vista previa se ve en Sacados).
    return { threads: await withPreviewMentions(owner, await listRemoved(owner, now)), next: null, pinned: 0 };
  }
  const nowS = now.toISOString();
  // Los sacados de Inbox no están en ninguna vista, carpeta ni búsqueda.
  const where: string[] = ['t.removed_at IS NULL'];
  const args: Array<string | number> = [];
  // Un número: va primero, así su argumento queda antes que los de la búsqueda y la vista (el owner_id ya acota).
  if (opts.accountId) {
    where.push('t.account_id = ?');
    args.push(opts.accountId);
  }
  const q = (opts.q ?? '').trim().slice(0, LIMITS.searchQuery);
  const view = opts.view ?? 'inbox';
  const active = '(t.done_at IS NULL AND t.archived_at IS NULL AND (t.snoozed_until IS NULL OR t.snoozed_until <= ?))';
  // Una carpeta sin reglas es un conjunto chico de chats: se buscan por id y se ordenan, en vez de recorrer la bandeja en orden.
  let smallSet = false;
  // Con búsqueda: primero los chats que coinciden por nombre, después los que coinciden por mensajes.
  let rank: SearchRank | null = null;
  if (q) {
    // Nombre, número o vista previa del chat, o algún mensaje (índice de texto completo; sin él, LIKE).
    const parsed = parseSearch(q);
    const text = [...parsed.phrases, ...parsed.terms].join(' ') || q;
    const l = likeArg(text);
    rank = chatNameRank('t.title', 't.handle', text);
    const byName = chatNameHit('t.title', 't.handle', text);
    const hits = await threadIdsMatching(owner, q);
    if (hasFilters(parsed)) {
      // Con filtros (from:, to:, is:unread...) solo los chats con algún mensaje que los cumple, como en Gmail.
      where.push(hits?.length ? `t.id IN (${hits.map(() => '?').join(', ')})` : '0');
      if (hits?.length) args.push(...hits);
    } else if (hits === null) {
      where.push(
        `(${byName.sql} OR t.preview LIKE ? ESCAPE '\\'
          OR EXISTS (SELECT 1 FROM inbox_messages m WHERE m.thread_id = t.id AND (m.body LIKE ? ESCAPE '\\' OR m.subject LIKE ? ESCAPE '\\')))`,
      );
      args.push(...byName.args, l, l, l);
    } else {
      where.push(`(${byName.sql} OR t.preview LIKE ? ESCAPE '\\'${hits.length ? ` OR t.id IN (${hits.map(() => '?').join(', ')})` : ''})`);
      args.push(...byName.args, l, ...hits);
    }
  }
  if (opts.folderId) {
    const folder = await getFolderRow(owner, opts.folderId);
    // La carpeta muestra también lo de sus subcarpetas (como sus no leídos).
    const all = (await getDb().prepare('SELECT * FROM inbox_folders WHERE owner_id = ?').all(owner)) as unknown as FolderRow[];
    const tree = all.map((f) => ({ id: f.id, parentId: f.parent_id, position: f.position }));
    const ids = [folder.id, ...descendantIds(tree, folder.id)];
    const rules = all.filter((f) => ids.includes(f.id)).map((f) => ruleSql(parseRuleText(f.rule))).filter((r): r is NonNullable<typeof r> => r !== null);
    where.push(
      `(t.id IN (SELECT thread_id FROM inbox_thread_folders WHERE folder_id IN (${ids.map(() => '?').join(', ')}))${rules.map((r) => ` OR (${r.sql})`).join('')})`,
    );
    args.push(...ids, ...rules.flatMap((r) => r.args));
    smallSet = rules.length === 0;
    if (!q) {
      // Una etiqueta por IA que saltea la bandeja muestra también lo que archivó (como una etiqueta de Gmail): sin
      // esto, lo que se archivó solo no se vería en ningún lado salvo Archivados.
      const skipping = all.filter((f) => ids.includes(f.id) && parseFolderAiText(f.ai)?.skipInbox).map((f) => f.id);
      if (skipping.length) {
        where.push(
          `(${active} OR ((t.snoozed_until IS NULL OR t.snoozed_until <= ?) AND t.id IN (SELECT thread_id FROM inbox_thread_folders WHERE folder_id IN (${skipping.map(() => '?').join(', ')}))))`,
        );
        args.push(nowS, nowS, ...skipping);
      } else {
        where.push(active);
        args.push(nowS);
      }
    }
  } else if (!q) {
    // "Por responder" y "Esperando" son de clientes: lo interno no espera respuesta (lib/internal-contacts.ts).
    const notInternal = () => {
      if (!opts.internal?.handles.size && !opts.internal?.domains.length) return;
      const sql = internalThreadSql(opts.internal);
      where.push(`NOT ${sql.sql}`);
      args.push(...sql.args);
    };
    switch (view) {
      case 'inbox':
        where.push(active);
        args.push(nowS);
        break;
      case 'unread':
        where.push(active, 't.unread > 0');
        args.push(nowS);
        break;
      case 'reply':
        // Un boletín no espera respuesta: va en Boletines, no acá.
        where.push(active, 't.last_from_me = 0', "t.kind <> 'group'", 't.last_message_at IS NOT NULL', `NOT ${NEWSLETTER_THREAD_SQL}`);
        args.push(nowS);
        notInternal();
        break;
      case 'waiting':
        where.push(active, 't.last_from_me = 1', 't.last_outbound_at < ?');
        args.push(nowS, new Date(now.getTime() - WAITING_AFTER_MS).toISOString());
        notInternal();
        break;
      // Los chats 1:1 y correos con alguien interno (del equipo o de la empresa).
      case 'internal': {
        const sql = internalThreadSql(opts.internal ?? EMPTY_INTERNAL_SET);
        where.push(active, sql.sql);
        args.push(nowS, ...sql.args);
        break;
      }
      case 'whatsapp':
        where.push(active, "t.channel = 'whatsapp'");
        args.push(nowS);
        break;
      case 'email':
        where.push(active, "t.channel = 'gmail'");
        args.push(nowS);
        break;
      case 'groups':
        where.push(active, "t.kind = 'group'");
        args.push(nowS);
        break;
      case 'pinned':
        where.push('t.pinned_at IS NOT NULL', 't.archived_at IS NULL');
        break;
      // Favoritos, como la lista de WhatsApp: los chats marcados que están en la bandeja.
      case 'favorites':
        where.push(active, 't.favorite_at IS NOT NULL');
        args.push(nowS);
        break;
      // División VIP (como el split de Superhuman): los chats 1:1 y correos de las personas VIP, en cualquier cuenta.
      case 'vip':
        where.push(active, `t.kind <> 'group'`, `t.handle <> ''`, 'EXISTS (SELECT 1 FROM inbox_vips v WHERE v.owner_id = t.owner_id AND v.handle = lower(t.handle))');
        args.push(nowS);
        break;
      // División Calendario (como la de Superhuman): los correos con una invitación (un adjunto .ics o text/calendar).
      case 'calendar':
        where.push(active, "t.channel = 'gmail'", CALENDAR_THREAD_SQL);
        args.push(nowS);
        break;
      // Boletines (como el split de newsletters de Superhuman): los correos de listas, con la baja y el bloqueo a mano.
      case 'newsletters':
        where.push(active, "t.channel = 'gmail'", NEWSLETTER_THREAD_SQL);
        args.push(nowS);
        break;
      case 'snoozed':
        where.push('t.snoozed_until > ?');
        args.push(nowS);
        break;
      case 'scheduled':
        where.push("EXISTS (SELECT 1 FROM inbox_scheduled s WHERE s.thread_id = t.id AND s.status IN ('pending','failed','missed'))");
        break;
      // Borradores (como los de Superhuman y Gmail): los chats con algo escrito sin mandar, también archivados o
      // pospuestos. Incluye los que dejó la IA (lib/inbox/auto-drafts.ts).
      case 'drafts':
        where.push("TRIM(t.draft) <> ''");
        break;
      // Enviados (como los de Superhuman y Gmail): los chats donde escribiste, de cualquier canal, también archivados o
      // pospuestos, por tu último mensaje.
      case 'sent':
        where.push('t.last_outbound_at IS NOT NULL');
        break;
      case 'nofolder': {
        // Lo de la bandeja que no está en ninguna carpeta: ni puesto a mano (clave primaria thread_id, folder_id de
        // inbox_thread_folders) ni por la regla de alguna. Mismo filtro que los contadores (matchesRuleSql).
        where.push(active, 'NOT EXISTS (SELECT 1 FROM inbox_thread_folders tf JOIN inbox_folders fo ON fo.id = tf.folder_id WHERE tf.thread_id = t.id)');
        args.push(nowS);
        for (const r of await folderRules(owner)) {
          where.push(`NOT COALESCE((${r.sql}), 0)`);
          args.push(...r.args);
        }
        break;
      }
      // "Hecho" y "Archivado" son una sola cosa para quien usa Inbox: la vista Archivados muestra los dos.
      case 'done':
      case 'archived':
        where.push('(t.archived_at IS NOT NULL OR t.done_at IS NOT NULL)');
        break;
      // "Chats bloqueados": todos los que la persona bloqueó, en cualquier estado (abajo). La ruta pide el PIN antes.
      case 'locked':
        break;
    }
  }
  // Los chats bloqueados de la persona van solo en su vista, también al buscar y en las carpetas (lib/chat-lock.ts).
  {
    const { lockedSql } = await import('../chat-lock');
    const lk = lockedSql('inbox', owner, 't', view === 'locked' && !opts.folderId);
    where.push(lk.sql);
    args.push(...lk.args);
  }
  // Orden: una sola clave más el id (desempate estable para el cursor). Los fijados van aparte, primero.
  const plain = !q && !opts.folderId;
  // Buscando, los fijados no van adelante (uno que coincide solo por mensajes no tapa a uno que coincide por nombre)
  // y la clave es rango + actividad: el cursor sigue sirviendo y lo que coincide por nombre entra en la primera página.
  const mode: { key: string; dir: 'ASC' | 'DESC'; pinnedFirst: boolean } =
    rank
      ? { key: `(${rank.sql} || ${SORT_KEY})`, dir: 'DESC', pinnedFirst: false }
      : plain && view === 'snoozed'
      ? { key: 't.snoozed_until', dir: 'ASC', pinnedFirst: false }
      : plain && view === 'sent'
      ? { key: 't.last_outbound_at', dir: 'DESC', pinnedFirst: false }
      : plain && (view === 'done' || view === 'archived')
          ? { key: SORT_KEY, dir: 'DESC', pinnedFirst: false }
          : // Los chats sin mensajes (los que trae el historial de WhatsApp antes que sus mensajes) van al final.
            { key: SORT_KEY, dir: 'DESC', pinnedFirst: true };
  const limit = Math.min(Math.max(opts.limit ?? 300, 1), 1000);
  const cursor = decodeListCursor(opts.cursor);
  // `+` saca al índice del orden: el motor filtra por los ids de la carpeta y ordena ese conjunto.
  const ownerSql = smallSet ? '+t.owner_id = ?' : 't.owner_id = ?';
  // La clave de búsqueda lleva parámetros: se calcula una vez en el SELECT y el filtro y el orden usan su alias.
  const keyRef = rank ? 'sort_key' : mode.key;
  const keyArgs = rank?.args ?? [];
  const orderSql = `${smallSet ? '+' : ''}${keyRef} ${mode.dir}, t.id ${mode.dir}`;
  const select = `SELECT ${LIST_COLS}, ${mode.key} AS sort_key,
         (SELECT group_concat(folder_id) FROM inbox_thread_folders f WHERE f.thread_id = t.id) AS folder_ids,
         (SELECT COUNT(*) FROM inbox_scheduled s WHERE s.thread_id = t.id AND s.status IN ('pending','failed','missed')) AS scheduled_count,
         CASE WHEN t.last_kind IN ('image', 'video') THEN (SELECT m.id FROM inbox_messages m WHERE m.thread_id = t.id AND m.hidden_at IS NULL ORDER BY m.sent_at DESC LIMIT 1) END AS last_media_id,
         ${LAST_DURATION_SQL} AS last_duration,
         CASE WHEN t.channel = 'whatsapp' AND t.kind != 'group' THEN (SELECT a.read_receipts FROM inbox_accounts a WHERE a.id = t.account_id) END AS account_receipts,
         CASE WHEN t.kind <> 'group' AND t.handle <> '' THEN EXISTS (SELECT 1 FROM inbox_vips v WHERE v.owner_id = t.owner_id AND v.handle = lower(t.handle)) END AS vip_hit,
         ${LINE_SUMMARY_SQL} AS line_summary
       FROM inbox_threads t`;
  type Row = ThreadRow & { folder_ids: string | null; scheduled_count: number; sort_key: string | null };
  const db = getDb();
  const base = [ownerSql, ...where];
  // Los fijados son pocos: se leen por su índice (sin él, el motor recorre la bandeja entera buscándolos).
  const pinned =
    mode.pinnedFirst && !cursor
      ? ((await db
          .prepare(
            `${select} INDEXED BY idx_inbox_threads_pinned WHERE ${['t.owner_id = ?', ...where, 't.pinned_at IS NOT NULL'].join(' AND ')} ORDER BY ${mode.key} ${mode.dir}, t.id ${mode.dir} LIMIT ${MAX_PINNED}`,
          )
          .all(owner, ...args)) as unknown as Row[])
      : [];
  const rest = [...base];
  const restArgs: Array<string | number> = [owner, ...args];
  if (mode.pinnedFirst) rest.push('t.pinned_at IS NULL');
  if (cursor) {
    // (clave, id) después del cursor. El primer término deja que el índice arranque en la clave.
    const op = mode.dir === 'DESC' ? '<' : '>';
    rest.push(`${keyRef} ${op}= ?`, `(${keyRef} ${op} ? OR t.id ${op} ?)`);
    restArgs.push(cursor.k, cursor.k, cursor.id);
  }
  const rows = (await db.prepare(`${select} WHERE ${rest.join(' AND ')} ORDER BY ${orderSql} LIMIT ${limit + 1}`).all(...keyArgs, ...restArgs)) as unknown as Row[];
  const more = rows.length > limit;
  const page = more ? rows.slice(0, limit) : rows;
  const last = page[page.length - 1];
  // El mismo chat en varias cuentas de WhatsApp: una sola fila (la primera en este orden entre las que cumplen la
  // vista), con los no leídos de todas. Si la que encabeza quedó en una página anterior, esta no se repite.
  let shown = [...pinned, ...page];
  // Con un número elegido cada fila es la de ese número: no se juntan los de los otros (ni sus no leídos).
  const sameChat = opts.accountId ? (new Map() as Awaited<ReturnType<typeof inboxSiblingsByKey>>) : await inboxSiblingsByKey(owner, shown, rank ? SORT_KEY : mode.key, rank);
  // Con búsqueda cada fila dice si coincide por nombre, para que la lista separe "Chats" de "Mensajes".
  const internal = opts.internal;
  const dtoOf = (r: Row): ThreadDto => {
    const dto = rank ? { ...threadDto(r, now), nameHit: isNameHit(r.sort_key) } : threadDto(r, now);
    if (internal && r.kind !== 'group' && isInternalHandle(internal, r.handle || r.external_id)) dto.internal = true;
    // Enviados: la hora de la fila es la de tu último mensaje (la clave del orden).
    if (plain && view === 'sent') dto.lastOutboundAt = r.sort_key;
    return dto;
  };
  const multi = [...sameChat.values()].filter((list) => list.length > 1);
  if (multi.length) {
    const ids = multi.flat().map((x) => x.id);
    const matching = new Set(
      ((await db.prepare(`SELECT t.id FROM inbox_threads t WHERE t.owner_id = ? AND ${where.join(' AND ')} AND t.id IN (${ids.map(() => '?').join(',')})`).all(owner, ...args, ...ids)) as Array<{
        id: string;
      }>).map((r) => r.id),
    );
    const asc = mode.dir === 'ASC';
    type Sib = (typeof multi)[number][number];
    const before = (a: Sib, b: Sib) => {
      if (mode.pinnedFirst && Boolean(a.pinned_at) !== Boolean(b.pinned_at)) return Boolean(a.pinned_at);
      const ak = (a.rank ?? '') + (a.sort_key ?? '');
      const bk = (b.rank ?? '') + (b.sort_key ?? '');
      if (ak !== bk) return asc ? ak < bk : ak > bk;
      return asc ? a.id < b.id : a.id > b.id;
    };
    const leads = new Map<string, string>();
    for (const list of multi) {
      const lead = firstBy(
        list.filter((x) => matching.has(x.id)),
        before,
      );
      if (lead) leads.set(lead.key, lead.id);
    }
    const pinnedIds = new Set(pinned.map((r) => r.id));
    shown = collapseSameChats(
      shown.map((r) => ({ ...r, key: threadKey(r) })),
      leads,
    );
    const threads = await withPreviewMentions(
      owner,
      shown.map((r) => {
        const dto = dtoOf(r);
        const lines = inboxLineRefs(sameChat.get(threadKey(r)));
        return lines.length ? { ...dto, lines, unread: mergedUnread(r.kind, lines) } : dto;
      }),
    );
    return {
      threads,
      next: more && last && last.sort_key != null ? encodeListCursor({ k: String(last.sort_key), id: last.id }) : null,
      pinned: shown.filter((r) => pinnedIds.has(r.id)).length,
    };
  }
  return {
    threads: await withPreviewMentions(owner, shown.map(dtoOf)),
    next: more && last && last.sort_key != null ? encodeListCursor({ k: String(last.sort_key), id: last.id }) : null,
    pinned: pinned.length,
  };
}

/**
 * Condición SQL (alias t): el chat 1:1 o el correo es con alguien interno. El handle de WhatsApp son los dígitos
 * del teléfono y el de un correo la dirección: se compara en minúsculas.
 */
export function internalThreadSql(set: InternalSet): { sql: string; args: string[] } {
  // Un chat 1:1 que todavía es el lid no tiene handle: va su id ("<lid>@lid"), que internalHandleSql también trae.
  const h = internalHandleSql(set, "(CASE WHEN t.handle <> '' THEN lower(t.handle) ELSE t.external_id END)");
  return { sql: `(t.kind <> 'group' AND ${h.sql})`, args: h.args };
}

/** La marca `internal` de un chat 1:1 o correo con alguien interno (lib/internal-contacts.ts). */
export function markInternalThread(dto: ThreadDto, set: InternalSet): ThreadDto {
  if (dto.kind !== 'group' && dto.handle && isInternalHandle(set, dto.handle)) dto.internal = true;
  return dto;
}

/** Chat 1:1 de WhatsApp guardado por lid (sin teléfono a la vista). */
function lidThread(r: Pick<ThreadRow, 'channel' | 'kind' | 'external_id'>): boolean {
  return r.channel === 'whatsapp' && r.kind === 'dm' && /@lid$/i.test(r.external_id);
}

/** El lid (dígitos) de cada chat por lid armado acá: no viaja a la pantalla, solo lo usa withLidTitles. */
const LID_OF = new WeakMap<ThreadDto, string>();

export function threadDto(
  r: ThreadRow & { folder_ids?: string | null; scheduled_count?: number; last_media_id?: string | null; last_duration?: number | null; account_receipts?: string | null },
  now = new Date(),
): ThreadDto {
  const snoozed = r.snoozed_until && r.snoozed_until > now.toISOString() ? r.snoozed_until : null;
  const dto: ThreadDto = {
    id: r.id,
    accountId: r.account_id,
    channel: r.channel,
    kind: r.kind,
    // Un grupo sin asunto todavía queda vacío (la pantalla muestra "Grupo"), nunca el id crudo. Un chat por lid
    // ("…@lid", el id anónimo de WhatsApp) nunca muestra sus dígitos como si fueran un teléfono: withLidTitles le
    // pone el nombre de la libreta o "Contacto de WhatsApp".
    title: lidThread(r) ? (/^\+?\d+$/.test(r.title) ? '' : r.title) : r.title || r.handle || (r.kind === 'group' ? '' : r.external_id.replace(/@.*/, '')),
    handle: lidThread(r) ? '' : r.handle,
    preview: r.preview,
    lastMessageAt: r.last_message_at,
    lastFromMe: r.last_from_me === 1,
    unread: Number(r.unread),
    pinned: !!r.pinned_at,
    ...(r.favorite_at ? { favorite: true } : {}),
    ...(r.vip_hit ? { vip: true } : {}),
    ...emailSummary(r),
    ...(r.blocked_hit ? { blocked: true } : {}),
    done: !!r.done_at,
    archived: !!r.archived_at,
    keepArchived: r.keep_archived === 1,
    snoozedUntil: snoozed,
    woke: r.woke_at && (r.woke_reason === 'snooze' || r.woke_reason === 'followup') ? r.woke_reason : '',
    wokeAt: r.woke_at && (r.woke_reason === 'snooze' || r.woke_reason === 'followup') ? r.woke_at : null,
    followUpAt: r.follow_up_at,
    mutedUntil: r.muted_until && r.muted_until > now.toISOString() ? r.muted_until : null,
    draft: r.draft,
    folderIds: r.folder_ids ? String(r.folder_ids).split(',') : [],
    scheduledCount: Number(r.scheduled_count ?? 0),
    avatar: r.avatar_url ? `/api/inbox/avatar/${r.id}?v=${avatarVersion(r.avatar_url)}` : '',
    lastSender: r.last_sender ?? '',
    lastKind: r.last_kind ?? '',
    ...(r.channel === 'whatsapp' ? lastReactionField(r.last_reaction, r.last_message_at, r.kind === 'group') : {}),
    lastStatus: r.last_status ?? '',
    // 1:1 con las confirmaciones de lectura apagadas en el teléfono: solo cambia la explicación de las tildes
    // azules (el estado sigue siendo el real; lib/wa-privacy.ts).
    ...(r.channel === 'whatsapp' && readHiddenInWhatsapp(r.account_receipts, r.kind === 'group') ? { readHidden: true } : {}),
    presence: presenceOf(r, now),
    presenceWho: r.presence_who ?? '',
    lastSeenAt: r.last_seen_at ?? null,
    lastMediaId: r.last_media_id ?? null,
    ...(Number(r.last_duration) > 0 ? { lastDuration: Math.round(Number(r.last_duration)) } : {}),
    ...(r.history_gap_at ? { historyGap: true } : {}),
    ...(r.kind === 'group' && r.left_at ? { leftAt: r.left_at } : {}),
  };
  if (lidThread(r)) LID_OF.set(dto, r.external_id.slice(0, r.external_id.indexOf('@')));
  return dto;
}

/**
 * `internal`: marca el chat si es con alguien interno (también si todavía es el lid). Puede llegar como promesa: abrir
 * un chat lo arma a la vez que lee el chat (una ida a la base menos en el camino).
 */
export async function getThread(owner: string, id: string, internal?: InternalSet | Promise<InternalSet>): Promise<ThreadDto> {
  const r = (await getDb()
    .prepare(
      `SELECT t.*,
         (SELECT group_concat(folder_id) FROM inbox_thread_folders f WHERE f.thread_id = t.id) AS folder_ids,
         (SELECT COUNT(*) FROM inbox_scheduled s WHERE s.thread_id = t.id AND s.status IN ('pending','failed','missed')) AS scheduled_count,
         CASE WHEN t.last_kind IN ('image', 'video') THEN (SELECT m.id FROM inbox_messages m WHERE m.thread_id = t.id AND m.hidden_at IS NULL ORDER BY m.sent_at DESC LIMIT 1) END AS last_media_id,
         ${LAST_DURATION_SQL} AS last_duration,
         CASE WHEN t.channel = 'whatsapp' AND t.kind != 'group' THEN (SELECT a.read_receipts FROM inbox_accounts a WHERE a.id = t.account_id) END AS account_receipts,
         CASE WHEN t.kind <> 'group' AND t.handle <> '' THEN EXISTS (SELECT 1 FROM inbox_vips v WHERE v.owner_id = t.owner_id AND v.handle = lower(t.handle)) END AS vip_hit,
         CASE WHEN t.channel = 'gmail' AND t.handle <> '' THEN EXISTS (SELECT 1 FROM inbox_blocked_senders b WHERE b.owner_id = t.owner_id AND b.handle = lower(t.handle)) END AS blocked_hit
       FROM inbox_threads t WHERE t.id = ? AND t.owner_id = ? AND t.removed_at IS NULL`,
    )
    .get(id, owner)) as (ThreadRow & { folder_ids: string | null; scheduled_count: number }) | undefined;
  if (!r) throw new InboxError('not_found', 404);
  const dto = (await withPreviewMentions(owner, [threadDto(r)]))[0];
  const set = await internal;
  if (set && dto.kind !== 'group' && isInternalHandle(set, r.handle || r.external_id)) dto.internal = true;
  return dto;
}

/**
 * La vista previa de los chats de WhatsApp con "@Nombre" en lugar de
 * "@<dígitos>" (teléfono o lid), con la libreta de la cuenta.
 */
async function withPreviewMentions(owner: string, threads: ThreadDto[]): Promise<ThreadDto[]> {
  // Cada una toca un campo distinto (quién escribe, título, foto, "@"): van juntas, no una detrás de otra.
  await Promise.all([
    withPresenceNames(threads).catch(() => null),
    withLidTitles(owner, threads).catch(() => null),
    withContactPictures(threads).catch(() => null),
    withUnreadMentions(threads).catch(() => null),
  ]);
  const items = threads.map((t) => ({ accountId: t.channel === 'whatsapp' && t.preview.includes('@') ? t.accountId : '', text: t.preview }));
  if (!items.some((i) => i.accountId)) return threads;
  const { mentionSelf, resolveTextMentions, someoneWord } = await import('../wa-contacts');
  const texts = await resolveTextMentions('inbox', items, { someone: () => someoneWord(owner), self: mentionSelf('inbox', owner), phoneNames: (await import('../wa-lid-members')).inboxPhoneNames(owner) }).catch(() =>
    items.map((i) => i.text),
  );
  threads.forEach((t, i) => (t.preview = texts[i]));
  return threads;
}

/** El "@" de WhatsApp en la lista: grupos con un no leído que te menciona o responde a un mensaje tuyo. */
async function withUnreadMentions(threads: ThreadDto[]): Promise<void> {
  const groups = threads.filter((t) => t.channel === 'whatsapp' && t.kind === 'group' && t.unread > 0);
  if (!groups.length) return;
  const { unreadMentionChats } = await import('../wa-unread-mentions');
  const hit = await unreadMentionChats('inbox', groups.map((t) => ({ id: t.id, accountId: t.accountId, unread: t.unread })));
  for (const t of groups) if (hit.has(t.id)) t.mentioned = true;
}

/**
 * Chats 1:1 guardados por lid y sin nombre: el de la libreta de la cuenta (por lid) o, si no se conoce,
 * "Contacto de WhatsApp" en el idioma de la persona. Solo los de la página sin título: una consulta por cuenta.
 */
async function withLidTitles(owner: string, threads: ThreadDto[]): Promise<void> {
  const list = threads.filter((t) => !t.title && LID_OF.has(t));
  if (!list.length) return;
  const { displayName, lookupContacts } = await import('../wa-contacts');
  const byAccount = new Map<string, ThreadDto[]>();
  for (const t of list) byAccount.set(t.accountId, [...(byAccount.get(t.accountId) ?? []), t]);
  let fallback: string | null = null;
  for (const [accountId, rows] of byAccount) {
    const book = await lookupContacts({ app: 'inbox', accountId }, rows.map((t) => LID_OF.get(t)!)).catch(() => new Map());
    for (const t of rows) {
      const name = displayName(book.get(LID_OF.get(t)!));
      t.title = name || (fallback ??= await import('../groups').then((g) => g.lidChatName(owner)).catch(() => 'WhatsApp contact'));
    }
  }
}

/**
 * La foto de un chat 1:1 de WhatsApp: la guardada de la persona en la libreta (lib/wa-contact-pictures.ts,
 * copia nuestra que no vence) y, si no hay, la del chat (/api/inbox/avatar). Una consulta por cuenta.
 */
export async function withContactPictures(threads: ThreadDto[]): Promise<void> {
  const dms = threads.filter((t) => t.channel === 'whatsapp' && t.kind === 'dm' && /^\d{5,20}$/.test(t.handle));
  if (!dms.length) return;
  const { contactPictures, dmAvatar } = await import('../wa-contact-pictures');
  const byAccount = new Map<string, ThreadDto[]>();
  for (const t of dms) byAccount.set(t.accountId, [...(byAccount.get(t.accountId) ?? []), t]);
  for (const [accountId, list] of byAccount) {
    const pics = await contactPictures({ app: 'inbox', accountId }, list.map((t) => t.handle));
    for (const t of list) t.avatar = dmAvatar(pics.get(t.handle), t.avatar);
  }
}

/**
 * Quién escribe o graba en un grupo, como WhatsApp ("Andrés está escribiendo…"): el nombre de la
 * libreta de la cuenta, por teléfono o por lid ("<dígitos>@lid"). Sin nombre queda vacío y la pantalla
 * muestra el teléfono si lo hay. Solo los grupos con alguien escribiendo ahora (pocos): una consulta por cuenta.
 */
async function withPresenceNames(threads: ThreadDto[]): Promise<void> {
  const key = (who: string) => who.replace(/@lid$/, '');
  const live = threads.filter((t) => t.kind === 'group' && (t.presence === 'typing' || t.presence === 'recording') && /^\d{5,20}$/.test(key(t.presenceWho)));
  if (!live.length) return;
  const { displayName, lookupContacts } = await import('../wa-contacts');
  const byAccount = new Map<string, ThreadDto[]>();
  for (const t of live) byAccount.set(t.accountId, [...(byAccount.get(t.accountId) ?? []), t]);
  for (const [accountId, list] of byAccount) {
    const rows = await lookupContacts({ app: 'inbox', accountId }, list.map((t) => key(t.presenceWho)));
    for (const t of list) {
      const r = rows.get(key(t.presenceWho));
      t.presenceName = displayName(r);
      // Un lid que la libreta conoce con teléfono: la pantalla muestra ese teléfono si no hay nombre.
      if (!t.presenceName && r?.phone && t.presenceWho.endsWith('@lid')) t.presenceWho = r.phone;
    }
  }
}

interface MessageRow {
  id: string;
  thread_id?: string;
  external_id?: string | null;
  from_me: number;
  sender_name: string;
  sender_handle: string;
  subject: string;
  body: string;
  email_to: string;
  email_cc?: string | null;
  media_type: string;
  media_name: string;
  media_ref: string;
  status: string;
  edited: number;
  edited_at?: string | null;
  edit_history?: string | null;
  revoked_at: string | null;
  sent_at: string;
  reply_to?: string;
  meta?: string;
  reactions?: string;
  forwarded?: number;
  starred_at?: string | null;
  pinned_at?: string | null;
  pinned_until?: string | null;
}

/** Meta para el navegador: la imagen grande del link va por la ruta del mensaje, sin la clave ni los bytes. */
function publicMeta(meta: WaMessageMeta | null, id: string): WaMessageMeta | null {
  // Adjuntos de un correo: a la pantalla, sin la parte del mensaje de Gmail (eso queda en el servidor).
  if (Array.isArray(meta?.attachments)) {
    meta = { ...meta, attachments: meta.attachments.map((a) => ({ name: String(a.name ?? ''), type: String(a.type ?? ''), size: Number(a.size) || 0 })) };
  }
  // La baja de una lista: la forma y si ya se pidió (el link solo si lo abre el navegador; lib/inbox/unsubscribe.ts).
  if (meta?.unsub) {
    const { unsub, ...rest } = meta;
    const pub = publicUnsub(unsub as unknown as UnsubInfo);
    meta = pub ? { ...rest, unsub: pub } : rest;
  }
  if (!meta?.link) return meta;
  return { ...meta, link: publicLink(meta.link, `/api/inbox/media/${id}?link=1`) };
}

function parseJson<T>(raw: string | undefined | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function messageDto(r: MessageRow, reply: MessageQuote | null = null): MessageDto {
  const reactions = parseJson<MessageReaction[]>(r.reactions);
  return {
    reply,
    reactions: Array.isArray(reactions) ? reactions.filter((x) => x && typeof x.emoji === 'string' && x.emoji) : [],
    forwarded: r.forwarded === 1,
    starred: !!r.starred_at,
    // Un pin vencido (24 horas, 7 o 30 días, como WhatsApp) ya no está fijado.
    ...(pinActive(r.pinned_at, r.pinned_until) ? { pinnedAt: r.pinned_at as string, ...(r.pinned_until ? { pinnedUntil: r.pinned_until } : {}) } : {}),
    meta: publicMeta(parseJson<WaMessageMeta>(r.meta), r.id),
    id: r.id,
    fromMe: r.from_me === 1,
    senderName: r.sender_name,
    senderHandle: r.sender_handle,
    subject: r.subject,
    body: r.body,
    emailTo: r.email_to,
    emailCc: r.email_cc ?? '',
    mediaType: r.media_type,
    mediaName: r.media_name,
    hasMedia: !!r.media_ref,
    status: r.status,
    edited: r.edited === 1,
    ...(r.edited === 1 && r.edited_at ? { editedAt: r.edited_at } : {}),
    ...(r.edited === 1 && r.edit_history ? { editHistory: parseEditHistory(r.edit_history) } : {}),
    revoked: !!r.revoked_at,
    sentAt: r.sent_at,
  };
}

/** Cursor de una página de mensajes: "<sent_at>~<rowid>" del más viejo que se tiene. */
function messageCursor(r: { sent_at: string; rid?: number | null } | undefined): string | null {
  return r && r.rid != null ? `${r.sent_at}~${r.rid}` : null;
}

export interface MessagePage {
  messages: MessageDto[];
  more: boolean;
  /** Para pedir la página anterior (?before=): el mensaje más viejo de esta. */
  cursor: string | null;
}

/**
 * Los últimos `limit` mensajes (o los anteriores a `before`), en orden
 * cronológico. `before` es el cursor de la página anterior ("<sent_at>~<rowid>":
 * varios mensajes en el mismo segundo no se saltean ni se repiten); también
 * acepta una fecha sola. Lo nuevo que llega mientras se sube no mueve las páginas.
 */
export async function listMessages(
  owner: string,
  threadId: string,
  opts: { before?: string; limit?: number; around?: string; /** false: solo este chat, aunque esté en otras cuentas. */ merge?: boolean } = {},
): Promise<MessagePage> {
  // El mismo chat en otras cuentas de WhatsApp (lib/inbox/same-chat.ts): la conversación junta los mensajes de todas.
  // Viene en la misma consulta que el chat.
  const all = await threadWithSiblings<ThreadRow>(owner, threadId);
  const thread = all.find((x) => x.id === threadId);
  if (!thread) throw new InboxError('not_found', 404);
  const siblings = opts.merge === false ? [] : all;
  const ids = siblings.length > 1 ? [threadId, ...siblings.map((x) => x.id).filter((x) => x !== threadId)] : [threadId];
  const page = await messagePage(owner, ids, opts);
  // Correos recibidos con HTML: la pantalla los muestra en un marco aislado (lib/inbox/email-html.ts).
  // Lo que se le suma a la página va junto: cada paso toca un campo distinto de los mensajes.
  if (thread.channel === 'gmail' && page.messages.length) {
    const [{ messagesWithHtml }, { receiptsFor }] = await Promise.all([import('./email-html'), import('./read-receipts')]);
    // Los míos solo si el HTML es nuestro (un correo con imágenes, ownHtml); los de Enviados de Gmail se ven en texto.
    // Los que mandé con confirmación de lectura: si se abrieron y cuándo (lib/inbox/read-receipts.ts).
    const [withHtml, receipts] = await Promise.all([
      messagesWithHtml(owner, page.messages.filter((m) => !m.fromMe || m.meta?.ownHtml).map((m) => m.id)).catch(() => new Set<string>()),
      receiptsFor(owner, page.messages.filter((m) => m.fromMe).map((m) => m.id)).catch(() => new Map()),
    ]);
    for (const m of page.messages) if (withHtml.has(m.id)) m.hasHtml = true;
    for (const m of page.messages) {
      const r = receipts.get(m.id);
      if (r) m.receipt = r;
    }
  }
  if (thread.channel === 'whatsapp') {
    const accountOf = new Map(siblings.map((x) => [x.id, x.account_id]));
    const { withCardPictures } = await import('../wa-contact-pictures');
    const jobs: Array<Promise<unknown>> = [];
    for (const accountId of new Set([thread.account_id, ...accountOf.values()])) {
      const own = ids.length > 1 ? page.messages.filter((m) => (accountOf.get(m.threadId ?? threadId) ?? thread.account_id) === accountId) : page.messages;
      if (!own.length) continue;
      jobs.push(withMentionNames(accountId, own).catch(() => null));
      // Tarjetas de contacto: la foto de cada persona, si está guardada.
      jobs.push(withCardPictures({ app: 'inbox', accountId }, own.map((m) => m.meta?.contacts)).catch(() => null));
    }
    // Encuestas: los votos en vivo y si la cuenta vota desde acá (lib/inbox/wa-polls.ts). Solo si la página trae alguna.
    // También quién va a cada evento (meta.waEvent, lib/wa-event-rsvps.ts), que se guarda como los votos.
    if (page.messages.some((m) => m.meta?.poll || m.meta?.waEvent)) {
      jobs.push(
        import('./wa-polls')
          .then(({ withInboxPolls }) => withInboxPolls(owner, page.messages, (m) => accountOf.get(m.threadId ?? threadId) ?? thread.account_id))
          .catch(() => null),
      );
    }
    await Promise.all(jobs);
  }
  return page;
}

/** Mensajes fijados del chat (como en WhatsApp, hasta 3), el más nuevo primero. */
export async function listPinnedMessages(owner: string, threadId: string): Promise<MessageDto[]> {
  // Por el índice de los fijados (20261208_2343_inbox_messages_pinned): sin él, SQLite elegía el de la persona
  // (owner_id) y recorría todos sus mensajes en cada apertura de un chat de WhatsApp.
  const rows = (await getDb()
    .prepare(
      `SELECT * FROM inbox_messages INDEXED BY idx_inbox_messages_pinned WHERE thread_id = ? AND owner_id = ? AND ${pinActiveSql()} AND hidden_at IS NULL AND revoked_at IS NULL ORDER BY pinned_at DESC LIMIT 3`,
    )
    .all(threadId, owner, new Date().toISOString())) as MessageRow[];
  return rows.map((r) => messageDto(r));
}

/**
 * Cada mensaje con "@<dígitos>" lleva a quién menciona (nombre y teléfono,
 * de la libreta de la cuenta): la pantalla lo muestra como "@Nombre".
 */
async function withMentionNames(accountId: string, messages: MessageDto[]): Promise<void> {
  const { inboxMentions } = await import('./wa-names');
  // También el texto citado de una respuesta (con la lista de mencionados del mensaje citado, si está en la página).
  const byId = new Map(messages.map((m) => [m.id, m]));
  const quoteOf = (m: MessageDto) => (m.reply?.body.includes('@') ? { body: m.reply.body, meta: { mentions: byId.get(m.reply.id)?.meta?.mentions } } : null);
  const quotes = messages.map(quoteOf).filter((q): q is NonNullable<typeof q> => !!q);
  const map = await inboxMentions(accountId, [...messages, ...quotes]);
  if (!Object.keys(map).length) return;
  const { ownMentions } = await import('../wa-mentions');
  for (const m of messages) {
    if (m.body.includes('@')) {
      const own: MentionNames = ownMentions(map, { body: m.body, mentions: m.meta?.mentions });
      if (Object.keys(own).length) m.mentionNames = own;
    }
    const q = quoteOf(m);
    if (q && m.reply) {
      const own: MentionNames = ownMentions(map, { body: q.body, mentions: q.meta.mentions });
      if (Object.keys(own).length) m.reply = { ...m.reply, mentionNames: own };
    }
  }
}

/**
 * Los mensajes de uno o más chats (el mismo en varias cuentas), siempre por el índice de cada chat
 * (idx_inbox_messages_thread: thread_id, sent_at). Sin forzarlo, SQLite elegía el de la persona
 * (idx_inbox_messages_owner_sent) y recorría todos sus mensajes por fecha hasta juntar la página: en un chat quieto
 * de alguien con mucho movimiento eran cientos de miles de filas. Con varios chats, la página de cada uno y
 * después la de todos (el mismo resultado que ordenar todo junto).
 */
function threadMessagesSql(ids: string[], cols: string, where: string, order: string, limit: number, opts: { offset?: number } = {}): { sql: string; args: (whereArgs: Array<string | number>) => Array<string | number> } {
  const one = `SELECT ${cols} FROM inbox_messages INDEXED BY idx_inbox_messages_thread WHERE thread_id = ? AND ${where} ORDER BY ${order} LIMIT ?`;
  const tail = opts.offset ? ` OFFSET ${Math.floor(opts.offset)}` : '';
  if (ids.length === 1) return { sql: `${one}${tail}`, args: (w) => [ids[0], ...w, limit] };
  const each = limit + (opts.offset ? Math.floor(opts.offset) : 0);
  return {
    sql: `SELECT * FROM (${ids.map(() => `SELECT * FROM (${one})`).join(' UNION ALL ')}) ORDER BY ${order.replace(/\browid\b/g, 'rid')} LIMIT ?${tail}`,
    args: (w) => [...ids.flatMap((id) => [id, ...w, each]), limit],
  };
}

async function messagePage(owner: string, ids: string[], opts: { before?: string; limit?: number; around?: string }): Promise<MessagePage> {
  type Row = MessageRow & { rid: number };
  const multi = ids.length > 1;
  const inThreads = multi ? `thread_id IN (${ids.map(() => '?').join(',')})` : 'thread_id = ?';
  // Varias cuentas en el mismo grupo: cada una recibe el mensaje (mismo id de WhatsApp). Queda uno, el propio si hay.
  const finish = (rows: Row[], more: boolean): MessagePage => {
    const kept = multi ? dedupeLineMessages(rows, (r) => r.external_id ?? null, (r) => r.from_me === 1) : rows;
    return {
      messages: kept.map((r) => ({ ...messageDto(r, r.reply_to ? (quotes.get(r.reply_to) ?? null) : null), ...(multi ? { threadId: r.thread_id } : {}) })),
      more,
      cursor: messageCursor(rows[0]),
    };
  };
  let quotes = new Map<string, MessageQuote>();
  if (opts.around) {
    // Ir a un mensaje (desde la búsqueda): 40 anteriores y todo lo que sigue hasta el más nuevo (con tope).
    const target = (await getDb().prepare(`SELECT sent_at FROM inbox_messages WHERE id = ? AND ${inThreads} AND owner_id = ?`).get(opts.around, ...ids, owner)) as
      | { sent_at: string }
      | undefined;
    if (target) {
      const olderQ = threadMessagesSql(ids, 'sent_at', 'owner_id = ? AND sent_at < ?', 'sent_at DESC', 1, { offset: 39 });
      const older = (await getDb().prepare(olderQ.sql).get(...olderQ.args([owner, target.sent_at]))) as { sent_at: string } | undefined;
      const from = older?.sent_at ?? '';
      const rowsQ = threadMessagesSql(ids, '*, rowid AS rid', 'owner_id = ? AND hidden_at IS NULL AND sent_at >= ?', 'sent_at ASC, rowid ASC', 3000);
      const rows = (await getDb().prepare(rowsQ.sql).all(...rowsQ.args([owner, from]))) as unknown as Row[];
      quotes = await quotesFor(owner, ids, rows);
      return finish(rows, !!older);
    }
  }
  const limit = Math.min(Math.max(opts.limit ?? 150, 1), 500);
  const [rawAt, rawRid] = (opts.before ?? '').split('~');
  const before = validIso(rawAt);
  const rid = rawRid && /^\d{1,15}$/.test(rawRid) ? Number(rawRid) : null;
  const where = ['owner_id = ?', 'hidden_at IS NULL'];
  const args: Array<string | number> = [owner];
  if (before && rid !== null) {
    where.push('sent_at <= ?', '(sent_at < ? OR rowid < ?)');
    args.push(before, before, rid);
  } else if (before) {
    where.push('sent_at < ?');
    args.push(before);
  }
  const q = threadMessagesSql(ids, '*, rowid AS rid', where.join(' AND '), 'sent_at DESC, rowid DESC', limit + 1);
  const rows = (await getDb().prepare(q.sql).all(...q.args(args))) as unknown as Row[];
  const more = rows.length > limit;
  const page = rows.slice(0, limit).reverse();
  quotes = await quotesFor(owner, ids, page);
  return finish(page, more);
}

/** Los mensajes citados por las respuestas de una página (por id del proveedor, dentro del mismo chat). */
type QuoteRow = { id: string; external_id: string; from_me: number; sender_name: string; sender_handle: string; body: string; media_type: string; media_ref: string | null; meta: string | null; revoked_at: string | null };

/** Qué es el mensaje citado (como su burbuja: encuesta, ubicación, contacto, nota de voz, GIF) y si tiene archivo, para la miniatura de la cita. */
function quoteMedia(q: QuoteRow): Pick<MessageQuote, 'kind' | 'hasMedia'> {
  if (q.revoked_at) return {};
  let meta: { ptt?: boolean; animated?: boolean; poll?: unknown; waEvent?: unknown; location?: unknown; contacts?: Array<{ name?: string }> } = {};
  try {
    meta = q.meta ? (JSON.parse(q.meta) as typeof meta) : {};
  } catch {
    meta = {};
  }
  const kind = quoteKind({ mediaType: q.media_type, ptt: !!meta.ptt, animated: !!meta.animated, poll: meta.poll ? {} : null, waEvent: meta.waEvent ? {} : null, location: meta.location ? {} : null, contacts: Array.isArray(meta.contacts) ? meta.contacts : null });
  return { ...(kind ? { kind } : {}), ...(q.media_ref ? { hasMedia: true } : {}) };
}

async function quotesFor(owner: string, threadIds: string[], rows: MessageRow[]): Promise<Map<string, MessageQuote>> {
  const threadId = threadIds[0];
  const ids = [...new Set(rows.map((r) => r.reply_to).filter((x): x is string => !!x))].slice(0, 200);
  const out = new Map<string, MessageQuote>();
  if (!ids.length) return out;
  const inThreads = threadIds.map(() => '?').join(',');
  const marks = ids.map(() => '?').join(',');
  // Las dos a la vez (en Turso cada consulta es una ida y vuelta): el citado en este chat y, para las respuestas en
  // privado, en otro grupo de la misma cuenta. Lo de otro grupo solo vale para lo que no está en este chat.
  const [found, other] = await Promise.all([
    getDb()
      .prepare(`SELECT id, external_id, from_me, sender_name, sender_handle, body, media_type, media_ref, meta, revoked_at FROM inbox_messages WHERE thread_id IN (${inThreads}) AND external_id IN (${marks})`)
      .all(...threadIds, ...ids) as Promise<QuoteRow[]>,
    // Respuestas en privado (las mías o las que me mandaron): el citado es de un grupo de la misma cuenta.
    getDb()
      .prepare(
        `SELECT m.id, m.external_id, m.from_me, m.sender_name, m.sender_handle, m.body, m.media_type, m.media_ref, m.meta, m.revoked_at, t.id AS chat_id, t.title AS chat_title
         FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id
         WHERE m.owner_id = ? AND t.account_id = (SELECT account_id FROM inbox_threads WHERE id = ?) AND t.kind = 'group' AND m.external_id IN (${marks})
           AND m.thread_id NOT IN (${inThreads})
         LIMIT 400`,
      )
      .all(owner, threadId, ...ids, ...threadIds) as Promise<Array<QuoteRow & { chat_id: string; chat_title: string }>>,
  ]);
  for (const q of found) {
    out.set(q.external_id, {
      id: q.id,
      fromMe: q.from_me === 1,
      senderName: q.sender_name,
      senderHandle: q.sender_handle,
      body: q.revoked_at ? '' : quoteSnippet(q.body),
      mediaType: q.media_type,
      ...quoteMedia(q),
    });
  }
  const missing = new Set(ids.filter((x) => !out.has(x)));
  for (const q of other) {
    if (!missing.has(q.external_id)) continue;
    out.set(q.external_id, {
      id: q.id,
      fromMe: q.from_me === 1,
      senderName: q.sender_name,
      senderHandle: q.sender_handle,
      body: q.revoked_at ? '' : quoteSnippet(q.body),
      mediaType: q.media_type,
      ...quoteMedia(q),
      chat: { id: q.chat_id, title: q.chat_title },
    });
  }
  return out;
}

/** ¿Ya está guardado el envío con este clientId en este chat? (índice único por chat y clientId). */
export async function sentWithClientId(owner: string, threadId: string, clientId: string | undefined): Promise<boolean> {
  if (!clientId) return false;
  return !!(await getDb().prepare('SELECT 1 AS ok FROM inbox_messages WHERE thread_id = ? AND client_id = ? AND owner_id = ?').get(threadId, clientId, owner));
}

export async function getMessageRow(owner: string, id: string): Promise<MessageRow & { thread_id: string; external_id: string }> {
  // El mensaje de un chat sacado de Inbox no se lee ni se toca hasta recuperar el chat.
  const r = (await getDb()
    .prepare('SELECT m.* FROM inbox_messages m WHERE m.id = ? AND m.owner_id = ? AND NOT EXISTS (SELECT 1 FROM inbox_threads t WHERE t.id = m.thread_id AND t.removed_at IS NOT NULL)')
    .get(id, owner)) as
    | (MessageRow & { thread_id: string; external_id: string })
    | undefined;
  if (!r) throw new InboxError('not_found', 404);
  return r;
}

export type ThreadAction =
  | { action: 'done' }
  | { action: 'undone' }
  | { action: 'read' }
  | { action: 'unread' }
  | { action: 'pin' }
  | { action: 'unpin' }
  /** Favoritos, como la lista de WhatsApp (queda en Inbox: el servidor de WhatsApp no la sincroniza). */
  | { action: 'favorite' }
  | { action: 'unfavorite' }
  /** VIP: la persona del chat (1:1 o correo), no el chat; vale para todos sus chats (lib/inbox/vip.ts). */
  | { action: 'vip' }
  | { action: 'unvip' }
  | { action: 'archive' }
  | { action: 'unarchive' }
  /** Mantener archivado: prenderlo archiva el chat; apagarlo lo deja donde está. */
  | { action: 'keepArchived'; on: boolean }
  | { action: 'snooze'; until: string }
  | { action: 'unsnooze' }
  | { action: 'followUp'; at: string }
  | { action: 'clearFollowUp' }
  | { action: 'mute'; until: string | null }
  | { action: 'addFolder'; folderId: string }
  | { action: 'removeFolder'; folderId: string }
  | { action: 'seen' };

export function futureIso(raw: string, now: Date): string {
  const t = Date.parse(raw);
  if (!Number.isFinite(t) || t <= now.getTime() + 30_000) throw new InboxError('date_in_past', 400);
  if (t > now.getTime() + 3 * 365 * 86_400_000) throw new InboxError('invalid_input', 400);
  return new Date(t).toISOString();
}

/** El chat está pospuesto y fue el pospuesto el que lo archivó (columnas de inbox_threads). */
const SNOOZE_ARCHIVED = '(snoozed_until IS NOT NULL AND snooze_archived = 1)';

/** Una acción sobre uno o varios chats (todos de la persona; los ajenos se ignoran). Devuelve los ids que cambiaron. */
export async function applyThreadAction(owner: string, ids: string[], a: ThreadAction, now = new Date(), source: ArchiveSource = 'app'): Promise<string[]> {
  const db = getDb();
  const nowS = nowIso(now);
  const folderRow = a.action === 'addFolder' || a.action === 'removeFolder' ? await getFolderRow(owner, a.folderId) : null;
  const asked = [...new Set(ids)].slice(0, 500);
  if (!asked.length) return [];
  // Solo los chats de la persona: los ids ajenos se ignoran en silencio.
  const owned = (await db
    .prepare(`SELECT id FROM inbox_threads WHERE owner_id = ? AND removed_at IS NULL AND id IN (${asked.map(() => '?').join(',')})`)
    .all(owner, ...asked)) as Array<{ id: string }>;
  const unique = owned.map((r) => r.id);
  if (!unique.length) return [];
  if (a.action === 'vip' || a.action === 'unvip') {
    const { setThreadsVip } = await import('./vip');
    return setThreadsVip(owner, unique, a.action === 'vip', now);
  }
  let sql: string;
  let extra: Array<string | number | null> = [];
  switch (a.action) {
    case 'done':
      sql = 'done_at = ?, snoozed_until = NULL, snooze_archived = 0, woke_at = NULL, woke_reason = \'\', unread = 0';
      extra = [nowS];
      break;
    case 'undone':
      // Volver a la bandeja saca de Archivados venga de "hecho" o de "archivar" (y apaga "Mantener archivado").
      // Sacarlo de Archivados a mano cancela el pospuesto.
      sql = 'done_at = NULL, archived_at = NULL, keep_archived = 0, snoozed_until = NULL, snooze_archived = 0';
      break;
    case 'read':
      sql = 'unread = 0';
      break;
    case 'unread':
      sql = 'unread = CASE WHEN unread = 0 THEN 1 ELSE unread END';
      break;
    case 'pin':
      sql = 'pinned_at = COALESCE(pinned_at, ?)';
      extra = [nowS];
      break;
    case 'unpin':
      sql = 'pinned_at = NULL';
      break;
    case 'favorite':
      sql = 'favorite_at = COALESCE(favorite_at, ?)';
      extra = [nowS];
      break;
    case 'unfavorite':
      sql = 'favorite_at = NULL';
      break;
    case 'archive':
      // Como WhatsApp: archivar suelta el fijado.
      sql = 'archived_at = COALESCE(archived_at, ?), pinned_at = NULL';
      extra = [nowS];
      break;
    case 'unarchive':
      // Desarchivar a mano apaga "Mantener archivado" (en el mismo UPDATE: el trigger lo deja pasar) y cancela el pospuesto.
      sql = 'archived_at = NULL, done_at = NULL, keep_archived = 0, snoozed_until = NULL, snooze_archived = 0';
      break;
    case 'keepArchived':
      sql = a.on ? 'keep_archived = 1, archived_at = COALESCE(archived_at, ?), pinned_at = NULL' : 'keep_archived = 0';
      extra = a.on ? [nowS] : [];
      break;
    case 'snooze':
      // Posponer archiva el chat (queda en Archivados y en Pospuestos) hasta que vuelve. `snooze_archived` anota si
      // lo archivó el pospuesto: uno que ya estaba archivado o "hecho" queda como estaba.
      sql = `snooze_archived = CASE WHEN ${SNOOZE_ARCHIVED} OR (archived_at IS NULL AND done_at IS NULL) THEN 1 ELSE 0 END,
        archived_at = CASE WHEN archived_at IS NULL AND done_at IS NULL THEN ? ELSE archived_at END,
        snoozed_until = ?, woke_at = NULL, woke_reason = ''`;
      extra = [nowS, futureIso(a.until, now)];
      break;
    case 'unsnooze':
      // Cancelar el pospuesto (o Deshacer) deja el chat como estaba antes de posponerlo.
      sql = `archived_at = CASE WHEN ${SNOOZE_ARCHIVED} THEN NULL ELSE archived_at END, snoozed_until = NULL, snooze_archived = 0`;
      break;
    case 'followUp':
      sql = 'follow_up_at = ?, follow_up_since = ?';
      extra = [futureIso(a.at, now), nowS];
      break;
    case 'clearFollowUp':
      sql = 'follow_up_at = NULL, follow_up_since = NULL';
      break;
    case 'mute':
      sql = 'muted_until = ?';
      // "Siempre" es la misma fecha lejana que en Lines (lib/mute.ts); lo demás, una fecha en el futuro.
      extra = [a.until === null ? null : a.until === MUTE_ALWAYS ? MUTE_ALWAYS : futureIso(a.until, now)];
      break;
    case 'seen':
      sql = "woke_at = NULL, woke_reason = '', unread = 0";
      break;
    case 'addFolder': {
      for (const id of unique) {
        await db
          .prepare('INSERT OR IGNORE INTO inbox_thread_folders (thread_id, folder_id) SELECT id, ? FROM inbox_threads WHERE id = ? AND owner_id = ?')
          .run(a.folderId, id, owner);
        // Ponerlo a mano levanta la corrección anterior (lib/inbox/ai-labels.ts).
        await db.prepare('DELETE FROM inbox_ai_label_blocks WHERE thread_id = ? AND folder_id = ?').run(id, a.folderId);
      }
      return unique;
    }
    case 'removeFolder': {
      for (const id of unique) {
        await db
          .prepare('DELETE FROM inbox_thread_folders WHERE folder_id = ? AND thread_id IN (SELECT id FROM inbox_threads WHERE id = ? AND owner_id = ?)')
          .run(a.folderId, id, owner);
        // Sacarlo a mano es una corrección: la etiqueta por IA no lo vuelve a poner en esta carpeta.
        if (folderRow?.ai) await db.prepare('INSERT OR IGNORE INTO inbox_ai_label_blocks (thread_id, folder_id, created_at) VALUES (?, ?, ?)').run(id, a.folderId, nowS);
      }
      return unique;
    }
  }
  const marks = unique.map(() => '?').join(',');
  // "Mantener archivado" en un chat que no estaba en Archivados: lo archiva, también en WhatsApp.
  const toArchive =
    a.action === 'keepArchived' && a.on
      ? ((await db
          .prepare(`SELECT id FROM inbox_threads WHERE owner_id = ? AND channel = 'whatsapp' AND archived_at IS NULL AND done_at IS NULL AND id IN (${marks})`)
          .all(owner, ...unique)) as Array<{ id: string }>)
      : [];
  // Posponer y cancelar el pospuesto archivan o desarchivan solo algunos chats: los de WhatsApp se miran antes de cambiarlos.
  let snoozePush: string[] = [];
  if (a.action === 'snooze' || a.action === 'unsnooze') {
    const moved = a.action === 'snooze' ? 'archived_at IS NULL AND done_at IS NULL' : `${SNOOZE_ARCHIVED} AND archived_at IS NOT NULL`;
    snoozePush = ((await db
      .prepare(`SELECT id FROM inbox_threads WHERE owner_id = ? AND channel = 'whatsapp' AND ${moved} AND id IN (${marks})`)
      .all(owner, ...unique)) as Array<{ id: string }>).map((r) => r.id);
  }
  // Historial de archivado (lib/archive-events.ts): solo los chats que de verdad cambian de lado.
  const archiveWant = a.action === 'archive' || a.action === 'done' ? true : a.action === 'unarchive' || a.action === 'undone' ? false : null;
  const archiveFlips =
    archiveWant === null
      ? []
      : ((await db
          .prepare(`SELECT id FROM inbox_threads WHERE owner_id = ? AND id IN (${marks}) AND ${archiveWant ? 'archived_at IS NULL AND done_at IS NULL' : '(archived_at IS NOT NULL OR done_at IS NOT NULL)'}`)
          .all(owner, ...unique)) as Array<{ id: string }>).map((r) => r.id);
  await db.prepare(`UPDATE inbox_threads SET ${sql}, updated_at = ? WHERE owner_id = ? AND id IN (${marks})`).run(...extra, nowS, owner, ...unique);
  if (archiveWant !== null && archiveFlips.length) {
    // 'undone' saca de Hecho: solo cuenta si el chat quedó fuera de Archivados.
    const flipped =
      archiveWant || !archiveFlips.length
        ? archiveFlips
        : ((await db
            .prepare(`SELECT id FROM inbox_threads WHERE owner_id = ? AND id IN (${archiveFlips.map(() => '?').join(',')}) AND archived_at IS NULL AND done_at IS NULL`)
            .all(owner, ...archiveFlips)) as Array<{ id: string }>).map((r) => r.id);
    await recordArchiveEvents('inbox', owner, flipped, archiveWant, source, null, now);
  }
  if (toArchive.length) await recordArchiveEvents('inbox', owner, toArchive.map((r) => r.id), true, source === 'app' ? 'auto' : source, null, now);
  if (snoozePush.length) await recordArchiveEvents('inbox', owner, snoozePush, a.action === 'snooze', source === 'app' ? 'snooze' : source, null, now);
  if (toArchive.length) {
    const { requestArchivePush } = await import('../wa-archive-sync');
    await requestArchivePush('inbox', owner, toArchive.map((r) => r.id), true);
  }
  if (snoozePush.length) {
    const { requestArchivePush } = await import('../wa-archive-sync');
    await requestArchivePush('inbox', owner, snoozePush, a.action === 'snooze');
  }
  // Archivar o desarchivar también se manda a WhatsApp: después de responder y con reintentos (lib/wa-archive-sync.ts).
  // "Archivar" de la barra (antes "Hecho", acción 'done') y volver a la bandeja ('undone') también: para quien lo usa
  // es lo mismo que archivar, y el chat tiene que quedar igual en el teléfono.
  if (a.action === 'archive' || a.action === 'unarchive' || a.action === 'done' || a.action === 'undone') {
    const wa = (await db
      .prepare(`SELECT id FROM inbox_threads WHERE owner_id = ? AND channel = 'whatsapp' AND id IN (${marks})`)
      .all(owner, ...unique)) as Array<{ id: string }>;
    const { requestArchivePush } = await import('../wa-archive-sync');
    await requestArchivePush('inbox', owner, wa.map((r) => r.id), a.action === 'archive' || a.action === 'done');
  }
  return unique;
}

export async function saveDraft(owner: string, threadId: string, text: string): Promise<void> {
  const res = await getDb()
    .prepare('UPDATE inbox_threads SET draft = ?, updated_at = ? WHERE id = ? AND owner_id = ? AND removed_at IS NULL')
    .run(text.slice(0, LIMITS.draft), nowIso(), threadId, owner);
  if (res.changes === 0) throw new InboxError('not_found', 404);
}

/**
 * Mandar un mensaje borra el borrador, pero solo si sigue siendo el que había al empezar a mandarlo: mientras salía (con
 * WhatsApp lento, segundos) ya se pudo escribir y guardar el próximo, y ese no se pierde.
 */
export async function clearDraftIf(owner: string, threadId: string, expected: string): Promise<void> {
  await getDb()
    .prepare("UPDATE inbox_threads SET draft = '', updated_at = ? WHERE id = ? AND owner_id = ? AND removed_at IS NULL AND draft = ?")
    .run(nowIso(), threadId, owner, expected);
}

export async function saveNotes(owner: string, threadId: string, text: string): Promise<void> {
  const res = await getDb()
    .prepare('UPDATE inbox_threads SET notes = ?, updated_at = ? WHERE id = ? AND owner_id = ? AND removed_at IS NULL')
    .run(text.slice(0, LIMITS.notes), nowIso(), threadId, owner);
  if (res.changes === 0) throw new InboxError('not_found', 404);
}

export async function renameThread(owner: string, threadId: string, title: string): Promise<void> {
  const clean = title.trim().slice(0, 200);
  if (!clean) throw new InboxError('invalid_input', 400);
  const res = await getDb().prepare('UPDATE inbox_threads SET title = ?, updated_at = ? WHERE id = ? AND owner_id = ? AND removed_at IS NULL').run(clean, nowIso(), threadId, owner);
  if (res.changes === 0) throw new InboxError('not_found', 404);
}

/**
 * Contadores de la barra: no leídos de la bandeja, por responder, pospuestos, archivados y programados.
 * Cada uno sale de su índice (idx_inbox_threads_unread, _reply, _snoozed, _archived): no recorre los chats de la persona.
 */
export async function inboxCounts(owner: string, now = new Date(), internal?: InternalSet): Promise<Record<string, number>> {
  const nowS = now.toISOString();
  // "Por responder" sin lo interno (lib/internal-contacts.ts), como la vista.
  const notInternal = internal && (internal.handles.size || internal.domains.length) ? internalThreadSql(internal) : null;
  const r = (await getDb()
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM inbox_threads INDEXED BY idx_inbox_threads_unread WHERE owner_id = ? AND removed_at IS NULL AND unread > 0 AND done_at IS NULL AND archived_at IS NULL AND (snoozed_until IS NULL OR snoozed_until <= ?)) AS inbox,
         (SELECT COUNT(*) FROM inbox_threads t INDEXED BY idx_inbox_threads_reply WHERE owner_id = ? AND removed_at IS NULL AND done_at IS NULL AND archived_at IS NULL AND last_from_me = 0 AND kind <> 'group' AND last_message_at IS NOT NULL
            AND (snoozed_until IS NULL OR snoozed_until <= ?)${notInternal ? ` AND NOT ${notInternal.sql}` : ''} AND NOT ${NEWSLETTER_THREAD_SQL}) AS reply,
         (SELECT COUNT(*) FROM inbox_threads WHERE owner_id = ? AND snoozed_until > ? AND removed_at IS NULL) AS snoozed,
         (SELECT COUNT(*) FROM inbox_threads WHERE owner_id = ? AND (archived_at IS NOT NULL OR done_at IS NOT NULL) AND removed_at IS NULL) AS archived,
         (SELECT COUNT(*) FROM inbox_scheduled s WHERE s.owner_id = ? AND s.status IN ('pending','failed','missed')
            AND NOT EXISTS (SELECT 1 FROM inbox_threads t WHERE t.id = s.thread_id AND t.removed_at IS NOT NULL)) AS scheduled,
         (SELECT COUNT(*) FROM inbox_threads WHERE owner_id = ? AND removed_at IS NOT NULL) AS removed`
    )
    .get(owner, nowS, owner, nowS, ...(notInternal?.args ?? []), owner, nowS, owner, owner, owner)) as
    | { inbox: number | null; reply: number | null; snoozed: number | null; archived: number | null; scheduled: number | null; removed: number | null }
    | undefined;
  return {
    inbox: Number(r?.inbox ?? 0),
    reply: Number(r?.reply ?? 0),
    snoozed: Number(r?.snoozed ?? 0),
    archived: Number(r?.archived ?? 0),
    scheduled: Number(r?.scheduled ?? 0),
    removed: Number(r?.removed ?? 0),
    // Los que la persona bloqueó (la fila "Chats bloqueados", lib/chat-lock.ts).
    locked: await import('../chat-lock').then((m) => m.lockedCount('inbox', owner, owner)).catch(() => 0),
  };
}

// ---------------------------------------------------------------------------
// Carpetas (splits)
// ---------------------------------------------------------------------------

interface FolderRow {
  id: string;
  owner_id: string;
  name: string;
  color: string;
  icon: string;
  position: number;
  parent_id: string | null;
  rule: string;
  /** Etiqueta por IA (JSON de FolderAi); '' en una carpeta común. */
  ai?: string;
}

export function parseFolderAiText(raw: string | null | undefined): FolderAi | null {
  if (!raw) return null;
  try {
    return parseFolderAi(JSON.parse(raw));
  } catch {
    return null;
  }
}

function parseRuleText(raw: string): FolderRule | null {
  if (!raw) return null;
  try {
    return parseRule(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** Condiciones SQL de las reglas de todas las carpetas de la persona. */
async function folderRules(owner: string): Promise<Array<{ sql: string; args: string[] }>> {
  const rows = (await getDb().prepare("SELECT rule FROM inbox_folders WHERE owner_id = ? AND rule <> ''").all(owner)) as Array<{ rule: string }>;
  return rows.map((f) => ruleSql(parseRuleText(f.rule))).filter((r): r is NonNullable<typeof r> => r !== null);
}

async function getFolderRow(owner: string, id: string): Promise<FolderRow> {
  const r = (await getDb().prepare('SELECT * FROM inbox_folders WHERE id = ? AND owner_id = ?').get(id, owner)) as FolderRow | undefined;
  if (!r) throw new InboxError('not_found', 404);
  return r;
}

/** Como LIKE de SQLite: sin distinguir mayúsculas en ASCII. */
function asciiLower(s: string): string {
  return s.replace(/[A-Z]/g, (c) => c.toLowerCase());
}

/** ¿El chat cumple la regla de la carpeta? Lo mismo que ruleSql (LIKE de SQLite), sobre una fila ya leída: el contador y la lista coinciden. */
function matchesRuleSql(rule: FolderRule | null, t: { channel: string; kind: string; title: string; handle: string }): boolean {
  if (!rule) return false;
  let any = false;
  if (rule.channel) {
    if (t.channel !== rule.channel) return false;
    any = true;
  }
  if (rule.kind) {
    if (t.kind !== rule.kind) return false;
    any = true;
  }
  if (rule.from) {
    const needle = asciiLower(rule.from);
    if (!asciiLower(t.title).includes(needle) && !asciiLower(t.handle).includes(needle)) return false;
    any = true;
  }
  return any;
}

/** Tope de chats sin leer que se miran para los contadores de carpetas (el contador muestra 99+). */
const MAX_UNREAD_SCAN = 5000;

export async function listFolders(owner: string, now = new Date()): Promise<FolderDto[]> {
  return (await folderOverview(owner, now)).folders;
}

/**
 * Las carpetas con sus no leídos y, aparte, los no leídos de "Sin carpeta"
 * (chats de la bandeja que no están en ninguna, ni por regla). Sin carpetas,
 * "Sin carpeta" no se muestra: cuenta 0.
 */
export async function folderOverview(owner: string, now = new Date()): Promise<{ folders: FolderDto[]; noFolderUnread: number }> {
  const db = getDb();
  const rows = (await db.prepare('SELECT * FROM inbox_folders WHERE owner_id = ? ORDER BY position, created_at').all(owner)) as unknown as FolderRow[];
  if (!rows.length) return { folders: [], noFolderUnread: 0 };
  const nowS = now.toISOString();
  // Chats sin leer de la bandeja, una sola consulta (índice idx_inbox_threads_unread), con sus carpetas a mano.
  // Las reglas se evalúan acá sobre esas filas; después los no leídos suben a los padres sin repetir.
  const unread = (await db
    .prepare(
      `SELECT t.id, t.channel, t.kind, t.title, t.handle,
         (SELECT group_concat(folder_id) FROM inbox_thread_folders f WHERE f.thread_id = t.id) AS folder_ids
       FROM inbox_threads t INDEXED BY idx_inbox_threads_unread
       WHERE t.owner_id = ? AND t.removed_at IS NULL AND t.unread > 0 AND t.done_at IS NULL AND t.archived_at IS NULL AND (t.snoozed_until IS NULL OR t.snoozed_until <= ?) LIMIT ${MAX_UNREAD_SCAN}`,
    )
    .all(owner, nowS)) as Array<{ id: string; channel: string; kind: string; title: string; handle: string; folder_ids: string | null }>;
  const own = new Map<string, Set<string>>();
  const add = (folderId: string, threadId: string) => {
    const set = own.get(folderId);
    if (set) set.add(threadId);
    else own.set(folderId, new Set([threadId]));
  };
  const rules = rows.map((f) => ({ id: f.id, rule: parseRuleText(f.rule) })).filter((f) => f.rule !== null);
  const ids = new Set(rows.map((f) => f.id));
  let loose = 0;
  for (const t of unread) {
    let filed = false;
    if (t.folder_ids)
      for (const fid of String(t.folder_ids).split(',')) {
        add(fid, t.id);
        if (ids.has(fid)) filed = true;
      }
    for (const f of rules)
      if (matchesRuleSql(f.rule, t)) {
        add(f.id, t.id);
        filed = true;
      }
    if (!filed) loose++;
  }
  const tree = rows.map((f) => ({ id: f.id, parentId: f.parent_id, position: f.position }));
  const total = rollupUnread(tree, own);
  const folders = rows.map((f) => ({
    id: f.id,
    name: f.name,
    color: f.color,
    icon: f.icon,
    position: f.position,
    parentId: f.parent_id,
    rule: parseRuleText(f.rule),
    ai: parseFolderAiText(f.ai),
    count: total.get(f.id) ?? 0,
    ownCount: own.get(f.id)?.size ?? 0,
  }));
  return { folders, noFolderUnread: loose };
}

async function folderTree(owner: string) {
  const rows = (await getDb().prepare('SELECT id, parent_id, position FROM inbox_folders WHERE owner_id = ?').all(owner)) as Array<{ id: string; parent_id: string | null; position: number }>;
  return rows.map((r) => ({ id: r.id, parentId: r.parent_id, position: Number(r.position) }));
}

export interface FolderInput {
  name?: string;
  color?: string;
  icon?: string;
  parentId?: string | null;
  rule?: FolderRule | null;
  /** Etiqueta por IA (null la apaga). */
  ai?: FolderAi | null;
}

function cleanColor(c: string | undefined): string {
  return c && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : '';
}

export async function createFolder(owner: string, input: FolderInput): Promise<FolderDto> {
  const name = (input.name ?? '').trim().slice(0, LIMITS.folderName);
  if (!name) throw new InboxError('invalid_input', 400);
  const db = getDb();
  const count = (await db.prepare('SELECT COUNT(*) AS n, COALESCE(MAX(position), -1) AS maxp FROM inbox_folders WHERE owner_id = ?').get(owner)) as { n: number; maxp: number };
  if (Number(count.n) >= LIMITS.folders) throw new InboxError('too_many', 400);
  if (input.parentId) {
    await getFolderRow(owner, input.parentId);
    if (depthOf(await folderTree(owner), input.parentId) + 1 > MAX_FOLDER_DEPTH) throw new InboxError('too_deep', 400);
  }
  const id = newId('ibf');
  const now = nowIso();
  await db
    .prepare('INSERT INTO inbox_folders (id, owner_id, name, color, icon, position, parent_id, rule, ai, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, owner, name, cleanColor(input.color), (input.icon ?? '').slice(0, 8), Number(count.maxp) + 1, input.parentId ?? null, input.rule ? JSON.stringify(input.rule) : '', input.ai ? JSON.stringify(input.ai) : '', now, now);
  return (await listFolders(owner)).find((f) => f.id === id)!;
}

export async function updateFolder(owner: string, id: string, input: FolderInput & { position?: number }): Promise<void> {
  const f = await getFolderRow(owner, id);
  const db = getDb();
  const sets: string[] = [];
  const args: Array<string | number | null> = [];
  if (input.name !== undefined) {
    const name = input.name.trim().slice(0, LIMITS.folderName);
    if (!name) throw new InboxError('invalid_input', 400);
    sets.push('name = ?');
    args.push(name);
  }
  if (input.color !== undefined) {
    sets.push('color = ?');
    args.push(cleanColor(input.color));
  }
  if (input.icon !== undefined) {
    sets.push('icon = ?');
    args.push(input.icon.slice(0, 8));
  }
  if (input.rule !== undefined) {
    sets.push('rule = ?');
    args.push(input.rule ? JSON.stringify(input.rule) : '');
  }
  if (input.ai !== undefined) {
    sets.push('ai = ?');
    args.push(input.ai ? JSON.stringify(input.ai) : '');
  }
  if (input.position !== undefined) {
    sets.push('position = ?');
    args.push(Math.max(0, Math.floor(input.position)));
  }
  if (input.parentId !== undefined && input.parentId !== f.parent_id) {
    // Ni dentro de sí misma, ni de sus subcarpetas, ni más hondo que el tope.
    const check = canMoveFolder(await folderTree(owner), f.id, input.parentId);
    if (check !== 'ok') throw new InboxError(check, 400);
    sets.push('parent_id = ?');
    args.push(input.parentId);
  }
  if (!sets.length) return;
  await db.prepare(`UPDATE inbox_folders SET ${sets.join(', ')}, updated_at = ? WHERE id = ? AND owner_id = ?`).run(...args, nowIso(), id, owner);
}

export async function reorderFolders(owner: string, ids: string[]): Promise<void> {
  const db = getDb();
  let i = 0;
  for (const id of ids.slice(0, LIMITS.folders)) {
    await db.prepare('UPDATE inbox_folders SET position = ? WHERE id = ? AND owner_id = ?').run(i++, id, owner);
  }
}

/**
 * Mueve una carpeta: dentro de `parentId` (null = primer nivel), antes de
 * `beforeId` (null = al final). Reordena a los hermanos del destino.
 */
export async function moveFolder(owner: string, id: string, parentId: string | null, beforeId: string | null): Promise<void> {
  const f = await getFolderRow(owner, id);
  const tree = await folderTree(owner);
  const check = canMoveFolder(tree, id, parentId);
  if (check !== 'ok') throw new InboxError(check, 400);
  if (beforeId && !tree.some((x) => x.id === beforeId && (x.parentId ?? null) === parentId)) beforeId = null;
  const db = getDb();
  const now = nowIso();
  if ((f.parent_id ?? null) !== parentId) await db.prepare('UPDATE inbox_folders SET parent_id = ?, updated_at = ? WHERE id = ? AND owner_id = ?').run(parentId, now, id, owner);
  const moved = tree.map((x) => (x.id === id ? { ...x, parentId } : x));
  for (const [sid, pos] of siblingOrder(moved, id, parentId, beforeId)) {
    await db.prepare('UPDATE inbox_folders SET position = ? WHERE id = ? AND owner_id = ? AND position <> ?').run(pos, sid, owner, pos);
  }
}

/** Las subcarpetas suben un nivel; los chats no se borran. */
export async function deleteFolder(owner: string, id: string): Promise<void> {
  const f = await getFolderRow(owner, id);
  const db = getDb();
  await db.prepare('UPDATE inbox_folders SET parent_id = ? WHERE parent_id = ? AND owner_id = ?').run(f.parent_id, id, owner);
  await db.prepare('DELETE FROM inbox_folders WHERE id = ? AND owner_id = ?').run(id, owner);
}

// ---------------------------------------------------------------------------
// Snippets
// ---------------------------------------------------------------------------

type SnippetRow = {
  id: string;
  owner_id: string;
  shortcut: string;
  title: string;
  body: string;
  shared: number;
  author_name: string | null;
  author_email: string | null;
  media_url: string;
  media_name: string;
  media_type: string;
  media_size: number;
};

/**
 * Los snippets de la persona y, con `ws`, los que compartieron las demás personas de ese workspace (solo para usar:
 * se editan y se borran desde la cuenta de quien los creó). Los propios primero, después los del equipo.
 */
export async function listSnippets(owner: string, ws?: string): Promise<SnippetDto[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT s.id, s.owner_id, s.shortcut, s.title, s.body, s.shared, s.media_url, s.media_name, s.media_type, s.media_size,
              u.name AS author_name, u.email AS author_email
         FROM inbox_snippets s LEFT JOIN users u ON u.id = s.owner_id
        WHERE s.owner_id = ?${ws ? " OR (s.shared = 1 AND s.workspace_id = ? AND s.workspace_id != '')" : ''}
        ORDER BY CASE WHEN s.owner_id = ? THEN 0 ELSE 1 END, s.title COLLATE NOCASE`,
    )
    .all(...(ws ? [owner, ws, owner] : [owner, owner]))) as unknown as SnippetRow[];
  return rows.map((r) => {
    const mine = r.owner_id === owner;
    const media = mediaOf(r);
    return {
      id: r.id,
      shortcut: r.shortcut,
      title: r.title,
      body: r.body,
      shared: Number(r.shared) === 1,
      mine,
      ...(mine ? {} : { author: r.author_name || r.author_email || '' }),
      ...(media ? { media } : {}),
    };
  });
}

/**
 * Versión de los snippets que comparte el resto del equipo en `ws` (entra en la versión del estado de Inbox: un cambio
 * de otra persona no toca la revisión de quien mira).
 */
export async function sharedSnippetsVersion(owner: string, ws: string): Promise<string> {
  const r = (await getDb()
    .prepare("SELECT COUNT(*) AS n, MAX(updated_at) AS at FROM inbox_snippets WHERE shared = 1 AND workspace_id = ? AND workspace_id != '' AND owner_id != ?")
    .get(ws, owner)) as { n: number; at: string | null } | undefined;
  return `${Number(r?.n ?? 0)}.${r?.at ?? ''}`;
}

/** `withMedia`: enseguida se le pone un archivo (setSnippetMedia), así el texto puede ir vacío. */
export async function createSnippet(owner: string, input: { title: string; body: string; shortcut?: string; shared?: boolean }, ws = '', withMedia = false): Promise<SnippetDto> {
  const title = input.title.trim().slice(0, LIMITS.snippetTitle);
  const body = input.body.slice(0, LIMITS.snippetBody);
  if (!title || (!body.trim() && !withMedia)) throw new InboxError('invalid_input', 400);
  const db = getDb();
  const n = (await db.prepare('SELECT COUNT(*) AS n FROM inbox_snippets WHERE owner_id = ?').get(owner)) as { n: number };
  if (Number(n.n) >= LIMITS.snippets) throw new InboxError('too_many', 400);
  const id = newId('ibs');
  const now = nowIso();
  const shortcut = cleanShortcut(input.shortcut ?? '');
  const shared = !!input.shared && !!ws;
  await db
    .prepare('INSERT INTO inbox_snippets (id, owner_id, shortcut, title, body, shared, workspace_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, owner, shortcut, title, body, shared ? 1 : 0, shared ? ws : '', now, now);
  return { id, shortcut, title, body, shared, mine: true };
}

/** `media`: qué pasa enseguida con su archivo (para saber si el texto puede quedar vacío). */
export async function updateSnippet(
  owner: string,
  id: string,
  input: { title?: string; body?: string; shortcut?: string; shared?: boolean },
  ws = '',
  media: 'keep' | 'set' | 'remove' = 'keep',
): Promise<void> {
  const sets: string[] = [];
  const args: Array<string | number> = [];
  if (input.title !== undefined) {
    const t = input.title.trim().slice(0, LIMITS.snippetTitle);
    if (!t) throw new InboxError('invalid_input', 400);
    sets.push('title = ?');
    args.push(t);
  }
  if (input.body !== undefined) {
    if (!input.body.trim()) {
      // Vacío solo si el snippet lleva (o va a llevar) un archivo.
      const has = media === 'set' || (media === 'keep' && !!(await snippetMediaUrl(owner, id)));
      if (!has) throw new InboxError('invalid_input', 400);
    }
    sets.push('body = ?');
    args.push(input.body.slice(0, LIMITS.snippetBody));
  }
  if (input.shortcut !== undefined) {
    sets.push('shortcut = ?');
    args.push(cleanShortcut(input.shortcut));
  }
  if (input.shared !== undefined) {
    // Compartir lo deja en el workspace activo; dejar de compartir lo saca del equipo.
    const on = input.shared && !!ws;
    sets.push('shared = ?', 'workspace_id = ?');
    args.push(on ? 1 : 0, on ? ws : '');
  }
  if (!sets.length) return;
  const res = await getDb().prepare(`UPDATE inbox_snippets SET ${sets.join(', ')}, updated_at = ? WHERE id = ? AND owner_id = ?`).run(...args, nowIso(), id, owner);
  if (res.changes === 0) throw new InboxError('not_found', 404);
}

export async function deleteSnippet(owner: string, id: string): Promise<void> {
  const url = await snippetMediaUrl(owner, id);
  const res = await getDb().prepare('DELETE FROM inbox_snippets WHERE id = ? AND owner_id = ?').run(id, owner);
  if (res.changes === 0) throw new InboxError('not_found', 404);
  if (url) await dropSnippetFile(owner, url);
}

/** El archivo de un snippet propio (la URL guardada), o null. */
async function snippetMediaUrl(owner: string, id: string): Promise<string | null> {
  const r = (await getDb().prepare('SELECT media_url FROM inbox_snippets WHERE id = ? AND owner_id = ?').get(id, owner)) as { media_url: string } | undefined;
  return r?.media_url || null;
}

async function dropSnippetFile(owner: string, url: string): Promise<void> {
  const { deleteOwnedUploads } = await import('../uploads');
  await deleteOwnedUploads({ userId: owner }, [url], { app: 'inbox' }).catch(() => undefined);
}

/**
 * Pone (o cambia) el archivo de un snippet propio; el anterior se borra. Con `file` null lo saca (si el texto está
 * vacío, no: el snippet quedaría sin nada). Se guarda privado de quien lo creó y se sirve por
 * /api/inbox/snippets/<id>/media, que deja bajarlo también al equipo si el snippet está compartido.
 */
export async function setSnippetMedia(owner: string, id: string, file: File | null, ws = ''): Promise<void> {
  const before = (await getDb().prepare('SELECT body, media_url FROM inbox_snippets WHERE id = ? AND owner_id = ?').get(id, owner)) as { body: string; media_url: string } | undefined;
  if (!before) throw new InboxError('not_found', 404);
  if (!file && !before.body.trim()) throw new InboxError('invalid_input', 400);
  const { storeSavedMedia } = await import('../saved-reply-media');
  const stored = file ? await storeSavedMedia(file, { app: 'inbox', access: 'user', userId: owner, workspaceId: ws || owner }) : null;
  const res = await getDb()
    .prepare('UPDATE inbox_snippets SET media_url = ?, media_name = ?, media_type = ?, media_size = ?, updated_at = ? WHERE id = ? AND owner_id = ? AND media_url = ?')
    .run(stored?.url ?? '', stored?.name ?? '', stored?.type ?? '', stored?.size ?? 0, nowIso(), id, owner, before.media_url);
  if (res.changes === 0) {
    // Otro cambio entró antes: lo nuevo no queda colgado.
    if (stored) await dropSnippetFile(owner, stored.url);
    throw new InboxError('conflict', 409);
  }
  if (before.media_url) await dropSnippetFile(owner, before.media_url);
}

/**
 * El archivo de un snippet que `owner` puede usar (suyo, o compartido en `ws`): la URL guardada y de quién es, o null.
 */
export async function usableSnippetMedia(owner: string, id: string, ws: string): Promise<{ url: string; owner: string } | null> {
  const r = (await getDb()
    .prepare("SELECT owner_id, media_url FROM inbox_snippets WHERE id = ? AND (owner_id = ? OR (shared = 1 AND workspace_id = ? AND workspace_id != ''))")
    .get(id, owner, ws)) as { owner_id: string; media_url: string } | undefined;
  return r?.media_url ? { url: r.media_url, owner: r.owner_id } : null;
}

// ---------------------------------------------------------------------------
// Envíos programados
// ---------------------------------------------------------------------------

export interface ScheduledRow {
  id: string;
  owner_id: string;
  thread_id: string;
  body: string;
  send_at: string;
  status: ScheduledStatus;
  error: string;
  batch_id: string;
  seq: number;
  delay_s: number;
  media_url: string;
  media_name: string;
  media_type: string;
  /** 'voice': el archivo sale como nota de voz. */
  media_kind: string;
  media_duration: number;
  /** Mensaje (nuestro id) que cita. */
  reply_to: string;
  /** Menciones, JSON `[{ phone, label }]` (lib/wa-compose-mentions.ts). */
  mentions?: string | null;
  /** Correo: 0 sale solo a quien escribió, 1 (o sin la columna todavía) a todos. */
  reply_all?: number | null;
  /** Correo: direcciones que salen en Cco, separadas por comas ('' si nadie). */
  reply_bcc?: string | null;
  /** "Cancelar si responde": desde cuándo cuenta una respuesta (ISO). NULL = sale igual. */
  stop_on_reply_since?: string | null;
  /** Correo: el alias "Enviar como" desde el que sale ('' = la dirección de la cuenta; lib/inbox/send-as.ts). */
  reply_from?: string | null;
}

/**
 * Correo programado: la dirección pedida si es un alias "Enviar como" de la cuenta del hilo ('' = la de la cuenta o
 * nada pedido; en WhatsApp siempre ''). Una dirección que no es de la cuenta: invalid_from.
 */
export async function scheduledFrom(owner: string, thread: Pick<ThreadRow, 'channel' | 'account_id'>, requested: string | undefined): Promise<string> {
  if (thread.channel !== 'gmail' || !requested) return '';
  const from = resolveFrom(requested, sendAsAddresses(await getAccount(owner, thread.account_id)));
  if (from === null) throw new InboxError('invalid_from', 400);
  return from ? from.email : '';
}

/** Las direcciones en Cco de un programado (columna reply_bcc). */
export function scheduledBcc(raw: string | null | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((a) => a.trim().toLowerCase())
    .filter((a) => a.includes('@'))
    .slice(0, 20);
}

export async function listScheduled(owner: string, threadId?: string): Promise<ScheduledDto[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT s.*, t.title AS thread_title, t.handle AS thread_handle, t.channel AS channel FROM inbox_scheduled s JOIN inbox_threads t ON t.id = s.thread_id
       WHERE s.owner_id = ? ${threadId ? 'AND s.thread_id = ?' : ''} AND t.removed_at IS NULL AND s.status IN ('pending','sending','failed','missed')
       ORDER BY s.send_at, s.seq LIMIT 500`,
    )
    .all(...(threadId ? [owner, threadId] : [owner]))) as Array<ScheduledRow & { thread_title: string; thread_handle: string; channel: InboxChannel }>;
  return rows.map((r) => ({
    id: r.id,
    threadId: r.thread_id,
    threadTitle: r.thread_title || r.thread_handle,
    channel: r.channel,
    body: r.body,
    sendAt: r.send_at,
    status: r.status,
    error: r.error,
    batchId: r.batch_id || r.id,
    seq: Number(r.seq ?? 0),
    delaySec: Number(r.delay_s ?? 0),
    mediaName: r.media_name ?? '',
    mediaType: r.media_type ?? '',
    mediaUrl: r.media_url ?? '',
    mediaVoice: r.media_kind === 'voice',
    mediaDuration: Number(r.media_duration ?? 0),
    replyTo: r.reply_to ?? '',
    mentions: cleanWaMentionPicks(r.mentions),
    replyAll: Number(r.reply_all ?? 1) !== 0,
    bcc: scheduledBcc(r.reply_bcc),
    ...(r.reply_from ? { from: r.reply_from } : {}),
    stopOnReply: !!r.stop_on_reply_since,
  }));
}

/**
 * Programa un mensaje. `opts.replyAll: false` (correo): sale solo a quien escribió, como se eligió en el campo de
 * respuesta; sin él, a todos. `opts.bcc` (correo): quienes salen en Cco (moveToBcc). En WhatsApp no cambia nada.
 */
export async function createScheduled(owner: string, threadId: string, body: string, sendAt: string, now = new Date(), opts: { replyAll?: boolean; bcc?: string[]; from?: string; stopOnReply?: boolean } = {}): Promise<ScheduledDto> {
  const thread = await getThreadRow(owner, threadId);
  const text = body.trim().slice(0, LIMITS.message);
  if (!text) throw new InboxError('invalid_input', 400);
  const at = futureIso(sendAt, now);
  const id = newId('ibq');
  const nowS = nowIso(now);
  const from = await scheduledFrom(owner, thread, opts.from);
  await getDb()
    .prepare("INSERT INTO inbox_scheduled (id, owner_id, thread_id, body, send_at, status, created_at, updated_at, reply_all, reply_bcc, stop_on_reply_since, reply_from) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?)")
    .run(id, owner, threadId, text, at, nowS, nowS, thread.channel === 'gmail' && opts.replyAll === false ? 0 : 1, thread.channel === 'gmail' ? scheduledBcc((opts.bcc ?? []).join(',')).join(',') : '', opts.stopOnReply ? nowS : null, from);
  return (await listScheduled(owner, threadId)).find((s) => s.id === id)!;
}

export async function updateScheduled(owner: string, id: string, input: { body?: string; sendAt?: string }, now = new Date()): Promise<void> {
  const sets: string[] = ["status = 'pending'", "error = ''"];
  const args: string[] = [];
  if (input.body !== undefined) {
    const text = input.body.trim().slice(0, LIMITS.message);
    if (!text) throw new InboxError('invalid_input', 400);
    sets.push('body = ?');
    args.push(text);
  }
  if (input.sendAt !== undefined) {
    sets.push('send_at = ?');
    args.push(futureIso(input.sendAt, now));
  }
  const res = await getDb()
    .prepare(`UPDATE inbox_scheduled SET ${sets.join(', ')}, updated_at = ? WHERE id = ? AND owner_id = ? AND status IN ('pending','failed','missed')`)
    .run(...args, nowIso(now), id, owner);
  if (res.changes === 0) throw new InboxError('not_found', 404);
}

export async function cancelScheduled(owner: string, id: string): Promise<void> {
  const res = await getDb()
    .prepare("UPDATE inbox_scheduled SET status = 'cancelled', updated_at = ? WHERE id = ? AND owner_id = ? AND status IN ('pending','failed','missed')")
    .run(nowIso(), id, owner);
  if (res.changes === 0) throw new InboxError('not_found', 404);
}

/**
 * Reclama un programado para mandarlo (compare-and-set: dos corridas nunca
 * mandan el mismo). `force` lo manda aunque no haya llegado la hora (Enviar ya).
 */
export async function claimScheduled(id: string, now: Date, force = false): Promise<ScheduledRow | null> {
  const nowS = nowIso(now);
  const res = await getDb()
    .prepare(
      `UPDATE inbox_scheduled SET status = 'sending', claimed_until = ?, updated_at = ?
       WHERE id = ? AND ${force ? "status IN ('pending','failed','missed')" : "status = 'pending' AND send_at <= ?"}`,
    )
    .run(...(force ? [new Date(now.getTime() + 5 * 60_000).toISOString(), nowS, id] : [new Date(now.getTime() + 5 * 60_000).toISOString(), nowS, id, nowS]));
  if (res.changes === 0) return null;
  return ((await getDb().prepare('SELECT * FROM inbox_scheduled WHERE id = ?').get(id)) as ScheduledRow | undefined) ?? null;
}

export async function finishScheduled(id: string, ok: boolean, error = ''): Promise<void> {
  const now = nowIso();
  await getDb()
    .prepare(`UPDATE inbox_scheduled SET status = ?, error = ?, sent_at = ?, claimed_until = NULL, updated_at = ? WHERE id = ?`)
    .run(ok ? 'sent' : 'failed', error.slice(0, 200), ok ? now : null, now, id);
}

export async function getScheduledOwned(owner: string, id: string): Promise<ScheduledRow> {
  const r = (await getDb().prepare('SELECT * FROM inbox_scheduled WHERE id = ? AND owner_id = ?').get(id, owner)) as ScheduledRow | undefined;
  if (!r) throw new InboxError('not_found', 404);
  return r;
}
