/**
 * Inbox: lo que hace que WhatsApp se vea como WhatsApp. Datos del chat
 * (asunto y foto del grupo, "info" del contacto, participantes), la foto
 * servida con la sesión de la persona, presencia, reacciones y los datos de
 * presentación de cada mensaje. Server-only.
 *
 * La URL de la foto es la del servidor de WhatsApp (vence a las semanas):
 * vive en inbox_threads.avatar_url y nunca llega al navegador. La pantalla
 * pide /api/inbox/avatar/<chat>, que la baja con la sesión de la dueña y la
 * deja en la caché privada del navegador; si venció, se pide una nueva.
 */
import type { InboundEvent, ChatInfo, MemberRole } from '../groups-provider';
import { isLidJid, lidDigits, phoneDigits } from '../groups-provider';
import { contactPhone } from '../wa-contact-phone';
import { cleanEvent } from '../wa-event';
import { quoteKind, quoteName } from '../wa-quote';
import { nextLastReaction } from '../wa-reaction-preview';
import { safeFetch } from '../safe-fetch';
import { getDb } from '../db';
import type { SendOrigin } from '../send-origin';
import { urlsIn } from '../wa-url-end';
import { listAccounts, nowIso, type AccountRow, type ThreadRow } from './core';
import { PRESENCE_CHANGED_SQL, presenceRefreshCutoff } from '../wa-presence-write';
import { InboxError, type MessageReaction, type ParticipantDto, type WaDetailsDto, type WaMessageMeta } from './types';
import { cleanLids, reportedLids, resolveLidMembers } from '../wa-lid-members';
import { waCapsFor, waProviderFor } from './whatsapp';
import { inboxScope, learnFromChatInfo } from './wa-names';
import type { WaPersonCard } from '../wa-person';
import { reactorName, reactorPhone, type WaReactor } from '../wa-reactions';
import { displayName, lookupContacts, phoneForLid, type ContactRow } from '../wa-contacts';

type MessageEvent = Extract<InboundEvent, { type: 'message' }>;

/** Datos de presentación del mensaje (lo que no entra en las columnas). '' si no hay nada. */
export function messageMeta(e: MessageEvent): { meta: string; kind: string } {
  const out: WaMessageMeta = {};
  const info = e.media?.info;
  let kind = '';
  if (info) {
    if (info.width) out.width = info.width;
    if (info.height) out.height = info.height;
    if (info.duration) out.duration = info.duration;
    if (info.ptt || info.kind === 'voice') out.ptt = true;
    if (info.pages) out.pages = info.pages;
    if (info.size) out.size = info.size;
    if (info.mimetype) out.mime = info.mimetype.slice(0, 100);
    if (info.thumbnail && info.thumbnail.length < 24_000) out.thumb = info.thumbnail;
    if (info.viewOnce) out.viewOnce = true;
    if (info.animated) out.animated = true;
    if (info.round && info.kind === 'video') out.round = true;
    if (info.lottie) out.lottie = true;
    if (info.sha && /^[0-9a-f]{64}$/.test(info.sha)) out.sha = info.sha;
    if (info.waveform?.length) out.waveform = info.waveform.slice(0, 64);
    // Un mensaje de video (el redondo): la lista dice "Mensaje de video", como WhatsApp (components/groups/wa/preview-kind.ts).
    kind = out.ptt ? 'voice' : info.kind === 'sticker' ? 'sticker' : info.kind === 'video' && info.animated ? 'gif' : out.round && !out.viewOnce ? 'videoNote' : '';
  }
  if (e.location) {
    out.location = {
      lat: e.location.lat,
      lng: e.location.lng,
      ...(e.location.name ? { name: e.location.name.slice(0, 200) } : {}),
      ...(e.location.address ? { address: e.location.address.slice(0, 300) } : {}),
      ...(e.location.url ? { url: e.location.url.slice(0, 500) } : {}),
      ...(e.location.live ? { live: true } : {}),
    };
    kind = 'location';
  }
  if (e.contacts?.length) {
    out.contacts = e.contacts.slice(0, 20).map((c) => ({ name: (c.name ?? '').slice(0, 120), phones: (c.phones ?? []).slice(0, 5).map((p) => String(p).slice(0, 30)) }));
    kind = 'contact';
  }
  if (e.link) out.link = { url: e.link.url, title: e.link.title, ...(e.link.description ? { description: e.link.description } : {}), ...(e.link.thumbnail ? { thumb: e.link.thumbnail } : {}), ...(e.link.hq ? { hqRef: e.link.hq } : {}) };
  const waEvent = e.waEvent ? cleanEvent(e.waEvent) : null;
  if (waEvent) {
    out.waEvent = waEvent;
    kind = 'event';
  }
  if (e.poll) {
    out.poll = { question: e.poll.question.slice(0, 300), options: e.poll.options.slice(0, 12).map((o) => o.slice(0, 100)), multi: !!e.poll.multi };
    kind = 'poll';
  }
  // A quién menciona (teléfono o "<lid>@lid"): con eso "@<dígitos>" se muestra con el nombre.
  if (e.mentions?.length) out.mentions = e.mentions.filter((m) => typeof m === 'string' && /^\d{5,20}(@lid)?$/.test(m)).slice(0, 50);
  // Cuántas veces se reenvió ("Reenviado muchas veces" desde 5): al reenviarlo, la copia suma uno.
  if (e.forwarded && e.forwardingScore) out.fwd = e.forwardingScore;
  return { meta: Object.keys(out).length ? JSON.stringify(out) : '', kind };
}

// ---------------------------------------------------------------------------
// Reacciones
// ---------------------------------------------------------------------------

/** Lista nueva de reacciones: una por persona (la nueva pisa la anterior; vacío la saca). */
export function applyReaction(list: MessageReaction[], r: { emoji: string; by: string; name: string; at?: string }): MessageReaction[] {
  const rest = list.filter((x) => x.by !== r.by);
  if (!r.emoji) return rest;
  return [...rest, { emoji: r.emoji.slice(0, 16), by: r.by.slice(0, 40), name: r.name.slice(0, 120), ...(r.at ? { at: r.at.slice(0, 40) } : {}) }].slice(-200);
}

