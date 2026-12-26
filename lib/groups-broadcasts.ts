/**
 * Groups: envíos masivos y mensajes programados. Un envío tiene un número de
 * salida, un texto con variables ({{name}}, {{prop.<clave>}}), una hora y un
 * ritmo (mensajes por minuto). Cada destinatario guarda su estado.
 *
 * El cron de cada minuto los avanza: reclama el envío (locked_until, CAS) y
 * cada destinatario (status pending → sending, CAS) antes de mandar, así dos
 * corridas no mandan dos veces. El ritmo usa ventana deslizante de 60 s por
 * envío y un tope por número (lib/groups-rules.ts). Server-only.
 */
import { randomUUID } from 'crypto';
import { getDb } from './db';
import { deleteUploads } from './uploads';
import { GroupsError, chatDisplayName, getNumberRow, sendMessage, type ChatRow } from './groups';
import { PROVIDER_CAPS } from './groups-provider';
import { maskPhoneText, unmaskEdit } from './groups-mask';
import { normalizePoll, parsePoll, type PollInput } from './groups-polls';
import { allowedSends, chatVariables, clampPerMinute, renderVariables, sendGapMs } from './groups-rules';
import { applyWaMentionPicks, cleanWaMentionPicks } from './wa-compose-mentions';
import { dropMentionAllToken, onlyMentionAll } from './wa-mention-all';

const nowIso = () => new Date().toISOString();

export interface BroadcastRow {
  id: string;
  user_id: string;
  number_id: string;
  name: string;
  body: string;
  media_url: string;
  media_type: string;
  media_name: string;
  /** 'voice': el archivo es una nota de voz grabada y sale como nota de voz (ptt). */
  media_kind: string;
  /** Segundos de la nota de voz. */
  media_duration: number;
  kind: 'broadcast' | 'scheduled';
  status: 'scheduled' | 'sending' | 'done' | 'cancelled';
  scheduled_at: string;
  per_minute: number;
  total: number;
  sent: number;
  failed: number;
  locked_until: string | null;
  created_by: string | null;
  created_at: string;
  finished_at: string | null;
  recurring_id?: string | null;
  poll?: string;
  reply_to_id?: string | null;
  /** Menciones del programado, JSON `[{ phone, label }]` (lib/wa-compose-mentions.ts). */
  mentions?: string | null;
  /** 1: no le sale a un chat que escribió después de programarlo (created_at). */
  stop_on_reply?: number | null;
}

export interface BroadcastDto {
  id: string;
  numberId: string;
  name: string;
  body: string;
  /** `kind: 'voice'` y `duration` (segundos): una nota de voz programada desde la grabadora. */
  media: { url: string; type: string; name: string; kind?: 'voice'; duration?: number } | null;
  kind: BroadcastRow['kind'];
  status: BroadcastRow['status'];
  scheduledAt: string;
  perMinute: number;
  total: number;
  sent: number;
  failed: number;
  createdAt: string;
  finishedAt: string | null;
  /** Serie recurrente de la que salió esta corrida. */
  recurringId: string | null;
  poll: PollInput | null;
  /** Mensaje citado (solo un programado a un chat). */
  replyToId: string | null;
  /** No le sale a un chat que escribió después de programarlo (como las secuencias de Front). */
  stopOnReply: boolean;
}

export interface RecipientDto {
  id: string;
  chatId: string;
  chatName: string;
  kind: 'dm' | 'group';
  status: 'pending' | 'sending' | 'sent' | 'failed' | 'skipped';
  error: string;
  sentAt: string | null;
}

export function toBroadcastDto(r: BroadcastRow): BroadcastDto {
  return {
    id: r.id,
    numberId: r.number_id,
    name: r.name,
    body: r.body,
    media: r.media_type
      ? { url: r.media_url, type: r.media_type, name: r.media_name, ...(r.media_kind === 'voice' ? { kind: 'voice' as const, duration: Number(r.media_duration) || 0 } : {}) }
      : null,
    kind: r.kind,
    status: r.status,
    scheduledAt: r.scheduled_at,
    perMinute: r.per_minute,
    total: r.total,
    sent: r.sent,
    failed: r.failed,
    createdAt: r.created_at,
    finishedAt: r.finished_at,
    recurringId: r.recurring_id ?? null,
    poll: parsePoll(r.poll),
    replyToId: r.reply_to_id ?? null,
    stopOnReply: Number(r.stop_on_reply ?? 0) === 1,
  };
}

/**
 * Un envío para quien tiene los teléfonos ocultos: el nombre y el texto sin números, como las tareas y los
 * tickets de Lines (el número de un cliente escrito en un programado no se ve en la lista ni en el detalle).
 */
