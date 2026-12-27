/**
 * Inbox: envíos programados de varios mensajes ("Más tarde" con una
 * secuencia). Cada mensaje es su fila en inbox_scheduled (sale como su propia
 * burbuja), atadas por batch_id y ordenadas por seq. delay_s es la espera
 * después del anterior: el primero sale a la hora elegida y cada uno espera a
 * que el anterior haya salido (si uno falla, los siguientes esperan).
 * Un mensaje puede llevar un archivo de WhatsApp (subido antes a
 * /api/inbox/upload); el texto va como pie. Server-only.
 */
import { isFileUrlPath } from '../files/url';
import { readFile } from 'fs/promises';
import { getDb } from '../db';
import { deleteOwnedUploads, localUploadPath } from '../uploads';
import { futureIso, getScheduledOwned, getThreadRow, listScheduled, newId, scheduledBcc, scheduledFrom, nowIso, type ScheduledRow } from './core';
import { InboxError, LIMITS, type ScheduledDto } from './types';
import { cleanWaMentionPicks, type WaMentionPick } from '../wa-compose-mentions';

export const MAX_PARTS = 10;
/** Espera máxima entre dos mensajes de una secuencia. */
export const MAX_DELAY_S = 7 * 86_400;
/** Tope de un archivo de un programado (el de WhatsApp para documentos y videos). */
export const MAX_SCHEDULED_MEDIA = 16 * 1024 * 1024;

export interface PartMedia {
  url: string;
  name: string;
  type: string;
  /** Nota de voz grabada en la pantalla: sale como nota de voz (ptt), sin pie. */
  voice?: boolean;
  /** Segundos grabados. */
  duration?: number;
}

export interface PartInput {
  body: string;
  delaySec?: number;
  media?: PartMedia | null;
  /** Mensaje del chat (nuestro id) que cita. */
  replyTo?: string | null;
  /** Menciones ("@label" en el texto → teléfono), solo en grupos de WhatsApp. */
  mentions?: unknown;
}

export interface CleanPart {
  body: string;
  delaySec: number;
  media: PartMedia | null;
  replyTo: string;
  mentions: WaMentionPick[];
}

/** Una nota de voz dura al menos esto (segundos): más corta no se programa (un toque sin querer). */
export const MIN_VOICE_SECONDS = 1;

/**
 * ¿La URL es un archivo subido para Inbox? Solo los de /api/files (lo que
 * guardan las subidas de ahora, con dueño: al leerlo o borrarlo se chequea que
 * sea de la persona). Nada de URLs arbitrarias.
 */
export function isInboxMediaUrl(url: string): boolean {
  return isFileUrlPath(url);
}

/**
 * Un archivo de Inbox de una versión anterior (carpeta local /uploads/inbox o
 * Vercel Blob público bajo inbox/): se lee o se borra solo si la migración lo
 * registró como de esa persona; si no, lo que lo usa falla con "volvé a adjuntarlo".
 */
export function isLegacyInboxMediaUrl(url: string): boolean {
  if (/^\/uploads\/inbox\/[A-Za-z0-9._-]{1,200}$/.test(url)) return true;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && /\.public\.blob\.vercel-storage\.com$/.test(u.hostname) && /^\/inbox\/[A-Za-z0-9._%-]{1,240}$/.test(u.pathname);
  } catch {
    return false;
  }
}

/** ¿Es un archivo de Inbox (carpeta 'inbox') subido por esta persona? Lo de otra app no sale ni se borra desde Inbox. */
export async function ownedInboxFile(url: string, owner: string): Promise<boolean> {
  const { ownedFileRow } = await import('../files/store');
  const row = await ownedFileRow(url, { userId: owner });
  return !!row && row.folder === 'inbox';
}

/** Un archivo de /api/files en las partes tiene que ser de Inbox y de quien programa (si no, como una URL inválida). */
async function assertOwnedMedia(owner: string, parts: CleanPart[]): Promise<void> {
  for (const p of parts) {
    const url = p.media?.url;
    if (url && isFileUrlPath(url) && !(await ownedInboxFile(url, owner))) throw new InboxError('invalid_input', 400);
  }
}