function readReactions(raw: string | null | undefined): MessageReaction[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? (v as MessageReaction[]).filter((x) => x && typeof x.emoji === 'string' && typeof x.by === 'string') : [];
  } catch {
    return [];
  }
}

/** Guarda una reacción sobre un mensaje del chat (por id del proveedor). */
interface ReactionTargetRow {
  id: string;
  reactions: string;
  thread_id: string;
  body: string;
  media_type: string;
  media_name: string;
  meta: string | null;
  from_me: number;
  revoked_at: string | null;
}

/**
 * La reacción pasa a la fila de la lista si es lo último del chat, como WhatsApp y Lines (lib/wa-reaction-preview.ts).
 * Compare-and-set sobre el valor leído: dos reacciones a la vez no se pisan (la que pierde no cambia nada).
 */
async function recordInboxLastReaction(msg: ReactionTargetRow, r: { emoji: string; by: string; name: string; at?: string }): Promise<void> {
  const db = getDb();
  const thread = (await db.prepare('SELECT last_reaction, last_message_at FROM inbox_threads WHERE id = ?').get(msg.thread_id)) as
    | { last_reaction: string | null; last_message_at: string | null }
    | undefined;
  if (!thread) return;
  let meta: { ptt?: boolean; animated?: boolean; poll?: { question?: string }; waEvent?: { name?: string }; location?: { name?: string; address?: string }; contacts?: Array<{ name?: string }> } = {};
  try {
    meta = msg.meta ? (JSON.parse(msg.meta) as typeof meta) : {};
  } catch {
    meta = {};
  }
  const src = { mediaType: msg.media_type, ptt: !!meta.ptt, animated: !!meta.animated, poll: meta.poll ?? null, waEvent: meta.waEvent ?? null, location: meta.location ?? null, contacts: Array.isArray(meta.contacts) ? meta.contacts : null };
  const kind = msg.revoked_at ? 'deleted' : quoteKind(src);
  // Sin texto: lo que nombra al mensaje (la pregunta, el lugar, el contacto, el archivo) o, si no, su tipo.
  const body = msg.revoked_at ? '' : msg.body.trim() || quoteName(src) || (kind === 'document' ? msg.media_name.trim() : '');
  const next = nextLastReaction(
    thread.last_reaction,
    { emoji: r.emoji, by: r.by === 'me' ? 'me' : r.by, name: r.name, at: r.at || nowIso(), target: { body, kind, fromMe: msg.from_me === 1 } },
    thread.last_message_at,
  );
  if (next === undefined) return;
  await db.prepare('UPDATE inbox_threads SET last_reaction = ? WHERE id = ? AND last_reaction IS ?').run(next, msg.thread_id, thread.last_reaction);
}

/** Qué emoji tiene puesto cada uno (sin la hora): si no cambia, el eco o un reintento no es una reacción nueva. */
function reactionSignature(list: MessageReaction[]): string {
  return JSON.stringify(list.map((x) => [x.by, x.emoji]).sort());
}

/**
 * Para los webhooks de reacciones (lib/inbox/webhooks.ts): quién es la dueña de la cuenta, si la reacción es propia
 * y, si salió de acá, desde dónde (lib/send-origin.ts). Sin esto no avisa.
 */
export interface ReactionNotify {
  owner: string;
  fromMe: boolean;
  origin?: SendOrigin;
}

export async function storeReaction(
  account: Pick<AccountRow, 'id'>,
  chatId: string,
  target: string,
  r: { emoji: string; by: string; name: string; at?: string },
  notify?: ReactionNotify,
): Promise<boolean> {
  const db = getDb();
  const row = (await db
    .prepare(
      `SELECT m.id, m.reactions, m.thread_id, m.body, m.media_type, m.media_name, m.meta, m.from_me, m.revoked_at
       FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id WHERE t.account_id = ? AND t.external_id = ? AND m.external_id = ?`,
    )
    .get(account.id, chatId, target)) as ReactionTargetRow | undefined;
  if (!row) return false;
  const next = applyReaction(readReactions(row.reactions), r);
  // Compare-and-set sobre el valor leído: dos reacciones a la vez no se pisan (la segunda reintenta).
  for (let i = 0; i < 3; i++) {
    const changed = reactionSignature(next) !== reactionSignature(readReactions(row.reactions));
    const res = await db.prepare('UPDATE inbox_messages SET reactions = ? WHERE id = ? AND reactions = ?').run(JSON.stringify(next), row.id, row.reactions);
    if (res.changes) {
      await recordInboxLastReaction(row, r);
      // Una sola vez por cambio: el eco de la propia o un reintento dejan el mismo emoji y no avisan.
      if (notify && changed) await notifyReaction(account, row, r, notify);
      return true;
    }
    const fresh = (await db.prepare('SELECT reactions FROM inbox_messages WHERE id = ?').get(row.id)) as { reactions: string } | undefined;
    if (!fresh) return false;
    row.reactions = fresh.reactions;
    next.splice(0, next.length, ...applyReaction(readReactions(fresh.reactions), r));
  }
  return false;
}

async function notifyReaction(
  account: Pick<AccountRow, 'id'>,
  row: ReactionTargetRow,
  r: { emoji: string; by: string; name: string; at?: string },
  n: ReactionNotify,
): Promise<void> {
  try {
    const thread = (await getDb()
      .prepare('SELECT id, owner_id, account_id, channel, kind, title, handle FROM inbox_threads WHERE id = ? AND account_id = ? AND owner_id = ?')
      .get(row.thread_id, account.id, n.owner)) as Pick<ThreadRow, 'id' | 'owner_id' | 'account_id' | 'channel' | 'kind' | 'title' | 'handle'> | undefined;
    if (!thread) return;
    const { emitInboxReactionLater } = await import('./webhooks');
    emitInboxReactionLater({
      thread,
      messageId: row.id,
      messageFromMe: row.from_me === 1,
      emoji: r.emoji,
      fromMe: n.fromMe,
      by: r.by,
      name: r.name,
      at: r.at || nowIso(),
      ...(n.origin ? { origin: n.origin } : {}),
    });
  } catch {
    // Avisar nunca rompe la reacción.
  }
}

// ---------------------------------------------------------------------------
// Presencia
// ---------------------------------------------------------------------------