export function maskBroadcast<T extends { name: string; body: string }>(mask: boolean | null | undefined, b: T): T {
  return mask ? { ...b, name: maskPhoneText(b.name), body: maskPhoneText(b.body) } : b;
}

export const MAX_RECIPIENTS = 2000;

export interface CreateBroadcastInput {
  numberId?: string;
  name?: string;
  body: string;
  /** `kind: 'voice'` + `duration` (segundos): nota de voz grabada; sale como nota de voz, sin texto. */
  media?: { url: string; mimetype: string; filename: string; kind?: string; duration?: number } | null;
  chatIds: string[];
  scheduledAt?: string | null;
  perMinute?: number;
  kind?: 'broadcast' | 'scheduled';
  /** Encuesta en lugar de texto (solo números WAHA o Evolution). */
  poll?: unknown;
  /** Cita a un mensaje del chat. Solo para un programado a un único chat. */
  replyToId?: string | null;
  /**
   * Menciones ("@Nombre" en el texto → a quién es): solo en un programado a un único grupo. Al salir, "@Nombre" pasa a
   * "@<teléfono>" con la lista de mencionados, como al mandar en el momento.
   */
  mentions?: unknown;
  /** No mandarlo a un chat que escriba después de programarlo. */
  stopOnReply?: boolean;
}

/**
 * El archivo de un programado o envío masivo, si es de /api/files: tiene que
 * ser de este workspace y queda visible para quienes ven esa línea (lo ven en
 * la lista de programados); al salir se manda en base64, nunca por una URL
 * pública.
 */
export async function shareScheduledMedia(ws: string, numberId: string, url: string | null | undefined): Promise<void> {
  if (!url) return;
  const { fileIdFromUrl, shareFileWith } = await import('./files/store');
  // También una URL absoluta de nuestro dominio: si apunta a /api/files, el archivo tiene que ser de acá.
  if (!fileIdFromUrl(url)) return;
  if (!(await shareFileWith(url, { workspaceId: ws }, { app: 'groups', scope: `groups-number:${numberId}` }))) throw new GroupsError('invalid_media', 400);
}