/** Limpia y valida las partes: 1 a MAX_PARTS, cada una con texto o archivo. */
export function cleanParts(parts: PartInput[], channel: string): CleanPart[] {
  if (!Array.isArray(parts) || parts.length === 0 || parts.length > MAX_PARTS) throw new InboxError('invalid_input', 400);
  return parts.map((p, i) => {
    const body = String(p.body ?? '').trim();
    if (body.length > LIMITS.message) throw new InboxError('too_long', 400);
    const media = p.media && p.media.url ? p.media : null;
    if (media) {
      if (channel !== 'whatsapp') throw new InboxError('media_unsupported', 400);
      if (!isInboxMediaUrl(media.url)) throw new InboxError('invalid_input', 400);
    }
    if (!body && !media) throw new InboxError('invalid_input', 400);
    const delay = i === 0 ? 0 : Math.max(0, Math.min(MAX_DELAY_S, Math.floor(Number(p.delaySec) || 0)));
    const type = String(media?.type || 'application/octet-stream').slice(0, 100);
    const voice = media?.voice === true;
    const seconds = Math.round(Number(media?.duration) || 0);
    if (voice) {
      // Una nota de voz es un audio de al menos un segundo; WhatsApp no le pone pie.
      if (!type.startsWith('audio/')) throw new InboxError('invalid_input', 400);
      if (!(seconds >= MIN_VOICE_SECONDS) || seconds > 86_400) throw new InboxError('voice_too_short', 400);
    }
    return {
      body: voice ? '' : body,
      delaySec: delay,
      media: media ? { url: media.url, name: String(media.name || 'archivo').slice(0, 200), type, ...(voice ? { voice: true, duration: seconds } : {}) } : null,
      replyTo: typeof p.replyTo === 'string' ? p.replyTo.slice(0, 60) : '',
      // WhatsApp: las de un texto o del pie de un archivo (una nota de voz no tiene pie).
      mentions: channel === 'whatsapp' && !voice ? cleanWaMentionPicks(p.mentions) : [],
    };
  });
}

/** Las citas de las partes son mensajes de ESE chat (de la persona); si no, 404. */
async function checkReplies(owner: string, threadId: string, parts: CleanPart[]): Promise<void> {
  for (const p of parts) {
    if (!p.replyTo) continue;
    const q = (await getDb().prepare('SELECT thread_id FROM inbox_messages WHERE id = ? AND owner_id = ?').get(p.replyTo, owner)) as { thread_id: string } | undefined;
    if (!q || q.thread_id !== threadId) throw new InboxError('not_found', 404);
  }
}

/** Hora prevista de cada parte: la primera a `base`, las demás sumando esperas. */
export function plannedTimes(base: Date, delays: number[]): string[] {
  let t = base.getTime();
  return delays.map((d, i) => {
    if (i > 0) t += d * 1000;
    return new Date(t).toISOString();
  });
}

async function batchRows(owner: string, batchId: string): Promise<ScheduledRow[]> {
  return (await getDb().prepare('SELECT * FROM inbox_scheduled WHERE owner_id = ? AND batch_id = ? ORDER BY seq').all(owner, batchId)) as unknown as ScheduledRow[];
}