/**
 * Escribiendo, grabando, en línea o se fue (con la hora de "últ. vez"). El mismo aviso repetido (WhatsApp lo
 * manda cada pocos segundos) no se reescribe hasta que su hora queda vieja (lib/wa-presence-write.ts).
 * Devuelve si escribió.
 */
export async function storePresence(account: Pick<AccountRow, 'id'>, e: Extract<InboundEvent, { type: 'presence' }>, now = new Date()): Promise<boolean> {
  const at = nowIso(now);
  const who = e.who ?? '';
  const res = await getDb()
    .prepare(
      `UPDATE inbox_threads SET presence = ?, presence_who = ?, presence_at = ?,
         last_seen_at = CASE WHEN ? = 'unavailable' THEN ? ELSE last_seen_at END
       WHERE account_id = ? AND external_id = ? AND ${PRESENCE_CHANGED_SQL}`,
    )
    .run(e.state, who, at, e.state, at, account.id, e.chatId, e.state, who, presenceRefreshCutoff(e.state, now));
  return res.changes > 0;
}

// ---------------------------------------------------------------------------
// Datos del chat (nombre, foto, info, participantes)
// ---------------------------------------------------------------------------

export interface ThreadInfo {
  about: string;
  participants: Array<{ phone: string; role: MemberRole }>;
  /** Grupo: quienes solo se ven por su lid (dígitos, sin teléfono a la vista). Se mencionan por su nombre (lib/wa-lid-members.ts). */
  lids?: string[];
  size: number;
  createdAt: number | null;
  isBusiness: boolean;
  /** Bloqueado desde Inbox (WhatsApp no avisa el estado a los dispositivos vinculados). */
  blocked?: boolean;
  /** Grupo: solo los admins mandan mensajes. */
  announce?: boolean;
  /** Grupo: solo los admins editan la info (nombre, descripción, foto, mensajes temporales). */
  locked?: boolean;
  /** Grupo: mensajes temporales en segundos (0 apagados). */
  ephemeral?: number;
}

export function parseThreadInfo(raw: string | undefined | null): ThreadInfo {
  const empty: ThreadInfo = { about: '', participants: [], size: 0, createdAt: null, isBusiness: false, blocked: false };
  if (!raw) return empty;
  try {
    const v = JSON.parse(raw) as Partial<ThreadInfo>;
    return {
      about: typeof v.about === 'string' ? v.about : '',
      participants: Array.isArray(v.participants) ? v.participants.filter((p) => p && typeof p.phone === 'string') : [],
      ...(Array.isArray(v.lids) && v.lids.length ? { lids: cleanLids(v.lids) } : {}),
      size: Number(v.size) || 0,
      createdAt: Number(v.createdAt) || null,
      isBusiness: v.isBusiness === true,
      blocked: v.blocked === true,
      ...(typeof v.announce === 'boolean' ? { announce: v.announce } : {}),
      ...(typeof v.locked === 'boolean' ? { locked: v.locked } : {}),
      ...(Number.isFinite(Number(v.ephemeral)) && v.ephemeral !== undefined && v.ephemeral !== null ? { ephemeral: Math.max(0, Number(v.ephemeral)) } : {}),
    };
  } catch {
    return empty;
  }
}

/** Cada cuánto se vuelven a pedir los datos de un chat (la foto de WhatsApp vence a las semanas). */
export const INFO_TTL_MS = 3 * 86_400_000;

/**
 * Pide los datos del chat al servidor y los guarda. En un grupo el asunto
 * siempre pisa el nombre (lo cambian en WhatsApp); en un 1:1 solo llena un
 * nombre vacío o que era el teléfono (el que puso la persona a mano queda).
 */
export async function applyChatInfo(thread: Pick<ThreadRow, 'id' | 'kind' | 'title' | 'handle'> & { info?: string }, info: ChatInfo, now = new Date()): Promise<void> {
  const db = getDb();
  const name = info.name.trim().slice(0, 200);
  const keepTitle = thread.kind === 'group' ? !name : !name || (thread.title && thread.title !== thread.handle);
  const before = parseThreadInfo(thread.info);
  // Los participantes por lid: los que dio el servidor o, si esta vez no vinieron (un cambio de miembros armado acá), los de antes.
  const lids = thread.kind === 'group' ? (reportedLids(info) ?? before.lids ?? []) : [];
  // Los ajustes del grupo: los que diga WhatsApp; si no los dice, quedan los que ya sabíamos (de un aviso o de acá).
  const announce = info.announce ?? before.announce;
  const locked = info.locked ?? before.locked;
  const ephemeral = info.ephemeral ?? before.ephemeral;
  const stored: ThreadInfo = {
    about: info.about.slice(0, 2000),
    participants: (info.participants ?? []).slice(0, 2000),
    ...(lids.length ? { lids } : {}),
    size: info.size ?? info.participants?.length ?? 0,
    createdAt: info.createdAt ?? null,
    isBusiness: !!info.isBusiness,
    // Lo que se marcó desde acá queda (el servidor no lo informa).
    blocked: before.blocked,
    ...(announce !== undefined ? { announce } : {}),
    ...(locked !== undefined ? { locked } : {}),
    ...(ephemeral !== undefined ? { ephemeral } : {}),
  };
  await db
    .prepare(`UPDATE inbox_threads SET avatar_url = ?, info = ?, info_at = ?${keepTitle ? '' : ', title = ?'} WHERE id = ?`)
    .run(...([info.pictureUrl.slice(0, 2000), JSON.stringify(stored), nowIso(now), ...(keepTitle ? [] : [name]), thread.id] as string[]));
}