export async function createBroadcast(ws: string, actor: string, input: CreateBroadcastInput): Promise<BroadcastDto> {
  let poll: PollInput | null = null;
  if (input.poll != null && input.poll !== '') {
    try {
      poll = normalizePoll(input.poll);
    } catch (err) {
      throw new GroupsError((err as Error).message);
    }
  }
  const voice = voiceOf(input.media, !!poll);
  // Una nota de voz no lleva texto (WhatsApp no le pone pie).
  const body = poll ? poll.question : voice ? '' : String(input.body ?? '').slice(0, 4096);
  if (!body.trim() && !input.media) throw new GroupsError('empty_message');
  const chatIds = [...new Set(input.chatIds ?? [])];
  if (chatIds.length === 0) throw new GroupsError('no_recipients');
  if (chatIds.length > MAX_RECIPIENTS) throw new GroupsError('too_many_recipients');
  const db = getDb();
  const marks = chatIds.map(() => '?').join(',');
  const chats = (await db
    .prepare(`SELECT id, number_id FROM groups_chats WHERE user_id = ? AND id IN (${marks})`)
    .all(ws, ...chatIds)) as Array<{ id: string; number_id: string }>;
  if (chats.length === 0) throw new GroupsError('no_recipients');
  // Un envío sale de un número: los chats de otros números quedan afuera.
  const numberId = input.numberId || chats[0].number_id;
  const number = await getNumberRow(ws, numberId);
  if (!number) throw new GroupsError('invalid_number');
  if (poll && !PROVIDER_CAPS[number.provider].polls) throw new GroupsError('polls_unsupported');
  const mine = chats.filter((c) => c.number_id === numberId);
  if (mine.length === 0) throw new GroupsError('no_recipients');
  let scheduled = new Date();
  if (input.scheduledAt) {
    const t = Date.parse(input.scheduledAt);
    if (!Number.isFinite(t)) throw new GroupsError('invalid_date');
    if (t > Date.now() + 366 * 86_400_000) throw new GroupsError('invalid_date');
    scheduled = new Date(Math.max(t, Date.now()));
  }
  await shareScheduledMedia(ws, numberId, input.media?.url);
  const id = randomUUID();
  const now = nowIso();
  const kind = input.kind === 'scheduled' ? 'scheduled' : 'broadcast';
  let replyToId: string | null = null;
  if (input.replyToId) {
    // La cita es de un chat: no tiene sentido en un envío a varios.
    if (kind !== 'scheduled' || mine.length !== 1 || poll) throw new GroupsError('invalid_reply');
    const target = await db.prepare('SELECT id FROM groups_messages WHERE id = ? AND user_id = ? AND chat_id = ?').get(input.replyToId, ws, mine[0].id);
    if (!target) throw new GroupsError('invalid_reply');
    replyToId = input.replyToId;
  }
  // Menciones: las de un programado a un grupo; en un envío a varios, solo "@all" (cada chat tiene otra gente,
  // pero "todos" vale en cualquier grupo; en un chat 1:1 la palabra se saca al mandar).
  const cleanPicks = !poll && !voice ? cleanWaMentionPicks(input.mentions) : [];
  const picks = kind === 'scheduled' && mine.length === 1 ? cleanPicks : onlyMentionAll(cleanPicks);
  await db
    .prepare(
      `INSERT INTO groups_broadcasts (id, user_id, number_id, name, body, media_url, media_type, media_name, media_kind, media_duration, kind, status, scheduled_at,
         per_minute, total, created_by, created_at, poll, reply_to_id, mentions, stop_on_reply)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      ws,
      numberId,
      String(input.name ?? '').trim().slice(0, 120),
      body,
      input.media?.url ?? '',
      input.media?.mimetype ?? '',
      input.media?.filename ?? '',
      voice ? 'voice' : '',
      voice?.duration ?? 0,
      kind,
      scheduled.toISOString(),
      clampPerMinute(input.perMinute ?? 20),
      mine.length,
      actor,
      now,
      poll ? JSON.stringify(poll) : '',
      replyToId,
      picks.length ? JSON.stringify(picks) : '',
      input.stopOnReply ? 1 : 0,
    );
  for (const c of mine) {
    await db.prepare('INSERT OR IGNORE INTO groups_broadcast_recipients (id, broadcast_id, chat_id) VALUES (?, ?, ?)').run(randomUUID(), id, c.id);
  }
  return toBroadcastDto((await getBroadcastRow(ws, id)) as BroadcastRow);
}

/** Una nota de voz dura al menos esto (segundos): más corta no se programa (un toque sin querer). */
export const MIN_VOICE_SECONDS = 1;

/**
 * Si la media de un envío es una nota de voz, sus segundos (validados): un
 * audio de al menos un segundo (0 si no se sabe cuánto dura), y nunca junto a
 * una encuesta. null si es un archivo común.
 */
export function voiceOf(media: CreateBroadcastInput['media'], poll = false): { duration: number } | null {
  if (!media || media.kind !== 'voice') return null;
  if (poll || !String(media.mimetype ?? '').toLowerCase().startsWith('audio/')) throw new GroupsError('invalid_media');
  // Sin duración (la API pública puede no mandarla) queda en 0, "no se sabe"; una que vino y no llega al segundo, no.
  const raw = Number(media.duration) || 0;
  if ((raw > 0 && raw < MIN_VOICE_SECONDS) || raw > 86_400) throw new GroupsError('voice_too_short');
  return { duration: Math.round(raw) };
}

/**
 * Borra el audio guardado de una nota de voz programada que ya no va a salir
 * (se canceló o se deshizo). Solo las notas de voz: su archivo es de ese
 * programado y de nadie más (el de un envío común puede venir de uno que se
 * repite). La URL guardada es absoluta: una subida local vuelve a /uploads/….
 */
async function dropVoiceUpload(row: Pick<BroadcastRow, 'media_kind' | 'media_url' | 'user_id'> | null): Promise<void> {
  if (!row || row.media_kind !== 'voice' || !row.media_url) return;
  // Un archivo de /api/files: solo si es de este workspace (se chequeó al programar; se vuelve a mirar al borrar).
  const { fileIdFromUrl, ownedFileRow, ownedLegacyRow } = await import('./files/store');
  if (fileIdFromUrl(row.media_url)) {
    if (!(await ownedFileRow(row.media_url, { workspaceId: row.user_id }))) return;
    await deleteUploads([row.media_url]).catch(() => undefined);
    return;
  }
  let ref = row.media_url;
  try {
    const u = new URL(row.media_url);
    if (u.pathname.startsWith('/uploads/')) ref = u.pathname;
  } catch {
    // Ya es una ruta (/uploads/…).
  }
  // Uno de antes (/uploads, Blob público): solo si la migración lo registró como de este workspace.
  if (!(await ownedLegacyRow(ref, { workspaceId: row.user_id }))) return;
  await deleteUploads([ref]).catch(() => undefined);
}

async function getBroadcastRow(ws: string, id: string): Promise<BroadcastRow | null> {
  return ((await getDb().prepare('SELECT * FROM groups_broadcasts WHERE id = ? AND user_id = ?').get(id, ws)) as BroadcastRow) ?? null;
}

/** Con `visible` (chats que ve la persona; null = todos), solo los envíos que van únicamente a chats que ve. */
export async function listBroadcasts(
  ws: string,
  opts: { kind?: 'broadcast' | 'scheduled'; chatId?: string; visible?: Set<string> | null } = {},
): Promise<BroadcastDto[]> {
  const where = ['b.user_id = ?'];
  const args: string[] = [ws];
  if (opts.kind) {
    where.push('b.kind = ?');
    args.push(opts.kind);
  }
  if (opts.chatId) {
    where.push('EXISTS (SELECT 1 FROM groups_broadcast_recipients r WHERE r.broadcast_id = b.id AND r.chat_id = ?)');
    args.push(opts.chatId);
  }
  const rows = (await getDb()
    .prepare(`SELECT b.* FROM groups_broadcasts b WHERE ${where.join(' AND ')} ORDER BY b.created_at DESC LIMIT 200`)
    .all(...args)) as BroadcastRow[];
  const visible = opts.visible;
  if (!visible || !rows.length) return rows.map(toBroadcastDto);
  const recipients = (await getDb()
    .prepare(`SELECT broadcast_id, chat_id FROM groups_broadcast_recipients WHERE broadcast_id IN (${rows.map(() => '?').join(', ')})`)
    .all(...rows.map((r) => r.id))) as Array<{ broadcast_id: string; chat_id: string }>;
  const hidden = new Set(recipients.filter((r) => !visible.has(r.chat_id)).map((r) => r.broadcast_id));
  return rows.filter((r) => !hidden.has(r.id)).map(toBroadcastDto);
}

/** Con `mask` (quien mira tiene los teléfonos ocultos), los chats sin nombre van enmascarados. */
export async function getBroadcast(ws: string, id: string, opts: { mask?: boolean } = {}): Promise<{ broadcast: BroadcastDto; recipients: RecipientDto[] } | null> {
  const row = await getBroadcastRow(ws, id);
  if (!row) return null;
  const rec = (await getDb()
    .prepare(
      `SELECT r.*, c.name, c.phone, c.provider_chat_id, c.kind FROM groups_broadcast_recipients r JOIN groups_chats c ON c.id = r.chat_id
       WHERE r.broadcast_id = ? ORDER BY CASE r.status WHEN 'failed' THEN 0 WHEN 'sending' THEN 1 WHEN 'pending' THEN 2 ELSE 3 END, c.name`,
    )
    .all(id)) as Array<{
    id: string;
    chat_id: string;
    status: RecipientDto['status'];
    error: string;
    sent_at: string | null;
    name: string;
    phone: string;
    provider_chat_id: string;
    kind: 'dm' | 'group';
  }>;
  return {
    broadcast: maskBroadcast(opts.mask, toBroadcastDto(row)),
    recipients: rec.map((r) => ({
      id: r.id,
      chatId: r.chat_id,
      chatName: opts.mask ? maskPhoneText(chatDisplayName(r)) : chatDisplayName(r),
      kind: r.kind,
      status: r.status,
      error: r.error,
      sentAt: r.sent_at,
    })),
  };
}

export async function updateBroadcast(
  ws: string,
  id: string,
  patch: { name?: string; body?: string; scheduledAt?: string; perMinute?: number; stopOnReply?: boolean },
  opts: { mask?: boolean } = {},
): Promise<BroadcastDto> {
  const row = await getBroadcastRow(ws, id);
  if (!row) throw new GroupsError('not_found', 404);
  if (row.status !== 'scheduled') throw new GroupsError('not_editable', 409);
  // Con los teléfonos ocultos, el nombre y el texto llegaron enmascarados: los números guardados no se pierden.
  if (opts.mask) {
    patch = {
      ...patch,
      ...(patch.name !== undefined ? { name: unmaskEdit(row.name, patch.name) } : {}),
      ...(patch.body !== undefined ? { body: unmaskEdit(row.body, patch.body) } : {}),
    };
  }
  const sets: string[] = [];
  const args: Array<string | number> = [];
  if (patch.name !== undefined) {
    sets.push('name = ?');
    args.push(patch.name.trim().slice(0, 120));
  }
  if (patch.body !== undefined) {
    if (!patch.body.trim() && !row.media_type) throw new GroupsError('empty_message');
    sets.push('body = ?');
    args.push(patch.body.slice(0, 4096));
  }
  if (patch.scheduledAt !== undefined) {
    const t = Date.parse(patch.scheduledAt);
    if (!Number.isFinite(t)) throw new GroupsError('invalid_date');
    sets.push('scheduled_at = ?');
    args.push(new Date(Math.max(t, Date.now())).toISOString());
  }
  if (patch.perMinute !== undefined) {
    sets.push('per_minute = ?');
    args.push(clampPerMinute(patch.perMinute));
  }
  if (patch.stopOnReply !== undefined) {
    // Cuenta lo que escriban desde que se programó (created_at), también si se activa después.
    sets.push('stop_on_reply = ?');
    args.push(patch.stopOnReply ? 1 : 0);
  }
  if (sets.length) {
    // Solo mientras sigue programado (el cron puede haberlo tomado).
    const r = await getDb()
      .prepare(`UPDATE groups_broadcasts SET ${sets.join(', ')} WHERE id = ? AND user_id = ? AND status = 'scheduled'`)
      .run(...args, id, ws);
    if (r.changes === 0) throw new GroupsError('not_editable', 409);
  }
  return maskBroadcast(opts.mask, toBroadcastDto((await getBroadcastRow(ws, id)) as BroadcastRow));
}

/** Cancela lo que falta mandar (lo ya enviado queda). */
export async function cancelBroadcast(ws: string, id: string): Promise<BroadcastDto> {
  const db = getDb();
  const r = await db
    .prepare("UPDATE groups_broadcasts SET status = 'cancelled', finished_at = ? WHERE id = ? AND user_id = ? AND status IN ('scheduled', 'sending')")
    .run(nowIso(), id, ws);
  if (r.changes === 0) {
    const row = await getBroadcastRow(ws, id);
    if (!row) throw new GroupsError('not_found', 404);
    return toBroadcastDto(row);
  }
  await db.prepare("UPDATE groups_broadcast_recipients SET status = 'skipped' WHERE broadcast_id = ? AND status = 'pending'").run(id);
  const cancelled = (await getBroadcastRow(ws, id)) as BroadcastRow;
  // Una nota de voz que no salió a nadie: su audio no queda guardado.
  if (Number(cancelled.sent ?? 0) === 0) await dropVoiceUpload(cancelled);
  return toBroadcastDto(cancelled);
}

/**
 * "Enviar ahora" de un programado: adelanta la hora a este momento. Quien
 * llama corre processBroadcasts después (o lo hace el cron del minuto).
 */
export async function sendBroadcastNow(ws: string, id: string): Promise<BroadcastDto> {
  const r = await getDb()
    .prepare("UPDATE groups_broadcasts SET scheduled_at = ? WHERE id = ? AND user_id = ? AND status = 'scheduled'")
    .run(nowIso(), id, ws);
  const row = await getBroadcastRow(ws, id);
  if (!row) throw new GroupsError('not_found', 404);
  if (r.changes === 0) throw new GroupsError('not_editable', 409);
  return toBroadcastDto(row);
}

/**
 * ¿Puede tocar este envío? Con acceso restringido (por etiqueta o por línea),
 * solo si ve todos los chats a los que va. `visible` null = ve todo.
 */
export async function canAccessBroadcast(ws: string, id: string, visible: Set<string> | null): Promise<boolean> {
  const db = getDb();
  const row = await db.prepare('SELECT id FROM groups_broadcasts WHERE id = ? AND user_id = ?').get(id, ws);
  if (!row) return false;
  if (!visible) return true;
  const rec = (await db.prepare('SELECT chat_id FROM groups_broadcast_recipients WHERE broadcast_id = ?').all(id)) as Array<{ chat_id: string }>;
  return rec.every((r) => visible.has(r.chat_id));
}

export interface ScheduledMessageDto extends BroadcastDto {
  /** El chat al que va (el pedido, o el primero si va a varios). */
  chat: { id: string; name: string; kind: 'dm' | 'group' };
  /** A cuántos chats más va (programado desde la selección múltiple). */
  otherChats: number;
  createdBy: string | null;
  mine: boolean;
}

/**
 * Mensajes programados que todavía no salieron, del más próximo al más
 * lejano: los de un chat (la tira de la conversación) o los de todo el
 * workspace (la vista "Programados"). `visible` filtra por acceso: un
 * programado que va a algún chat que la persona no ve no aparece.
 */
export async function listScheduledMessages(
  ws: string,
  me: string,
  opts: { chatId?: string; mine?: boolean; visible?: Set<string> | null; mask?: (c: { name: string; phone: string }) => { name: string; phone: string } } = {},
): Promise<ScheduledMessageDto[]> {
  const db = getDb();
  const where = ["b.user_id = ?", "b.kind = 'scheduled'", "b.status IN ('scheduled', 'sending')"];
  const args: string[] = [ws];
  if (opts.chatId) {
    where.push("EXISTS (SELECT 1 FROM groups_broadcast_recipients r WHERE r.broadcast_id = b.id AND r.chat_id = ? AND r.status IN ('pending', 'sending'))");
    args.push(opts.chatId);
  }
  if (opts.mine) {
    where.push('b.created_by = ?');
    args.push(me);
  }
  const rows = (await db
    .prepare(`SELECT b.* FROM groups_broadcasts b WHERE ${where.join(' AND ')} ORDER BY b.scheduled_at, b.created_at LIMIT 200`)
    .all(...args)) as BroadcastRow[];
  if (rows.length === 0) return [];
  const marks = rows.map(() => '?').join(',');
  const rec = (await db
    .prepare(
      `SELECT r.broadcast_id, r.chat_id, c.name, c.phone, c.provider_chat_id, c.kind FROM groups_broadcast_recipients r
       JOIN groups_chats c ON c.id = r.chat_id WHERE r.broadcast_id IN (${marks}) ORDER BY r.rowid`,
    )
    .all(...rows.map((r) => r.id))) as Array<{ broadcast_id: string; chat_id: string; name: string; phone: string; provider_chat_id: string; kind: 'dm' | 'group' }>;
  const byBroadcast = new Map<string, typeof rec>();
  for (const r of rec) byBroadcast.set(r.broadcast_id, [...(byBroadcast.get(r.broadcast_id) ?? []), r]);
  const out: ScheduledMessageDto[] = [];
  for (const row of rows) {
    const chats = byBroadcast.get(row.id) ?? [];
    if (chats.length === 0) continue;
    if (opts.visible && !chats.every((c) => opts.visible!.has(c.chat_id))) continue;
    const c = chats.find((x) => x.chat_id === opts.chatId) ?? chats[0];
    const shown = { name: chatDisplayName(c), phone: c.phone };
    out.push({
      ...toBroadcastDto(row),
      chat: { id: c.chat_id, name: (opts.mask ? opts.mask(shown) : shown).name, kind: c.kind },
      otherChats: chats.length - 1,
      createdBy: row.created_by,
      mine: row.created_by === me,
    });
  }
  return out;
}

export async function deleteBroadcast(ws: string, id: string): Promise<boolean> {
  const row = await getBroadcastRow(ws, id);
  const gone = (await getDb().prepare("DELETE FROM groups_broadcasts WHERE id = ? AND user_id = ? AND status != 'sending'").run(id, ws)).changes > 0;
  // Un programado que se borra antes de salir (Deshacer): el audio de su nota de voz se va con él. Uno que ya salió lo
  // sigue usando el mensaje del chat.
  if (gone && row?.status === 'scheduled') await dropVoiceUpload(row);
  return gone;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Un mensaje que entró al chat (de la otra persona o de alguien del grupo) después de `since`. SQL sobre r.chat_id. */
const REPLIED_SQL = "EXISTS (SELECT 1 FROM groups_messages m WHERE m.chat_id = r.chat_id AND m.direction = 'in' AND m.created_at > ?)";

/**
 * "Cancelar si responde": a los chats que escribieron desde que se programó no les sale; quedan como saltados
 * con error 'replied'. `broadcastId` mira solo ese envío y `ws` solo los de ese workspace (la lista de programados
 * lo corre antes de responder, así la tira no muestra uno que ya no va a salir). Un programado sin nadie más a quien mandarle
 * queda cancelado (sale de la tira y de la lista). Cada paso es un UPDATE con su condición, así dos corridas a
 * la vez no se pisan. Devuelve a cuántos chats no les va a salir.
 */
export async function skipReplied(opts: { broadcastId?: string; ws?: string } = {}): Promise<number> {
  const db = getDb();
  const only = `${opts.broadcastId ? 'AND b.id = ?' : ''} ${opts.ws ? 'AND b.user_id = ?' : ''}`;
  const args = [...(opts.broadcastId ? [opts.broadcastId] : []), ...(opts.ws ? [opts.ws] : [])];
  const rows = (await db
    .prepare(`SELECT b.id, b.created_at FROM groups_broadcasts b WHERE b.stop_on_reply = 1 AND b.status IN ('scheduled', 'sending') ${only} LIMIT 500`)
    .all(...args)) as Array<{ id: string; created_at: string }>;
  let skipped = 0;
  for (const b of rows) {
    const r = await db
      .prepare(`UPDATE groups_broadcast_recipients AS r SET status = 'skipped', error = 'replied' WHERE r.broadcast_id = ? AND r.status = 'pending' AND ${REPLIED_SQL}`)
      .run(b.id, b.created_at);
    if (r.changes === 0) continue;
    skipped += r.changes;
    await db
      .prepare(
        `UPDATE groups_broadcasts SET status = 'cancelled', finished_at = ? WHERE id = ? AND status = 'scheduled'
         AND NOT EXISTS (SELECT 1 FROM groups_broadcast_recipients x WHERE x.broadcast_id = groups_broadcasts.id AND x.status IN ('pending', 'sending'))`,
      )
      .run(nowIso(), b.id);
    await finishIfDone(b.id);
  }
  return skipped;
}

async function recentSends(sql: string, arg: string, since: string): Promise<number[]> {
  const rows = (await getDb().prepare(sql).all(arg, since)) as Array<{ sent_at: string }>;
  return rows.map((r) => Date.parse(r.sent_at)).filter(Number.isFinite);
}

export interface ProcessResult {
  broadcasts: number;
  sent: number;
  failed: number;
}

/**
 * Avanza los envíos vencidos. `gap` permite a los tests no esperar entre
 * mensajes. Cada envío se reclama 2 minutos (locked_until).
 */
export async function processBroadcasts(
  opts: { now?: Date; budgetMs?: number; limit?: number; gapMs?: number; broadcastId?: string } = {},
): Promise<ProcessResult> {
  const db = getDb();
  const start = Date.now();
  const budget = opts.budgetMs ?? 40_000;
  const out: ProcessResult = { broadcasts: 0, sent: 0, failed: 0 };
  const nowIsoStr = (opts.now ?? new Date()).toISOString();
  // Los que piden cancelarse si responden: fuera los chats que ya escribieron (también los que todavía no vencen).
  await skipReplied({ broadcastId: opts.broadcastId }).catch(() => 0);
  const due = (await db
    .prepare(
      `SELECT * FROM groups_broadcasts WHERE status IN ('scheduled', 'sending') AND scheduled_at <= ?
       AND (locked_until IS NULL OR locked_until < ?) ${opts.broadcastId ? 'AND id = ?' : ''}
       ORDER BY scheduled_at LIMIT ?`,
    )
    .all(nowIsoStr, nowIsoStr, ...(opts.broadcastId ? [opts.broadcastId] : []), opts.limit ?? 20)) as BroadcastRow[];

  for (const b of due) {
    if (Date.now() - start > budget) break;
    const lockUntil = new Date(Date.now() + 120_000).toISOString();
    const claim = await db
      .prepare(
        `UPDATE groups_broadcasts SET locked_until = ?, status = 'sending' WHERE id = ? AND status IN ('scheduled', 'sending')
         AND (locked_until IS NULL OR locked_until < ?)`,
      )
      .run(lockUntil, b.id, new Date().toISOString());
    if (claim.changes === 0) continue;
    out.broadcasts++;
    try {
      const since = new Date(Date.now() - 60_000).toISOString();
      const own = await recentSends(
        "SELECT sent_at FROM groups_broadcast_recipients WHERE broadcast_id = ? AND status IN ('sent', 'failed') AND sent_at > ?",
        b.id,
        since,
      );
      const byNumber = await recentSends(
        `SELECT r.sent_at FROM groups_broadcast_recipients r JOIN groups_broadcasts x ON x.id = r.broadcast_id
         WHERE x.number_id = ? AND r.status IN ('sent', 'failed') AND r.sent_at > ?`,
        b.number_id,
        since,
      );
      const allowed = allowedSends({ perMinute: b.per_minute, broadcastSentAt: own, numberSentAt: byNumber, now: Date.now() });
      const pending = (await db
        .prepare(
          `SELECT r.id, r.chat_id FROM groups_broadcast_recipients r WHERE r.broadcast_id = ? AND r.status = 'pending' ORDER BY r.rowid LIMIT ?`,
        )
        .all(b.id, allowed)) as Array<{ id: string; chat_id: string }>;
      const gap = opts.gapMs ?? sendGapMs(b.per_minute);
      for (const [i, rec] of pending.entries()) {
        if (Date.now() - start > budget) break;
        const got = await db
          .prepare("UPDATE groups_broadcast_recipients SET status = 'sending' WHERE id = ? AND status = 'pending'")
          .run(rec.id);
        if (got.changes === 0) continue;
        // Cancelado mientras mandábamos: el resto queda sin mandar.
        const still = (await db.prepare('SELECT status FROM groups_broadcasts WHERE id = ?').get(b.id)) as { status: string } | undefined;
        if (still?.status === 'cancelled') {
          await db.prepare("UPDATE groups_broadcast_recipients SET status = 'skipped' WHERE id = ?").run(rec.id);
          break;
        }
        // Respondió justo antes de salir (entre el barrido de arriba y ahora): a este chat no le sale.
        if (Number(b.stop_on_reply ?? 0) === 1) {
          const replied = await db.prepare(`SELECT 1 FROM groups_broadcast_recipients r WHERE r.id = ? AND ${REPLIED_SQL}`).get(rec.id, b.created_at);
          if (replied) {
            await db.prepare("UPDATE groups_broadcast_recipients SET status = 'skipped', error = 'replied' WHERE id = ?").run(rec.id);
            continue;
          }
        }
        if (i > 0 && gap > 0) await sleep(gap);
        const chat = (await db.prepare('SELECT * FROM groups_chats WHERE id = ?').get(rec.chat_id)) as ChatRow | undefined;
        let status: 'sent' | 'failed' | 'skipped' = 'failed';
        let error = '';
        let messageId: string | null = null;
        if (!chat) {
          status = 'skipped';
          error = 'chat_deleted';
        } else {
          const text = renderVariables(b.body, chatVariables({ name: chatDisplayName(chat), phone: chat.phone, properties: JSON.parse(chat.properties || '{}') }));
          try {
            // Si el mensaje citado ya no está, sale sin la cita (mejor que no salir).
            const quoted = b.reply_to_id
              ? await db.prepare('SELECT id FROM groups_messages WHERE id = ? AND user_id = ? AND chat_id = ?').get(b.reply_to_id, b.user_id, chat.id)
              : null;
            // Menciones guardadas: "@Nombre" sale como "@<teléfono>" con la lista, igual que al mandar en el momento.
            // También en el pie de un archivo (foto, video, documento); una nota de voz no tiene pie.
            const out =
              chat.kind === 'group' && b.media_kind !== 'voice'
                ? applyWaMentionPicks(text, b.mentions)
                : { body: (onlyMentionAll(cleanWaMentionPicks(b.mentions)).length && dropMentionAllToken(text).trim()) || text, mentions: [] };
            const msg = await sendMessage(b.user_id, b.created_by, chat.id, {
              replyToId: quoted ? b.reply_to_id : null,
              poll: parsePoll(b.poll),
              body: out.body,
              ...(out.mentions.length ? { mentions: out.mentions } : {}),
              media: b.media_type
                ? {
                    url: b.media_url,
                    mimetype: b.media_type,
                    filename: b.media_name,
                    // Nota de voz programada: sale como nota de voz (ptt), con su duración, igual que una mandada en el momento.
                    ...(b.media_kind === 'voice' ? { kind: 'voice' as const, ...(Number(b.media_duration) > 0 ? { duration: Number(b.media_duration) } : {}) } : {}),
                  }
                : null,
              // Un programado a un chat es una respuesta; un envío masivo, no.
              authorKind: b.kind === 'scheduled' ? 'scheduled' : 'broadcast',
            });
            messageId = msg.id;
            status = msg.status === 'failed' ? 'failed' : 'sent';
            error = msg.error;
          } catch (err) {
            error = (err as { code?: string })?.code ?? 'send_failed';
          }
        }
        await db
          .prepare('UPDATE groups_broadcast_recipients SET status = ?, error = ?, message_id = ?, sent_at = ? WHERE id = ?')
          .run(status, error, messageId, new Date().toISOString(), rec.id);
        if (status === 'sent') out.sent++;
        else if (status === 'failed') out.failed++;
      }
      await finishIfDone(b.id);
    } finally {
      await db.prepare('UPDATE groups_broadcasts SET locked_until = NULL WHERE id = ? AND locked_until = ?').run(b.id, lockUntil);
    }
  }
  return out;
}

async function finishIfDone(id: string): Promise<void> {
  const db = getDb();
  const c = (await db
    .prepare(
      `SELECT SUM(status = 'sent') AS sent, SUM(status = 'failed') AS failed, SUM(status IN ('pending', 'sending')) AS left
       FROM groups_broadcast_recipients WHERE broadcast_id = ?`,
    )
    .get(id)) as { sent: number | null; failed: number | null; left: number | null };
  await db.prepare('UPDATE groups_broadcasts SET sent = ?, failed = ? WHERE id = ?').run(Number(c.sent ?? 0), Number(c.failed ?? 0), id);
  if (Number(c.left ?? 0) === 0) {
    await db.prepare("UPDATE groups_broadcasts SET status = 'done', finished_at = ? WHERE id = ? AND status = 'sending'").run(nowIso(), id);
  }
}