async function insertParts(owner: string, threadId: string, batchId: string, firstSeq: number, sendAt: string, parts: ReturnType<typeof cleanParts>, now: Date, replyAll = true, bcc: string[] = [], stopSince: string | null = null, from = '') {
  const db = getDb();
  const times = plannedTimes(new Date(sendAt), parts.map((p) => p.delaySec));
  const nowS = nowIso(now);
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    await db
      .prepare(
        `INSERT INTO inbox_scheduled (id, owner_id, thread_id, body, send_at, status, batch_id, seq, delay_s, media_url, media_name, media_type, media_kind, media_duration, reply_to, created_at, updated_at, mentions, reply_all, reply_bcc, stop_on_reply_since, reply_from)
         VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        newId('ibq'),
        owner,
        threadId,
        p.body,
        times[i],
        batchId,
        firstSeq + i,
        p.delaySec,
        p.media?.url ?? '',
        p.media?.name ?? '',
        p.media?.type ?? '',
        p.media?.voice ? 'voice' : '',
        p.media?.voice ? (p.media.duration ?? 0) : 0,
        p.replyTo,
        nowS,
        nowS,
        p.mentions.length ? JSON.stringify(p.mentions) : '',
        replyAll ? 1 : 0,
        bcc.join(','),
        stopSince,
        from,
      );
  }
}

/**
 * Programa una secuencia. `key` (generado por la pantalla) la hace
 * idempotente: el mismo pedido dos veces (doble clic, reintento) no duplica.
 * `replyAll: false` (correo): cada parte sale solo a quien escribió, como se
 * eligió en el campo de respuesta; sin él, a todos. `bcc` (correo): quienes
 * salen en Cco. `stopOnReply`: si la otra persona escribe desde ahora, lo que
 * falte de la secuencia no sale (como las secuencias de Front).
 */
export async function createBatch(owner: string, input: { threadId: string; sendAt: string; parts: PartInput[]; key?: string; replyAll?: boolean; bcc?: string[]; from?: string; stopOnReply?: boolean }, now = new Date()): Promise<ScheduledDto[]> {
  const thread = await getThreadRow(owner, input.threadId);
  const parts = cleanParts(input.parts, thread.channel);
  await assertOwnedMedia(owner, parts);
  await checkReplies(owner, thread.id, parts);
  const at = futureIso(input.sendAt, now);
  const key = input.key && /^[A-Za-z0-9_-]{8,64}$/.test(input.key) ? `ibb_${input.key}` : newId('ibb');
  const existing = await batchRows(owner, key);
  if (existing.length) {
    if (existing[0].thread_id !== thread.id) throw new InboxError('invalid_input', 400);
    return (await listScheduled(owner, thread.id)).filter((s) => s.batchId === key);
  }
  const pending = (await getDb().prepare("SELECT COUNT(*) AS n FROM inbox_scheduled WHERE owner_id = ? AND status = 'pending'").get(owner)) as { n: number };
  if (Number(pending.n) + parts.length > 2000) throw new InboxError('too_many', 400);
  const bcc = thread.channel === 'gmail' ? scheduledBcc((input.bcc ?? []).join(',')) : [];
  const from = await scheduledFrom(owner, thread, input.from);
  await insertParts(owner, thread.id, key, 0, at, parts, now, !(thread.channel === 'gmail' && input.replyAll === false), bcc, input.stopOnReply ? nowIso(now) : null, from);
  return (await listScheduled(owner, thread.id)).filter((s) => s.batchId === key);
}

/** La secuencia de un programado (o el programado solo, si es de antes de las secuencias). */
async function batchOf(owner: string, id: string): Promise<{ row: ScheduledRow; rows: ScheduledRow[] }> {
  const row = await getScheduledOwned(owner, id);
  return { row, rows: row.batch_id ? await batchRows(owner, row.batch_id) : [row] };
}

const OPEN = new Set(['pending', 'failed', 'missed']);

/**
 * Cambia lo que falta mandar de una secuencia: las partes que no salieron se
 * reemplazan por `parts` desde `sendAt`. Lo que ya salió queda. Los archivos
 * que dejan de usarse se borran.
 */
export async function replaceBatch(owner: string, id: string, input: { sendAt: string; parts: PartInput[]; replyAll?: boolean; bcc?: string[]; stopOnReply?: boolean }, now = new Date()): Promise<ScheduledDto[]> {
  const { row, rows } = await batchOf(owner, id);
  if (rows.some((r) => r.status === 'sending')) throw new InboxError('busy', 409);
  const thread = await getThreadRow(owner, row.thread_id);
  const parts = cleanParts(input.parts, thread.channel);
  await assertOwnedMedia(owner, parts);
  await checkReplies(owner, thread.id, parts);
  const at = futureIso(input.sendAt, now);
  const open = rows.filter((r) => OPEN.has(r.status));
  if (!open.length) throw new InboxError('not_found', 404);
  const db = getDb();
  const nowS = nowIso(now);
  for (const r of open) await db.prepare("UPDATE inbox_scheduled SET status = 'cancelled', updated_at = ? WHERE id = ? AND status IN ('pending','failed','missed')").run(nowS, r.id);
  const kept = new Set(parts.map((p) => p.media?.url).filter(Boolean));
  await deleteOwnedUploads({ userId: owner }, open.map((r) => r.media_url).filter((u) => u && !kept.has(u)), { folder: 'inbox' });
  const batchId = row.batch_id || newId('ibb');
  const nextSeq = Math.max(-1, ...rows.map((r) => Number(r.seq))) + 1;
  // Sin elección nueva, sigue la que tenía lo que faltaba (editar el texto no la cambia).
  const keepAll = typeof input.replyAll === 'boolean' ? input.replyAll : Number(open[0].reply_all ?? 1) !== 0;
  const keepBcc = thread.channel !== 'gmail' ? [] : input.bcc ? scheduledBcc(input.bcc.join(',')) : scheduledBcc(open[0].reply_bcc);
  // "Cancelar si responde": sigue contando desde cuando se pidió (editar el texto no lo reinicia); activarlo ahora cuenta desde ahora.
  const had = open[0].stop_on_reply_since ?? null;
  const stopSince = input.stopOnReply === undefined ? had : input.stopOnReply ? (had ?? nowS) : null;
  // Desde qué dirección sale (un alias "Enviar como"): editar la secuencia no la cambia.
  await insertParts(owner, thread.id, batchId, row.batch_id ? nextSeq : 0, at, parts, now, thread.channel !== 'gmail' || keepAll, keepBcc, stopSince, thread.channel === 'gmail' ? (open[0].reply_from ?? '') : '');
  return (await listScheduled(owner, thread.id)).filter((s) => s.batchId === batchId);
}

/** Cancela lo que falta de la secuencia (todas sus partes sin mandar). */
export async function cancelBatch(owner: string, id: string, now = new Date()): Promise<void> {
  const { rows } = await batchOf(owner, id);
  const open = rows.filter((r) => OPEN.has(r.status));
  if (!open.length) throw new InboxError('not_found', 404);
  for (const r of open) {
    await getDb().prepare("UPDATE inbox_scheduled SET status = 'cancelled', updated_at = ? WHERE id = ? AND status IN ('pending','failed','missed')").run(nowIso(now), r.id);
  }
  await deleteOwnedUploads({ userId: owner }, open.map((r) => r.media_url).filter(Boolean), { folder: 'inbox' });
}

/** La primera parte que falta mandar de la secuencia (para "Enviar ya"). */
export async function firstOpenPart(owner: string, id: string): Promise<ScheduledRow> {
  const { rows } = await batchOf(owner, id);
  const first = rows.find((r) => OPEN.has(r.status) || r.status === 'sending');
  if (!first) throw new InboxError('not_found', 404);
  if (first.status === 'sending') throw new InboxError('busy', 409);
  return first;
}

/**
 * Siguiente parte pendiente después de `row` en su secuencia. Su hora pasa a
 * ser ahora + su espera: la espera se cuenta desde que salió el anterior (que
 * pudo salir tarde, o antes con "Enviar ya").
 */
export async function scheduleNextPart(row: ScheduledRow, now: Date): Promise<ScheduledRow | null> {
  if (!row.batch_id) return null;
  const next = (await getDb()
    .prepare("SELECT * FROM inbox_scheduled WHERE owner_id = ? AND batch_id = ? AND seq > ? AND status = 'pending' ORDER BY seq LIMIT 1")
    .get(row.owner_id, row.batch_id, row.seq)) as ScheduledRow | undefined;
  if (!next) return null;
  const at = new Date(now.getTime() + Number(next.delay_s) * 1000).toISOString();
  if (next.send_at !== at) {
    await getDb().prepare("UPDATE inbox_scheduled SET send_at = ?, updated_at = ? WHERE id = ? AND status = 'pending'").run(at, nowIso(now), next.id);
    next.send_at = at;
  }
  return next;
}

/**
 * "Cancelar si responde": los programados (y lo que falta de sus secuencias) de los hilos donde la otra persona
 * escribió después de pedirlo quedan cancelados con error 'replied'; sus archivos se borran. Cada fila se cancela
 * con su condición (compare-and-set), así dos corridas a la vez no se pisan. `threadId` mira solo ese hilo y
 * `owner` solo los de esa persona (las listas lo corren antes de responder, así no muestran uno que ya no sale).
 * Devuelve cuántos mensajes no van a salir.
 */
export async function stopReplied(now = new Date(), scope: { threadId?: string; owner?: string } = {}): Promise<number> {
  const db = getDb();
  const rows = (await db
    .prepare(
      `SELECT s.id, s.owner_id, s.media_url FROM inbox_scheduled s JOIN inbox_threads t ON t.id = s.thread_id
       WHERE s.status IN ('pending','failed','missed') AND s.stop_on_reply_since IS NOT NULL
         AND t.last_inbound_at IS NOT NULL AND t.last_inbound_at > s.stop_on_reply_since
         ${scope.threadId ? 'AND s.thread_id = ?' : ''} ${scope.owner ? 'AND s.owner_id = ?' : ''} LIMIT 500`,
    )
    .all(...(scope.threadId ? [scope.threadId] : []), ...(scope.owner ? [scope.owner] : []))) as Array<{ id: string; owner_id: string; media_url: string }>;
  let n = 0;
  for (const r of rows) {
    const res = await db
      .prepare("UPDATE inbox_scheduled SET status = 'cancelled', error = 'replied', updated_at = ? WHERE id = ? AND status IN ('pending','failed','missed')")
      .run(nowIso(now), r.id);
    if (res.changes === 0) continue;
    n++;
    if (r.media_url) await deleteOwnedUploads({ userId: r.owner_id }, [r.media_url], { folder: 'inbox' }).catch(() => undefined);
  }
  return n;
}

/**
 * Parte de una secuencia que todavía espera a una anterior (que no salió ni se
 * canceló). En SQL, sobre el alias s.
 */
export const BLOCKED_SQL =
  "(s.batch_id <> '' AND EXISTS (SELECT 1 FROM inbox_scheduled p WHERE p.batch_id = s.batch_id AND p.owner_id = s.owner_id AND p.seq < s.seq AND p.status NOT IN ('sent','cancelled')))";

/**
 * Bytes de un archivo subido para Inbox: solo uno de /api/files que sea de `owner` (la persona dueña del Inbox) y de
 * la carpeta de Inbox. Uno de antes (/uploads, Blob público), sin registro de dueño, no se lee: media_reattach.
 */
export async function readInboxMedia(url: string, owner: string): Promise<Buffer> {
  if (isLegacyInboxMediaUrl(url)) {
    // Uno de antes que la migración registró como de esta persona (y de Inbox): se lee por su fila. Si no, volver a adjuntar.
    const { ownedLegacyRow, readFileBytes } = await import('../files/store');
    const row = await ownedLegacyRow(url, { userId: owner });
    if (row && row.folder === 'inbox' && row.size > MAX_SCHEDULED_MEDIA) throw new InboxError('too_large', 413);
    const data = row && row.folder === 'inbox' ? await readFileBytes(row, MAX_SCHEDULED_MEDIA) : null;
    if (!data) throw new InboxError('media_reattach', 410);
    return data;
  }
  if (!isInboxMediaUrl(url)) throw new InboxError('media_unavailable', 410);
  if (!(await ownedInboxFile(url, owner))) throw new InboxError('media_unavailable', 410);
  const { readUploadBytes } = await import('../uploads');
  const data = await readUploadBytes(url, { userId: owner }, MAX_SCHEDULED_MEDIA);
  if (!data) throw new InboxError('media_unavailable', 410);
  return data;
}