/** Pide y guarda los datos de un chat. Devuelve false si el servidor no los dio. */
export async function refreshChatInfo(account: AccountRow, thread: ThreadRow, now = new Date()): Promise<boolean> {
  if (thread.channel !== 'whatsapp' || account.status !== 'connected') return false;
  let info: ChatInfo | null = null;
  try {
    const p = waProviderFor(account);
    if (!p.chatInfo) return false;
    info = await p.chatInfo(thread.external_id);
  } catch {
    info = null;
  }
  if (!info) {
    // Igual se marca la hora: no se reintenta en cada corrida un chat que el servidor no conoce.
    await getDb().prepare('UPDATE inbox_threads SET info_at = ? WHERE id = ?').run(nowIso(now), thread.id);
    return false;
  }
  await applyChatInfo(thread, info, now);
  // Un grupo vacío: el aviso de creación con la hora y el creador de WhatsApp (su lugar en la lista; lib/wa-group-system.ts).
  if (thread.kind === 'group' && !thread.last_message_at && info.createdAt) {
    const { inboxCreatedFromInfo } = await import('../wa-group-system');
    await inboxCreatedFromInfo(account, thread, info).catch(() => false);
  }
  // La libreta aprende del grupo (lid ↔ teléfono y nombres de los participantes) o del contacto (nombre e info).
  await learnFromChatInfo(account, thread.external_id, info).catch(() => null);
  return true;
}

/** ¿Algún chat de la cuenta sin datos o con datos vencidos? Dos búsquedas por idx_inbox_threads_info (una fila cada una). */
export async function hasStaleInfo(accountId: string, stale: string): Promise<boolean> {
  const row = (await getDb()
    .prepare(
      `SELECT EXISTS (SELECT 1 FROM inbox_threads WHERE account_id = ? AND info_at IS NULL)
           OR EXISTS (SELECT 1 FROM inbox_threads WHERE account_id = ? AND info_at < ?) AS due`,
    )
    .get(accountId, accountId, stale)) as { due: number } | undefined;
  return Number(row?.due ?? 0) === 1;
}

/**
 * Chats que necesitan datos: grupos sin asunto primero, después los que
 * nunca se pidieron y los vencidos, los más recientes antes. Cada chat se
 * reclama con compare-and-set sobre info_at (dos corridas no piden el mismo).
 */
export async function refreshStaleInfo(account: AccountRow, opts: { now?: Date; deadline?: number; limit?: number; ids?: string[] } = {}): Promise<number> {
  if (account.kind !== 'whatsapp' || account.status !== 'connected') return 0;
  const now = opts.now ?? new Date();
  const deadline = opts.deadline ?? Date.now() + 10_000;
  const db = getDb();
  const stale = new Date(now.getTime() - INFO_TTL_MS).toISOString();
  const byIds = opts.ids?.length ? ` AND id IN (${opts.ids.map(() => '?').join(',')})` : '';
  // El cron pasa cada minuto: si ningún chat de la cuenta tiene datos por pedir o vencidos, no se leen sus chats.
  if (!byIds && !(await hasStaleInfo(account.id, stale))) return 0;
  const rows = (await db
    .prepare(
      `SELECT * FROM inbox_threads WHERE account_id = ? AND channel = 'whatsapp' AND (info_at IS NULL OR info_at < ?)${byIds}
       ORDER BY (kind = 'group' AND title = '') DESC, (info_at IS NULL) DESC, COALESCE(last_message_at, created_at) DESC LIMIT ?`,
    )
    .all(account.id, stale, ...(opts.ids ?? []), Math.min(opts.limit ?? 40, 200))) as unknown as ThreadRow[];
  let n = 0;
  for (const t of rows) {
    if (Date.now() > deadline) break;
    const claim = await db
      .prepare('UPDATE inbox_threads SET info_at = ? WHERE id = ? AND (info_at IS NULL OR info_at = ?)')
      .run(nowIso(now), t.id, t.info_at ?? null);
    if (!claim.changes) continue;
    if (await refreshChatInfo(account, t, now)) n++;
  }
  return n;
}

/** Cron: datos de los chats de todas las cuentas conectadas, en tandas. */
export async function refreshAllStaleInfo(now = new Date(), deadline = Date.now() + 15_000): Promise<number> {
  const accounts = (await getDb()
    .prepare("SELECT * FROM inbox_accounts WHERE kind = 'whatsapp' AND status = 'connected' ORDER BY updated_at LIMIT 20")
    .all()) as unknown as AccountRow[];
  let n = 0;
  for (const a of accounts) {
    if (Date.now() > deadline) break;
    n += await refreshStaleInfo(a, { now, deadline, limit: 40 }).catch(() => 0);
  }
  return n;
}

/** Al listar: los chats a la vista que todavía no tienen datos (para pedirlos después de responder). */
export async function refreshVisible(owner: string, threadIds: string[]): Promise<void> {
  if (!threadIds.length) return;
  const account = (await listAccounts(owner)).find((a) => a.kind === 'whatsapp' && a.status === 'connected');
  if (!account) return;
  await refreshStaleInfo(account, { ids: threadIds.slice(0, 30), limit: 30, deadline: Date.now() + 20_000 });
}

// ---------------------------------------------------------------------------
// Foto
// ---------------------------------------------------------------------------

const AVATAR_HOSTS = /(^|\.)(whatsapp\.net|fbcdn\.net|whatsapp\.com)$/i;
const AVATAR_MAX = 2 * 1024 * 1024;

/** data:image/...;base64 (solo el proveedor falso) → bytes. */
function fromDataUrl(url: string): { data: Buffer; mime: string } | null {
  const m = /^data:(image\/(?:png|jpeg|webp|svg\+xml));base64,([a-z0-9+/=]+)$/i.exec(url);
  if (!m) return null;
  const data = Buffer.from(m[2], 'base64');
  return data.length && data.length <= AVATAR_MAX ? { data, mime: m[1].toLowerCase() } : null;
}

async function download(url: string): Promise<{ data: Buffer; mime: string } | 'expired' | null> {
  if (url.startsWith('data:')) return fromDataUrl(url);
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    return null;
  }
  if (!AVATAR_HOSTS.test(host)) return null;
  let res: Response;
  try {
    res = await safeFetch(url, { headers: { accept: 'image/*' } }, 8000);
  } catch {
    return null;
  }
  if (res.status === 403 || res.status === 404 || res.status === 410) return 'expired';
  if (!res.ok || !res.body) return null;
  const mime = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (!/^image\/(jpeg|png|webp)$/.test(mime)) return null;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    total += value.byteLength;
    if (total > AVATAR_MAX) {
      await reader.cancel().catch(() => null);
      return null;
    }
    chunks.push(value);
  }
  return { data: Buffer.concat(chunks), mime };
}

/**
 * Cambió la foto guardada de la persona de un 1:1 (lib/wa-contact-pictures.ts): sube la versión del chat
 * (la lista y el chat no responden 304) y avisa a las pantallas abiertas. Solo ids.
 */
export async function noteThreadPicture(thread: Pick<ThreadRow, 'id' | 'owner_id'>): Promise<void> {
  const db = getDb();
  await db.prepare('UPDATE inbox_threads SET rev = rev + 1 WHERE id = ?').run(thread.id);
  await db.prepare("INSERT INTO wa_live_events (app, scope_id, chat_id) VALUES ('inbox', ?, ?)").run(thread.owner_id, thread.id);
}

/** La foto de un chat de la persona. Si la URL venció, pide una nueva una vez. */
export async function avatarFor(owner: string, threadId: string): Promise<{ data: Buffer; mime: string }> {
  const db = getDb();
  const thread = (await db.prepare('SELECT * FROM inbox_threads WHERE id = ? AND owner_id = ? AND removed_at IS NULL').get(threadId, owner)) as ThreadRow | undefined;
  if (!thread || thread.channel !== 'whatsapp' || !thread.avatar_url) throw new InboxError('not_found', 404);
  const first = await download(thread.avatar_url);
  if (first && first !== 'expired') return first;
  if (first === 'expired') {
    const account = (await db.prepare('SELECT * FROM inbox_accounts WHERE id = ? AND owner_id = ?').get(thread.account_id, owner)) as AccountRow | undefined;
    if (account && (await refreshChatInfo(account, thread))) {
      const fresh = (await db.prepare('SELECT avatar_url FROM inbox_threads WHERE id = ?').get(thread.id)) as { avatar_url: string } | undefined;
      const again = fresh?.avatar_url ? await download(fresh.avatar_url) : null;
      if (again && again !== 'expired') return again;
    }
  }
  throw new InboxError('not_found', 404);
}

// ---------------------------------------------------------------------------
// Participantes de un grupo con nombre
// ---------------------------------------------------------------------------

/** Info del contacto o del grupo para la conversación y el panel (sin pedir nada al servidor). */
export async function waDetails(owner: string, thread: ThreadRow, account: AccountRow): Promise<WaDetailsDto> {
  const info = parseThreadInfo(thread.info);
  const myPhone = phoneDigits(account.address);
  // Lo que no depende entre sí va junto (en Turso cada consulta es una ida y vuelta).
  // Los grupos en común no van acá: recorren la info de cada grupo de la cuenta y frenaban abrir un 1:1. El panel
  // de info los pide aparte (threadCommonGroups, ?part=common).
  const [participants, phone] = await Promise.all([
    thread.kind === 'group' ? groupParticipants(owner, thread, myPhone).then((l) => l.slice(0, 1000)) : Promise.resolve([]),
    thread.kind === 'dm' ? threadPhone(owner, thread) : Promise.resolve(''),
  ]);
  // Quienes solo se ven por su lid: se mencionan por su nombre, nunca con un teléfono (lib/wa-lid-members.ts).
  const lidMembers =
    thread.kind === 'group' && info.lids?.length
      ? await resolveLidMembers({ app: 'inbox', accountId: thread.account_id, ownerId: owner }, info.lids, { phones: new Set(participants.map((p) => p.phone)), selfPhone: myPhone }).catch(() => [])
      : [];
  return {
    about: info.about,
    size: info.size,
    createdAt: info.createdAt ? new Date(info.createdAt * 1000).toISOString() : null,
    isBusiness: info.isBusiness,
    myPhone,
    participants,
    ...(lidMembers.length ? { lidMembers } : {}),
    infoAt: thread.info_at ?? null,
    blocked: !!info.blocked,
    phone,
    ...(thread.kind === 'group' ? { settings: (await import('./wa-group-members')).groupSettingsOf(thread, account) } : {}),
    // Un chat 1:1: los mensajes temporales y si el servidor de WhatsApp de la cuenta los cambia.
    ...(thread.kind === 'dm' ? { ephemeral: { seconds: info.ephemeral ?? 0, supported: !!waCapsFor(account)?.chatEphemeral } } : {}),
  };
}

/** El teléfono de un chat 1:1 para la ficha: el guardado o, si el chat es por lid, el que la libreta conoce. */
async function threadPhone(owner: string, thread: Pick<ThreadRow, 'handle' | 'external_id' | 'account_id'>): Promise<string> {
  const lid = isLidJid(thread.external_id) ? lidDigits(thread.external_id) : '';
  const lidPhone = lid && !thread.handle ? await phoneForLid(inboxScope({ id: thread.account_id, owner_id: owner }), lid).catch(() => '') : '';
  return contactPhone({ phone: thread.handle, chatId: thread.external_id, lidPhone });
}

/**
 * Los grupos en común de un chat 1:1 de la persona, para el panel de info (aparte de abrir el chat). Un grupo o
 * un chat de correo: ninguno. Un chat que no es de la persona: 404.
 */
export async function threadCommonGroups(owner: string, threadId: string): Promise<NonNullable<WaDetailsDto['commonGroups']>> {
  const thread = (await getDb()
    .prepare('SELECT handle, account_id, kind, channel FROM inbox_threads WHERE id = ? AND owner_id = ? AND removed_at IS NULL')
    .get(threadId, owner)) as Pick<ThreadRow, 'handle' | 'account_id' | 'kind' | 'channel'> | undefined;
  if (!thread) throw new InboxError('not_found', 404);
  if (thread.channel !== 'whatsapp' || thread.kind !== 'dm' || !thread.handle) return [];
  return commonGroups(owner, thread);
}

/** Grupos en común: los grupos de la cuenta donde está este teléfono (según los participantes guardados). */
async function commonGroups(owner: string, thread: Pick<ThreadRow, 'handle' | 'account_id'>): Promise<NonNullable<WaDetailsDto['commonGroups']>> {
  const phone = phoneDigits(thread.handle);
  if (!phone) return [];
  const rows = (await getDb()
    .prepare(
      `SELECT id, title, avatar_url FROM inbox_threads WHERE owner_id = ? AND account_id = ? AND kind = 'group' AND removed_at IS NULL AND info LIKE ? ESCAPE '\\'
       ORDER BY COALESCE(last_message_at, created_at) DESC LIMIT 30`,
    )
    .all(owner, thread.account_id, `%"phone":"${phone}"%`)) as Array<{ id: string; title: string; avatar_url: string }>;
  return rows.map((r) => ({ id: r.id, title: r.title, avatar: r.avatar_url ? `/api/inbox/avatar/${r.id}` : '' }));
}

/**
 * La ficha de una persona de un grupo (al tocar su foto o su nombre): nombre,
 * foto, "info", su rol en el grupo, el chat 1:1 si existe (con lo compartido,
 * silencio y bloqueo) y los grupos en común. Sin pedir nada al servidor.
 */
export async function personCard(owner: string, groupId: string, rawPhone: string): Promise<WaPersonCard> {
  const db = getDb();
  const group = (await db.prepare('SELECT * FROM inbox_threads WHERE id = ? AND owner_id = ? AND removed_at IS NULL').get(groupId, owner)) as ThreadRow | undefined;
  if (!group || group.channel !== 'whatsapp' || group.kind !== 'group') throw new InboxError('not_found', 404);
  const phone = phoneDigits(rawPhone);
  if (!/^\d{8,15}$/.test(phone)) throw new InboxError('invalid_input', 400);
  const account = (await db.prepare('SELECT * FROM inbox_accounts WHERE id = ? AND owner_id = ?').get(group.account_id, owner)) as AccountRow | undefined;
  if (!account) throw new InboxError('not_found', 404);
  const me = phoneDigits(account.address) === phone;
  const role = parseThreadInfo(group.info).participants.find((p) => phoneDigits(p.phone) === phone)?.role ?? null;
  const contact = (await lookupContacts(inboxScope(account), [phone]).catch(() => new Map<string, ContactRow>())).get(phone);
  const dm = (await db
    .prepare("SELECT id, title, avatar_url, muted_until, info FROM inbox_threads WHERE owner_id = ? AND account_id = ? AND kind = 'dm' AND handle = ? AND removed_at IS NULL ORDER BY last_message_at DESC LIMIT 1")
    .get(owner, account.id, phone)) as { id: string; title: string; avatar_url: string; muted_until: string | null; info: string } | undefined;
  const sent = dm
    ? undefined
    : ((await db
        .prepare("SELECT sender_name FROM inbox_messages WHERE thread_id = ? AND from_me = 0 AND sender_handle = ? AND sender_name <> '' ORDER BY sent_at DESC LIMIT 1")
        .get(group.id, phone)) as { sender_name: string } | undefined);
  const counts = dm
    ? ((await db
        .prepare(
          `SELECT
             SUM(CASE WHEN media_type IN ('image', 'video') AND media_ref <> '' AND revoked_at IS NULL THEN 1 ELSE 0 END) AS media,
             SUM(CASE WHEN media_type = 'document' AND revoked_at IS NULL THEN 1 ELSE 0 END) AS docs,
             SUM(CASE WHEN (body LIKE '%http://%' OR body LIKE '%https://%') AND revoked_at IS NULL THEN 1 ELSE 0 END) AS links,
             SUM(CASE WHEN starred_at IS NOT NULL THEN 1 ELSE 0 END) AS starred
           FROM inbox_messages WHERE thread_id = ? AND owner_id = ? AND hidden_at IS NULL`,
        )
        .get(dm.id, owner)) as { media: number | null; docs: number | null; links: number | null; starred: number | null } | undefined)
    : undefined;
  const dmInfo = dm ? parseThreadInfo(dm.info) : null;
  const groups = (await commonGroups(owner, { handle: phone, account_id: account.id })).filter((g) => g.id !== group.id);
  let canBlock = false;
  if (dm && !me && account.status === 'connected') {
    try {
      canBlock = !!waProviderFor(account).blockContact;
    } catch {
      canBlock = false;
    }
  }
  return {
    phone,
    name: me ? '' : (dm?.title && dm.title !== phone ? dm.title : '') || displayName(contact) || sent?.sender_name || '',
    about: contact?.about || dmInfo?.about || '',
    picture: contact?.picture || (dm?.avatar_url ? `/api/inbox/avatar/${dm.id}` : ''),
    role,
    me,
    dm: dm ? { id: dm.id, muted: !!(dm.muted_until && dm.muted_until > new Date().toISOString()), blocked: !!dmInfo?.blocked } : null,
    shared: { media: Number(counts?.media ?? 0), docs: Number(counts?.docs ?? 0), links: Number(counts?.links ?? 0), starred: Number(counts?.starred ?? 0) },
    commonGroups: groups.map((g) => ({ id: g.id, name: g.title, picture: g.avatar })),
    canBlock,
  };
}

/**
 * Quién reaccionó a uno o más mensajes del chat (un álbum son varios), para el
 * cuadro de reacciones: el nombre de la libreta (o el del chat 1:1 con esa
 * persona), si no el de perfil; la foto guardada y el teléfono.
 */
export async function reactionDetails(owner: string, threadId: string, messageIds: string[]): Promise<WaReactor[]> {
  const db = getDb();
  const thread = (await db.prepare('SELECT * FROM inbox_threads WHERE id = ? AND owner_id = ?').get(threadId, owner)) as ThreadRow | undefined;
  if (!thread || thread.channel !== 'whatsapp') throw new InboxError('not_found', 404);
  const ids = [...new Set(messageIds.filter((x) => typeof x === 'string' && x))].slice(0, 30);
  if (!ids.length) return [];
  const rows = (await db
    .prepare(`SELECT id, reactions FROM inbox_messages WHERE thread_id = ? AND owner_id = ? AND id IN (${ids.map(() => '?').join(',')})`)
    .all(thread.id, owner, ...ids)) as Array<{ id: string; reactions: string | null }>;
  const list = rows.flatMap((r) => readReactions(r.reactions).filter((x) => x.emoji).map((x) => ({ ...x, messageId: r.id })));
  const digitsOf = (by: string) => (by === 'me' ? '' : by.replace(/@.*$/, '').replace(/\D/g, ''));
  const keys = [...new Set(list.map((r) => digitsOf(r.by)).filter(Boolean))];
  const people = await inboxPeople(owner, thread.account_id, keys, new Map(list.filter((r) => r.name).map((r) => [digitsOf(r.by), r.name ?? ''])));
  return list.map((r): WaReactor => {
    const base = { messageId: r.messageId, emoji: r.emoji, ...(r.at ? { at: r.at } : {}) };
    if (r.by === 'me') return { ...base, me: true, name: '', pushName: false, phone: '', picture: '' };
    const p = people.get(digitsOf(r.by)) ?? { name: '', pushName: false, phone: '', picture: '' };
    return { ...base, me: false, ...p };
  });
}

/** Una persona de un chat de Inbox como la muestran los cuadros de reacciones y de Info del mensaje. */
export interface InboxPersonLite {
  name: string;
  pushName: boolean;
  phone: string;
  masked?: true;
  picture: string;
}

/**
 * Nombre (el de la libreta o el del chat 1:1 con esa persona; si no, el de
 * perfil), teléfono y foto de personas de una cuenta, por los dígitos de su
 * teléfono o de su lid. `seen`: el nombre con el que se las vio (una reacción).
 * `lids`: claves que se sabe que son lids (sin teléfono en la libreta, no se muestran como teléfono).
 */
export async function inboxPeople(owner: string, accountId: string, keys: string[], seen?: Map<string, string>, lids?: ReadonlySet<string>): Promise<Map<string, InboxPersonLite>> {
  const out = new Map<string, InboxPersonLite>();
  const uniq = [...new Set(keys.filter(Boolean))].slice(0, 2000);
  if (!uniq.length) return out;
  const db = getDb();
  const contacts = await lookupContacts(inboxScope({ id: accountId, owner_id: owner }), uniq).catch(() => new Map<string, ContactRow>());
  const phones = [...new Set(uniq.map((k) => contacts.get(k)?.phone || k))];
  // El chat 1:1 con cada persona: su nombre (puesto en la app o de la libreta) y su foto.
  const dmBy = new Map<string, { id: string; title: string; handle: string; avatar_url: string | null }>();
  for (let i = 0; i < phones.length; i += 200) {
    const chunk = phones.slice(i, i + 200);
    const dms = (await db
      .prepare(
        `SELECT id, title, handle, avatar_url FROM inbox_threads WHERE owner_id = ? AND account_id = ? AND kind = 'dm' AND handle IN (${chunk.map(() => '?').join(',')})
         ORDER BY last_message_at DESC`,
      )
      .all(owner, accountId, ...chunk)) as Array<{ id: string; title: string; handle: string; avatar_url: string | null }>;
    for (const d of dms) if (!dmBy.has(d.handle)) dmBy.set(d.handle, d);
  }
  for (const key of uniq) {
    const c = contacts.get(key);
    // Un lid que la libreta conoce: su teléfono. Uno que no conoce no es un teléfono.
    const digits = c?.phone || ((c && c.lid === key) || lids?.has(key) ? '' : key);
    const dm = digits ? dmBy.get(digits) : undefined;
    const { name, pushName } = reactorName({ saved: [c?.saved_name, dm?.title], push: [c?.push_name, seen?.get(key)] });
    out.set(key, { name, pushName, ...reactorPhone(digits, false), picture: c?.picture || (dm?.avatar_url ? `/api/inbox/avatar/${dm.id}` : '') });
  }
  return out;
}

export type SharedKind = 'media' | 'docs' | 'links' | 'starred';

/** Lo compartido en el chat para el panel de info: fotos y videos, documentos, links o destacados (lo más nuevo primero). */
export async function sharedContent(owner: string, threadId: string, kind: SharedKind): Promise<
  Array<{ id: string; mediaType: string; mediaName: string; body: string; sentAt: string; fromMe: boolean; senderName: string; senderHandle: string; size?: number; urls?: string[] }>
> {
  const thread = (await getDb().prepare('SELECT id, account_id, channel FROM inbox_threads WHERE id = ? AND owner_id = ? AND removed_at IS NULL').get(threadId, owner)) as
    | { id: string; account_id: string; channel: string }
    | undefined;
  if (!thread) throw new InboxError('not_found', 404);
  const where =
    kind === 'media'
      ? "media_type IN ('image', 'video') AND media_ref <> '' AND revoked_at IS NULL"
      : kind === 'docs'
        ? "media_type = 'document' AND revoked_at IS NULL"
        : kind === 'links'
          ? "(body LIKE '%http://%' OR body LIKE '%https://%') AND revoked_at IS NULL"
          : 'starred_at IS NOT NULL';
  const rows = (await getDb()
    .prepare(
      `SELECT id, media_type, media_name, body, sent_at, from_me, sender_name, sender_handle, meta FROM inbox_messages
       WHERE thread_id = ? AND owner_id = ? AND hidden_at IS NULL AND ${where} ORDER BY ${kind === 'starred' ? 'starred_at' : 'sent_at'} DESC LIMIT 120`,
    )
    .all(threadId, owner)) as Array<{ id: string; media_type: string; media_name: string; body: string; sent_at: string; from_me: number; sender_name: string; sender_handle: string; meta: string }>;
  const metas = rows.map((r) => {
    try {
      return r.meta ? (JSON.parse(r.meta) as { size?: number; mentions?: unknown }) : {};
    } catch {
      return {};
    }
  });
  // "@<dígitos>" → "@Nombre" (destacados, pies de foto), antes de cortar el texto.
  let bodies = rows.map((r) => r.body);
  if (thread.channel === 'whatsapp' && bodies.some((b) => b.includes('@'))) {
    const { resolveTextMentions, someoneWord } = await import('../wa-contacts');
    bodies = await resolveTextMentions(
      'inbox',
      rows.map((r, i) => ({ accountId: r.body.includes('@') ? thread.account_id : '', text: r.body, mentions: metas[i].mentions })),
      { someone: () => someoneWord(owner), phoneNames: (await import('../wa-lid-members')).inboxPhoneNames(owner) },
    ).catch(() => bodies);
  }
  return rows.map((r, i) => {
    const size = metas[i].size;
    return {
      id: r.id,
      mediaType: r.media_type,
      mediaName: r.media_name,
      body: bodies[i].slice(0, 500),
      sentAt: r.sent_at,
      fromMe: r.from_me === 1,
      senderName: r.sender_name,
      senderHandle: r.sender_handle,
      ...(size ? { size } : {}),
      ...(kind === 'links' ? { urls: urlsIn(r.body).slice(0, 5) } : {}),
    };
  });
}

/**
 * Presencia propia (como WhatsApp Web): al abrir el chat se suscribe a la del
 * otro ("pausa", sin avisar nada), y mientras se escribe o graba se manda
 * "escribiendo" o "grabando" por unos segundos.
 */
export async function sendMyPresence(owner: string, threadId: string, state: 'composing' | 'recording' | 'paused'): Promise<void> {
  const db = getDb();
  const thread = (await db.prepare('SELECT * FROM inbox_threads WHERE id = ? AND owner_id = ? AND removed_at IS NULL').get(threadId, owner)) as ThreadRow | undefined;
  if (!thread) throw new InboxError('not_found', 404);
  if (thread.channel !== 'whatsapp') return;
  const account = (await db.prepare('SELECT * FROM inbox_accounts WHERE id = ? AND owner_id = ?').get(thread.account_id, owner)) as AccountRow | undefined;
  if (!account || account.status !== 'connected') return;
  const p = waProviderFor(account);
  if (!p.sendPresence) return;
  await p.sendPresence(thread.external_id, state, state === 'paused' ? 0 : 4000).catch(() => null);
}

/** Bloquear o desbloquear el contacto en WhatsApp (solo chats 1:1). */
export async function setBlocked(owner: string, threadId: string, block: boolean): Promise<void> {
  const db = getDb();
  const thread = (await db.prepare('SELECT * FROM inbox_threads WHERE id = ? AND owner_id = ? AND removed_at IS NULL').get(threadId, owner)) as ThreadRow | undefined;
  if (!thread) throw new InboxError('not_found', 404);
  if (thread.channel !== 'whatsapp' || thread.kind !== 'dm') throw new InboxError('unsupported', 400);
  const account = (await db.prepare('SELECT * FROM inbox_accounts WHERE id = ? AND owner_id = ?').get(thread.account_id, owner)) as AccountRow | undefined;
  if (!account || account.status !== 'connected') throw new InboxError('not_connected', 409);
  const p = waProviderFor(account);
  if (!p.blockContact) throw new InboxError('unsupported', 400);
  try {
    await p.blockContact(thread.external_id, block);
  } catch {
    throw new InboxError('send_failed', 502);
  }
  const info = parseThreadInfo(thread.info);
  await db.prepare('UPDATE inbox_threads SET info = ? WHERE id = ?').run(JSON.stringify({ ...info, blocked: block }), thread.id);
}

/**
 * Participantes con el nombre que se conoce: el del chat 1:1 con esa persona
 * o el último nombre con el que escribió en el grupo. Los admins primero.
 */
export async function groupParticipants(owner: string, thread: ThreadRow, myPhone: string): Promise<ParticipantDto[]> {
  const info = parseThreadInfo(thread.info);
  const phones = info.participants.map((p) => phoneDigits(p.phone)).filter(Boolean).slice(0, 1000);
  if (!phones.length) return [];
  const db = getDb();
  const marks = phones.map(() => '?').join(',');
  // Las tres juntas, cada una por su índice (parciales: de ahí el canal y el sender_handle no vacío, que ya se
  // cumplen): los 1:1 por (owner_id, handle) y los nombres con que escribieron por (owner_id, sender_handle, thread_id). Sin forzarlo, SQLite recorría todos los chats de la persona y todos los
  // mensajes del grupo.
  const [dms, senders, rows] = await Promise.all([
    db
      .prepare(
        `SELECT id, title, handle, avatar_url FROM inbox_threads INDEXED BY idx_inbox_threads_same_handle WHERE owner_id = ? AND account_id = ? AND channel = 'whatsapp' AND kind = 'dm' AND removed_at IS NULL AND handle IN (${marks})`,
      )
      .all(owner, thread.account_id, ...phones) as Promise<Array<{ id: string; title: string; handle: string; avatar_url: string }>>,
    // El nombre del mensaje más nuevo de cada uno (MAX: SQLite toma las otras columnas de esa fila).
    db
      .prepare(
        `SELECT sender_handle, sender_name, MAX(sent_at) AS last_at FROM inbox_messages INDEXED BY idx_inbox_messages_sender
         WHERE owner_id = ? AND sender_handle IN (${marks}) AND thread_id = ? AND from_me = 0 AND sender_handle <> '' AND sender_name <> '' GROUP BY sender_handle`,
      )
      .all(owner, ...phones, thread.id) as Promise<Array<{ sender_handle: string; sender_name: string }>>,
    // La libreta de la cuenta: nombres de contactos y de perfil de toda la cuenta (también de quien nunca escribió acá).
    lookupContacts(inboxScope({ id: thread.account_id, owner_id: owner }), phones).catch(() => new Map<string, ContactRow>()),
  ]);
  const byPhone = new Map(dms.map((d) => [d.handle, d]));
  const sent = new Map(senders.map((s) => [s.sender_handle, s.sender_name]));
  const rank = { superadmin: 0, admin: 1, member: 2 } as const;
  return info.participants
    .map((p) => {
      const phone = phoneDigits(p.phone);
      const dm = byPhone.get(phone);
      const me = !!myPhone && phone === myPhone;
      // El agendado (la libreta o el nombre de su chat 1:1) antes que el de perfil, como las reacciones.
      const c = rows.get(phone);
      const known = me ? { name: '', pushName: false } : reactorName({ saved: [dm?.title && dm.title !== phone ? dm.title : '', c?.saved_name], push: [c?.push_name, sent.get(phone)] });
      return {
        phone,
        role: p.role,
        name: known.name,
        ...(known.pushName ? { pushName: true as const } : {}),
        threadId: dm?.id ?? null,
        // La foto guardada de la persona (lib/wa-contact-pictures.ts); si no, la de su chat 1:1.
        avatar: rows.get(phone)?.picture || (dm?.avatar_url ? `/api/inbox/avatar/${dm.id}` : ''),
        me,
      };
    })
    .sort((a, b) => Number(b.me) - Number(a.me) || rank[a.role] - rank[b.role] || (a.name ? 0 : 1) - (b.name ? 0 : 1) || a.name.localeCompare(b.name));
}
