/**
 * Inbox y Lines: archivar o desarchivar en WhatsApp lo que se hace acá.
 *
 * - Cada pedido deja una fila por chat (wa_archive_push) con el último estado
 *   pedido y un `version` que sube con cada pedido. Se manda después de
 *   responder (next/server `after`) y, si falla, se reintenta con backoff desde
 *   el cron de cada minuto. Archivar y deshacer enseguida deja una sola fila:
 *   gana lo último.
 * - Antes de mandar se mira el chat: si su estado ya no es el pedido (llegó un
 *   mensaje que lo desarchivó, o se cambió desde el teléfono), no se manda.
 * - El eco: WhatsApp avisa del cambio que acabamos de mandar. Un aviso que
 *   coincide con lo pedido no cambia nada. Uno que repite el pedido anterior
 *   en los segundos siguientes a cambiarlo (archivar y deshacer enseguida) es
 *   el eco viejo y se ignora. Cualquier otro manda el teléfono, y el pedido
 *   pendiente se cancela. Los avisos de WhatsApp nunca generan un pedido: no
 *   hay ida y vuelta.
 *
 * Server-only.
 */
import { after } from 'next/server';
import { getDb, type BatchStatement } from './db';
import { ProviderError, isGroupJid, isLidJid, lidDigits, phoneDigits, type ArchiveRef, type GroupsProvider } from './groups-provider';

export type ArchiveApp = 'inbox' | 'lines';

/** Un aviso de WhatsApp igual al pedido anterior, si el último es de hace menos que esto, es el eco viejo. */
export const ECHO_WINDOW_MS = 15_000;
/** Esperas entre reintentos: 30 s, 2 min, 10 min, 1 h, 6 h. Después se deja. */
export const RETRY_BACKOFF_MS = [30_000, 120_000, 600_000, 3_600_000, 21_600_000];
const CLAIM_MS = 60_000;
/**
 * Ritmo por cuenta o número: como mucho un cambio cada PACE_GAP_MS y PACE_PER_MINUTE por minuto. Archivar muchos
 * chats de golpe mandaba decenas de cambios a WhatsApp en segundos; ningún teléfono hace eso.
 */
export const PACE_GAP_MS = 3_000;
export const PACE_PER_MINUTE = 12;
/** Chats que se mandan en el momento (el resto, en el cron). */
const NOW_LIMIT = 50;

export interface PushRow {
  app: ArchiveApp;
  chat_id: string;
  scope_id: string;
  archived: number;
  version: number;
  requested_at: string;
  attempts: number;
  next_at: string;
  claimed_until: string | null;
  done_at: string | null;
  last_error: string;
  sent: string;
  sent_count: number;
  /** El estado pedido antes del último (para reconocer su eco). */
  prev_archived: number | null;
  prev_at: string | null;
  confirmed_at?: string | null;
  verify_step?: number;
}

type Attempt =
  | { kind: 'sent'; sent: string }
  /** No hay nada que mandar (chat borrado, proveedor sin archivar, el estado cambió). */
  | { kind: 'skip'; reason: string }
  | { kind: 'fail'; error: string; retry: boolean; status?: number };

/** Lo que hace cada app para mandar un pedido (estado actual, proveedor y mensaje de referencia). */
interface Target {
  /** Estado actual del chat acá (null: el chat no existe o no es de WhatsApp). */
  archived: boolean | null;
  connected: boolean;
  provider: () => GroupsProvider;
  chatJid: string;
  /** Libreta de la cuenta o número (para el id alternativo lid ↔ teléfono). */
  contacts: { app: ArchiveApp; accountId: string };
  ref: (jid: string) => Promise<ArchiveRef | undefined>;
  /** Última actividad del chat en segundos (último mensaje, o cuando se creó): para archivar sin mensaje de referencia. */
  activity: number;
  /** Anota (o borra, con '') que la línea no puede sincronizar el archivado con WhatsApp. */
  setSyncError: (code: string) => Promise<void>;
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

/** Anota el pedido (uno por chat: el último manda). */
export async function queueArchivePush(app: ArchiveApp, scopeId: string, chatIds: string[], archived: boolean, now = new Date()): Promise<void> {
  const db = getDb();
  const at = now.toISOString();
  for (const id of [...new Set(chatIds)].slice(0, 500)) {
    await db
      .prepare(
        `INSERT INTO wa_archive_push (app, chat_id, scope_id, archived, version, requested_at, attempts, next_at, done_at, last_error)
         VALUES (?, ?, ?, ?, 1, ?, 0, ?, NULL, '')
         ON CONFLICT(app, chat_id) DO UPDATE SET prev_archived = wa_archive_push.archived, prev_at = wa_archive_push.requested_at,
           archived = excluded.archived, scope_id = excluded.scope_id, version = wa_archive_push.version + 1, confirmed_at = NULL, verify_step = 0,
           requested_at = excluded.requested_at, attempts = 0, next_at = excluded.next_at, done_at = NULL, last_error = ''`,
      )
      .run(app, id, scopeId, archived ? 1 : 0, at, at);
  }
}

/** Anota y manda después de responder (fuera de un request, acá mismo). */
export async function requestArchivePush(app: ArchiveApp, scopeId: string, chatIds: string[], archived: boolean): Promise<void> {
  if (!chatIds.length) return;
  await queueArchivePush(app, scopeId, chatIds, archived);
  const ids = [...new Set(chatIds)].slice(0, NOW_LIMIT);
  const job = async () => {
    // Con ritmo: entre uno y otro se espera (hasta 40 s en total); lo que no entra lo manda el cron.
    const until = Date.now() + 40_000;
    for (const id of ids) {
      const left = until - Date.now();
      if (left <= 0) break;
      await flushArchivePush(app, id, undefined, { waitUpToMs: Math.min(PACE_GAP_MS + 500, left) }).catch((err) => logFailure(app, 'flush_error', err));
    }
  };
  try {
    after(job);
  } catch {
    // Sin request (tests, cron, scripts): en el momento.
    await job();
  }
}

/** El motivo con que queda anotado un desarchivado que hizo un mensaje enviado (nada salió a WhatsApp). */
export const UNARCHIVED_BY_SEND = 'by_send';

/**
 * Un mensaje que sale desarchiva el chat, acá y en WhatsApp (lo hace WhatsApp solo): no se le manda nada. Queda
 * anotado como pedido ya cumplido ("no archivado"), en la misma ida a la base que el mensaje y ANTES de tocar el
 * chat: cancela un archivado que esperaba su turno y, si la persona vuelve a archivar enseguida (Deshacer), el aviso
 * de desarchivado que el teléfono manda por el mensaje se reconoce como eco viejo (isArchiveEcho) y no lo pisa.
 * `chatWhere` elige el chat (alias c), solo si está archivado.
 */
export function sendUnarchiveMark(app: ArchiveApp, chatWhere: string, whereArgs: Array<string | number>, at = new Date().toISOString()): BatchStatement {
  const from =
    app === 'inbox'
      ? "SELECT 'inbox', c.id, c.owner_id, 0, 1, ?, 0, ?, ?, ? FROM inbox_threads c WHERE c.channel = 'whatsapp' AND (c.archived_at IS NOT NULL OR c.done_at IS NOT NULL) AND c.keep_archived = 0"
      : "SELECT 'lines', c.id, c.user_id, 0, 1, ?, 0, ?, ?, ? FROM groups_chats c WHERE c.archived_at IS NOT NULL AND c.keep_archived = 0";
  return {
    sql: `INSERT INTO wa_archive_push (app, chat_id, scope_id, archived, version, requested_at, attempts, next_at, done_at, last_error)
       ${from} AND ${chatWhere}
       ON CONFLICT(app, chat_id) DO UPDATE SET prev_archived = wa_archive_push.archived, prev_at = wa_archive_push.requested_at,
         archived = 0, scope_id = excluded.scope_id, version = wa_archive_push.version + 1, confirmed_at = NULL, verify_step = 0, requested_at = excluded.requested_at,
         attempts = 0, next_at = excluded.next_at, claimed_until = NULL, done_at = excluded.done_at, last_error = excluded.last_error`,
    args: [at, at, at, UNARCHIVED_BY_SEND, ...whereArgs],
  };
}

/**
 * Un mensaje que llega a un chat pospuesto lo trae de vuelta (termina el pospuesto y lo saca de Archivados). Si fue
 * el pospuesto el que lo archivó, el desarchivado también va a WhatsApp: con "mantener archivados" el teléfono lo deja
 * archivado aunque llegue el mensaje. Queda como pedido pendiente, en la misma ida a la base que el mensaje y ANTES de
 * tocar el chat; lo manda el cron del minuto. Si el teléfono ya lo desarchivó solo, su aviso coincide con lo de acá y
 * no cambia nada. `chatWhere` elige el chat (alias c).
 */
export function snoozeWakeMark(app: ArchiveApp, chatWhere: string, whereArgs: Array<string | number>, at = new Date().toISOString()): BatchStatement {
  const snoozed = 'c.snoozed_until IS NOT NULL AND c.snooze_archived = 1 AND c.archived_at IS NOT NULL';
  const from =
    app === 'inbox'
      ? `SELECT 'inbox', c.id, c.owner_id, 0, 1, ?, 0, ?, NULL, '' FROM inbox_threads c WHERE c.channel = 'whatsapp' AND ${snoozed}`
      : `SELECT 'lines', c.id, c.user_id, 0, 1, ?, 0, ?, NULL, '' FROM groups_chats c WHERE ${snoozed}`;
  return {
    sql: `INSERT INTO wa_archive_push (app, chat_id, scope_id, archived, version, requested_at, attempts, next_at, done_at, last_error)
       ${from} AND ${chatWhere}
       ON CONFLICT(app, chat_id) DO UPDATE SET prev_archived = wa_archive_push.archived, prev_at = wa_archive_push.requested_at,
         archived = 0, scope_id = excluded.scope_id, version = wa_archive_push.version + 1, confirmed_at = NULL, verify_step = 0, requested_at = excluded.requested_at,
         attempts = 0, next_at = excluded.next_at, claimed_until = NULL, done_at = NULL, last_error = ''`,
    args: [at, at, ...whereArgs],
  };
}

/**
 * "Mantener archivado": WhatsApp saca un chat de Archivados con cada mensaje (salvo que la cuenta tenga prendido
 * "Mantener chats archivados" en el teléfono). Acá el chat sigue archivado (trigger de 20261115_2258_chat_keep_archived),
 * pero en el teléfono no: después de cada mensaje, guardado, se lo vuelve a archivar en WhatsApp, con ese mensaje (el
 * más nuevo) de referencia; con uno más viejo el teléfono no lo deja archivado.
 *
 * Una vez por chat cada KEEP_REARCHIVE_DEBOUNCE_MS: el primer mensaje deja el pedido para dentro de ese tiempo, y los
 * que llegan mientras espera se suman a ese pedido (al mandarlo se toma el mensaje más nuevo). Un pedido que espera su
 * reintento tampoco se pisa (respeta el backoff), y una línea que no puede sincronizar el archivado
 * (archive_sync_error) no anota nada: no vuelve a intentar con cada mensaje hasta que se la vuelva a vincular.
 */
export const KEEP_REARCHIVE_DEBOUNCE_MS = 20_000;

/** Anota el re-archivado de un chat con "Mantener archivado". true si quedó un pedido nuevo (false: ya había uno, o no corresponde). */
export async function queueKeepArchived(app: ArchiveApp, chatId: string, now = new Date()): Promise<boolean> {
  const at = now.toISOString();
  const from =
    app === 'inbox'
      ? `SELECT 'inbox', c.id, c.owner_id, 1, 1, ?, 0, ?, NULL, '' FROM inbox_threads c
          WHERE c.id = ? AND c.channel = 'whatsapp' AND c.keep_archived = 1 AND c.archived_at IS NOT NULL
            AND COALESCE((SELECT archive_sync_error FROM inbox_accounts a WHERE a.id = c.account_id), '') = ''`
      : `SELECT 'lines', c.id, c.user_id, 1, 1, ?, 0, ?, NULL, '' FROM groups_chats c
          WHERE c.id = ? AND c.keep_archived = 1 AND c.archived_at IS NOT NULL AND c.hidden_at IS NULL
            AND COALESCE((SELECT archive_sync_error FROM groups_numbers n WHERE n.id = c.number_id), '') = ''`;
  const res = await getDb()
    .prepare(
      `INSERT INTO wa_archive_push (app, chat_id, scope_id, archived, version, requested_at, attempts, next_at, done_at, last_error)
       ${from}
       ON CONFLICT(app, chat_id) DO UPDATE SET prev_archived = wa_archive_push.archived, prev_at = wa_archive_push.requested_at,
         archived = 1, scope_id = excluded.scope_id, version = wa_archive_push.version + 1, confirmed_at = NULL, verify_step = 0, requested_at = excluded.requested_at,
         attempts = 0, next_at = excluded.next_at, claimed_until = NULL, done_at = NULL, last_error = ''
       WHERE NOT (wa_archive_push.done_at IS NULL AND wa_archive_push.archived = 1)`,
    )
    .run(at, iso(now.getTime() + KEEP_REARCHIVE_DEBOUNCE_MS), chatId);
  return res.changes > 0;
}

/**
 * Después de guardar un mensaje (que llega o que sale) en un chat con "Mantener archivado": anota el re-archivado y,
 * si es un pedido nuevo, lo manda después de responder, pasado el tiempo de espera. Si esa espera no llega a correr,
 * lo manda el cron del minuto. Nunca falla ni demora a quien llama (el webhook).
 */
export async function reArchiveKept(app: ArchiveApp, chatId: string): Promise<void> {
  try {
    if (!(await queueKeepArchived(app, chatId))) return;
  } catch (err) {
    logFailure(app, 'keep_queue_error', err);
    return;
  }
  const job = async () => {
    await new Promise((r) => setTimeout(r, KEEP_REARCHIVE_DEBOUNCE_MS + 250));
    await flushArchivePush(app, chatId, undefined, { waitUpToMs: PACE_GAP_MS + 500 }).catch((err) => logFailure(app, 'flush_error', err));
  };
  try {
    after(job);
  } catch {
    // Sin request (tests, scripts): queda para el cron del minuto.
  }
}

/** Un desarchivado del teléfono a menos de esto de un mensaje (o de un re-archivado nuestro) es el que hace WhatsApp por el mensaje. */
export const MESSAGE_UNARCHIVE_WINDOW_MS = 120_000;
/** Cuánto se espera antes de tomar un desarchivado como hecho a mano: el mensaje que lo causó puede guardarse un poco después. */
export const PHONE_UNARCHIVE_SETTLE_MS = 8_000;

/**
 * Un "desarchivado" que avisa WhatsApp para un chat con "Mantener archivado". Hay dos:
 * - el que el gateway (Baileys) deriva de cada mensaje nuevo cuando la cuenta no mantiene archivados: llega como
 *   CHATS_UPDATE { archived: false }, igual que uno del teléfono. Es justo el que corregimos re-archivando.
 * - el que hizo la persona en el teléfono (Desarchivar).
 * Se distinguen por el momento: si hay un re-archivado pendiente, o se anotó o mandó uno, o llegó un mensaje, en los
 * últimos MESSAGE_UNARCHIVE_WINDOW_MS, es el del mensaje ('message'). Si no, el de la persona ('phone').
 */
export async function keptUnarchiveCause(app: ArchiveApp, chat: { id: string; last_message_at: string | null }, now = Date.now()): Promise<'message' | 'phone'> {
  const since = now - MESSAGE_UNARCHIVE_WINDOW_MS;
  const row = await getArchivePush(app, chat.id);
  if (row && row.archived === 1) {
    if (!row.done_at) return 'message';
    if (Math.max(Date.parse(row.requested_at) || 0, Date.parse(row.done_at) || 0) >= since) return 'message';
  }
  const last = chat.last_message_at ? secondsOf(chat.last_message_at) * 1000 : 0;
  return last >= since ? 'message' : 'phone';
}

/**
 * La persona sacó de Archivados en el teléfono un chat con "Mantener archivado": acá se hace lo mismo que desarchivarlo a
 * mano (sale de Archivados y la marca se apaga, en el mismo UPDATE, así el trigger lo deja pasar), y no se re-archiva
 * más. Se decide pasado PHONE_UNARCHIVE_SETTLE_MS, por si el aviso llegó antes que el mensaje que lo causó. Nunca manda
 * nada a WhatsApp. Devuelve si lo aplicó.
 */
export async function releaseKeptOnPhoneUnarchive(app: ArchiveApp, chatId: string, settleMs = PHONE_UNARCHIVE_SETTLE_MS): Promise<boolean> {
  if (settleMs > 0) await new Promise((r) => setTimeout(r, settleMs));
  const db = getDb();
  const table = app === 'inbox' ? 'inbox_threads' : 'groups_chats';
  const chat = (await db.prepare(`SELECT id, last_message_at, keep_archived, archived_at FROM ${table} WHERE id = ?`).get(chatId)) as
    | { id: string; last_message_at: string | null; keep_archived: number; archived_at: string | null }
    | undefined;
  if (!chat || chat.keep_archived !== 1 || !chat.archived_at) return false;
  if ((await keptUnarchiveCause(app, chat)) === 'message') return false;
  const now = new Date().toISOString();
  const extra = app === 'inbox' ? ', done_at = NULL' : '';
  const res = await db
    .prepare(
      `UPDATE ${table} SET keep_archived = 0, archived_at = NULL${extra}, snoozed_until = NULL, snooze_archived = 0, updated_at = ?
        WHERE id = ? AND keep_archived = 1`,
    )
    .run(now, chatId);
  return res.changes > 0;
}

/** Corre releaseKeptOnPhoneUnarchive después de responder (fuera de un request, acá mismo y sin esperar). */
export async function releaseKeptLater(app: ArchiveApp, chatId: string, onApplied?: () => void): Promise<void> {
  const job = async () => {
    const ok = await releaseKeptOnPhoneUnarchive(app, chatId).catch(() => false);
    if (ok) onApplied?.();
  };
  try {
    after(job);
  } catch {
    if (await releaseKeptOnPhoneUnarchive(app, chatId, 0).catch(() => false)) onApplied?.();
  }
}

/** Anota y manda lo que se pueda ya, sin esperar el ritmo (lo demás, el cron). Para el cron que despierta pospuestos. */
export async function queueAndFlushArchivePush(app: ArchiveApp, scopeId: string, chatIds: string[], archived: boolean, now = new Date()): Promise<void> {
  if (!chatIds.length) return;
  await queueArchivePush(app, scopeId, chatIds, archived, now);
  for (const id of [...new Set(chatIds)].slice(0, 20)) {
    await flushArchivePush(app, id, () => Math.max(Date.now(), now.getTime())).catch((err) => logFailure(app, 'flush_error', err));
  }
}

export async function getArchivePush(app: ArchiveApp, chatId: string): Promise<PushRow | undefined> {
  return (await getDb().prepare('SELECT * FROM wa_archive_push WHERE app = ? AND chat_id = ?').get(app, chatId)) as PushRow | undefined;
}

function logFailure(app: ArchiveApp, code: string, err?: unknown) {
  // Sin datos del chat: solo la app y el código.
  // eslint-disable-next-line no-console
  console.warn(`[wa-archive] ${app} push failed: ${code}${err instanceof ProviderError ? ` (${err.code})` : ''}`);
}

/**
 * Manda el pedido pendiente de un chat si le toca (claim por fila: dos corridas
 * no lo mandan dos veces). Si mientras tanto llegó otro pedido, se manda ese.
 */
export async function flushArchivePush(
  app: ArchiveApp,
  chatId: string,
  now = () => Date.now(),
  opts: { waitUpToMs?: number } = {},
): Promise<'sent' | 'skipped' | 'failed' | 'idle'> {
  const db = getDb();
  for (let round = 0; round < 3; round++) {
    const row = await getArchivePush(app, chatId);
    let t = now();
    if (!row || row.done_at || Date.parse(row.next_at) > t) return 'idle';
    const wait = await paceDelay(app, row.scope_id, t);
    if (wait > 0) {
      if (wait > (opts.waitUpToMs ?? 0)) {
        await db.prepare('UPDATE wa_archive_push SET next_at = ? WHERE app = ? AND chat_id = ? AND version = ?').run(iso(t + wait), app, chatId, row.version);
        return 'idle';
      }
      await new Promise((r) => setTimeout(r, wait));
      t = now();
    }
    const claim = await db
      .prepare(
        `UPDATE wa_archive_push SET claimed_until = ? WHERE app = ? AND chat_id = ? AND version = ? AND done_at IS NULL
           AND (claimed_until IS NULL OR claimed_until < ?)`,
      )
      .run(iso(t + CLAIM_MS), app, chatId, row.version, iso(t));
    if (claim.changes === 0) return 'idle';
    let result: Attempt;
    try {
      result = await attempt(row);
    } catch (err) {
      result = { kind: 'fail', error: err instanceof ProviderError ? err.code : 'error', retry: true, status: err instanceof ProviderError ? err.httpStatus : undefined };
    }
    const end = now();
    let res: { changes: number };
    if (result.kind === 'sent') {
      console.info(`[wa-archive] ${app} push sent: ${result.sent.slice(0, 300)}`);
      res = await db
        .prepare(
          `UPDATE wa_archive_push SET done_at = ?, claimed_until = NULL, last_error = '', sent = ?, sent_count = sent_count + 1
           WHERE app = ? AND chat_id = ? AND version = ?`,
        )
        .run(iso(end), result.sent.slice(0, 2000), app, chatId, row.version);
      // Llegó otro pedido mientras se mandaba este: se cuenta el envío y se sigue con el nuevo.
      if (res.changes === 0) await db.prepare('UPDATE wa_archive_push SET sent_count = sent_count + 1, sent = ? WHERE app = ? AND chat_id = ?').run(result.sent.slice(0, 2000), app, chatId);
    } else if (result.kind === 'skip') {
      // Sin esto un pedido que no sale no deja rastro: queda en el log de Vercel con el motivo.
      console.info(`[wa-archive] ${app} push skipped: ${result.reason}`);
      res = await db
        .prepare('UPDATE wa_archive_push SET done_at = ?, claimed_until = NULL, last_error = ? WHERE app = ? AND chat_id = ? AND version = ?')
        .run(iso(end), result.reason, app, chatId, row.version);
    } else {
      const attempts = row.attempts + 1;
      const giveUp = !result.retry || attempts > RETRY_BACKOFF_MS.length;
      logFailure(app, `${result.error}${result.status ? ` (http ${result.status})` : ''}${giveUp ? ', gave up' : ''}`);
      res = await db
        .prepare(
          `UPDATE wa_archive_push SET attempts = ?, last_error = ?, claimed_until = NULL, next_at = ?, done_at = ?
           WHERE app = ? AND chat_id = ? AND version = ?`,
        )
        .run(attempts, result.error.slice(0, 200), iso(end + (RETRY_BACKOFF_MS[attempts - 1] ?? 0)), giveUp ? iso(end) : null, app, chatId, row.version);
    }
    if (res.changes > 0) return result.kind === 'sent' ? 'sent' : result.kind === 'skip' ? 'skipped' : 'failed';
    // Hay un pedido más nuevo: se suelta el claim y se manda ese.
    await db.prepare('UPDATE wa_archive_push SET claimed_until = NULL WHERE app = ? AND chat_id = ?').run(app, chatId);
  }
  return 'idle';
}

/** Cuánto falta para poder mandar otro cambio de esta cuenta o número (0: ya). */
export async function paceDelay(app: ArchiveApp, scopeId: string, t: number): Promise<number> {
  const r = (await getDb()
    .prepare(
      `SELECT MAX(done_at) AS last, COUNT(*) AS n, MIN(done_at) AS first FROM wa_archive_push
        WHERE app = ? AND scope_id = ? AND sent_count > 0 AND last_error = '' AND done_at > ?`,
    )
    .get(app, scopeId, iso(t - 60_000))) as { last: string | null; n: number; first: string | null } | undefined;
  if (!r?.last) return 0;
  const gap = Date.parse(r.last) + PACE_GAP_MS - t;
  const minute = Number(r.n) >= PACE_PER_MINUTE && r.first ? Date.parse(r.first) + 60_000 - t : 0;
  return Math.max(0, gap, minute);
}

/** Cron: los pedidos que esperan su reintento (y los que no se mandaron en el momento). */
export async function runArchivePushes(opts: { limit?: number; deadline?: number } = {}, now = new Date()): Promise<{ sent: number; failed: number }> {
  const db = getDb();
  // Los que el teléfono no confirmó vuelven a la cola con otra forma (verifyArchivePushes).
  await verifyArchivePushes({}, now.getTime()).catch(() => 0);
  const rows = (await db
    .prepare('SELECT app, chat_id FROM wa_archive_push WHERE done_at IS NULL AND next_at <= ? ORDER BY next_at LIMIT ?')
    .all(now.toISOString(), Math.max(1, Math.min(opts.limit ?? 100, 500)))) as Array<{ app: ArchiveApp; chat_id: string }>;
  let sent = 0;
  let failed = 0;
  for (const r of rows) {
    if (opts.deadline && Date.now() > opts.deadline) break;
    const out = await flushArchivePush(r.app, r.chat_id, () => Math.max(Date.now(), now.getTime()), { waitUpToMs: PACE_GAP_MS + 500 }).catch(() => 'failed' as const);
    if (out === 'sent') sent++;
    if (out === 'failed') failed++;
  }
  // Lo terminado hace más de una semana ya no sirve ni para el eco.
  await db.prepare('DELETE FROM wa_archive_push WHERE done_at IS NOT NULL AND done_at < ?').run(iso(now.getTime() - 7 * 86_400_000));
  return { sent, failed };
}

/** Sin confirmación del teléfono en este tiempo, el envío se toma como no tomado y se prueba otra forma. */
export const VERIFY_AFTER_MS = 10 * 60_000;
/** Más viejo que esto ya no se reintenta (el estado pudo cambiar a mano en el teléfono). */
export const VERIFY_WITHIN_MS = 6 * 60 * 60_000;
/** Solo en líneas donde el teléfono confirmó algo en este tiempo: sin esa prueba, no llegar la confirmación no dice nada. */
export const VERIFY_PROOF_MS = 7 * 86_400_000;
/** Pasos extra: 1 = el otro id del 1:1 (o el rango si no hay otro), 2 = el rango con la hora. */
export const VERIFY_MAX_STEP = 2;

/**
 * El teléfono avisó el mismo estado que pedimos (un "ya está así"): el envío quedó tomado. Nunca lanza.
 */
export async function noteArchiveConfirmed(app: ArchiveApp, chatId: string, archived: boolean, now = Date.now()): Promise<void> {
  try {
    await getDb()
      .prepare(
        `UPDATE wa_archive_push SET confirmed_at = ? WHERE app = ? AND chat_id = ? AND archived = ? AND done_at IS NOT NULL
           AND sent_count > 0 AND confirmed_at IS NULL`,
      )
      .run(iso(now), app, chatId, archived ? 1 : 0);
  } catch {
    // Solo sirve para verifyArchivePushes: si falla, ese envío no se reintenta con otra forma.
  }
}

/**
 * Cron: envíos que salieron bien pero el teléfono no confirmó en VERIFY_AFTER_MS (pasa con un 1:1 que WhatsApp tiene
 * guardado por número mientras los mensajes llegan por lid, o con una referencia que el teléfono no reconoce: responde
 * bien y descarta el cambio sin avisar). Se vuelven a mandar, uno por vez y con el ritmo de siempre, con la forma del
 * paso siguiente (attempt). Solo en líneas donde el teléfono sí confirmó algo hace poco, y como mucho VERIFY_MAX_STEP
 * veces por pedido: un pedido nuevo del mismo chat vuelve a empezar.
 */
export async function verifyArchivePushes(opts: { limit?: number } = {}, now = Date.now()): Promise<number> {
  const db = getDb();
  const rows = (await db
    .prepare(
      `SELECT p.app, p.chat_id, p.version, p.verify_step FROM wa_archive_push p
        WHERE p.done_at IS NOT NULL AND p.last_error = '' AND p.sent_count > 0 AND p.confirmed_at IS NULL
          AND p.verify_step < ? AND p.done_at < ? AND p.done_at > ?
          AND EXISTS (SELECT 1 FROM wa_archive_push q WHERE q.app = p.app AND q.scope_id = p.scope_id AND q.confirmed_at > ?)
        ORDER BY p.done_at LIMIT ?`,
    )
    .all(VERIFY_MAX_STEP, iso(now - VERIFY_AFTER_MS), iso(now - VERIFY_WITHIN_MS), iso(now - VERIFY_PROOF_MS), Math.max(1, Math.min(opts.limit ?? 20, 100)))) as Array<{
    app: ArchiveApp;
    chat_id: string;
    version: number;
    verify_step: number;
  }>;
  let queued = 0;
  for (const r of rows) {
    const res = await db
      .prepare(
        `UPDATE wa_archive_push SET verify_step = verify_step + 1, done_at = NULL, attempts = 0, next_at = ?, claimed_until = NULL
          WHERE app = ? AND chat_id = ? AND version = ? AND confirmed_at IS NULL AND done_at IS NOT NULL`,
      )
      .run(iso(now), r.app, r.chat_id, r.version);
    if (res.changes > 0) {
      queued++;
      // eslint-disable-next-line no-console
      console.info(`[wa-archive] ${r.app} push not confirmed, retry step ${Number(r.verify_step) + 1}`);
    }
  }
  return queued;
}

/**
 * Un aviso de archivado que llega de WhatsApp: ¿es el eco viejo de un pedido
 * nuestro (el anterior al último, cambiado hace segundos)? true = ignorarlo.
 * Si no lo es y contradice un pedido pendiente, manda el teléfono: el pedido
 * se cancela.
 */
export async function isArchiveEcho(app: ArchiveApp, chatId: string, archived: boolean, now = Date.now()): Promise<boolean> {
  const row = await getArchivePush(app, chatId);
  if (!row) return false;
  if ((row.archived === 1) === archived) return false;
  const changedAt = Math.max(Date.parse(row.requested_at) || 0, row.done_at ? Date.parse(row.done_at) || 0 : 0);
  if (row.prev_archived !== null && (row.prev_archived === 1) === archived && now - changedAt < ECHO_WINDOW_MS) return true;
  if (!row.done_at) {
    await getDb()
      .prepare("UPDATE wa_archive_push SET done_at = ?, last_error = 'superseded_by_phone' WHERE app = ? AND chat_id = ? AND version = ? AND done_at IS NULL")
      .run(iso(now), app, chatId, row.version);
  }
  return false;
}

/**
 * Qué se hizo con un archivado que llegó desde el teléfono, en los logs (sin el número: solo el tipo de id y sus
 * últimos 2 dígitos). Siempre devuelve false salvo 'applied', para usarlo como return.
 */
export function traceArchive(app: ArchiveApp, jid: string, archived: boolean, result: 'not_found' | 'hidden' | 'same' | 'echo' | 'stale' | 'kept' | 'deferred' | 'applied'): boolean {
  const kind = isGroupJid(jid) ? 'group' : isLidJid(jid) ? 'lid' : 'pn';
  // eslint-disable-next-line no-console
  console.info('[wa-archive] phone', JSON.stringify({ app, kind, tail: jid.split('@')[0].slice(-2), archived, result }));
  return result === 'applied';
}

/**
 * ¿El teléfono quiere desarchivar un chat archivado acá, con el archivado de la
 * línea roto (archive_sync_error)? Entonces el "no archivado" es el estado viejo
 * del teléfono, al que nunca llegó nuestro archivado: no se aplica (si no, lo
 * archivado en zerosoft vuelve solo a la bandeja).
 */
export async function isStaleUnarchive(app: ArchiveApp, scopeId: string, archived: boolean): Promise<boolean> {
  if (archived) return false;
  const table = app === 'inbox' ? 'inbox_accounts' : 'groups_numbers';
  const row = (await getDb().prepare(`SELECT archive_sync_error FROM ${table} WHERE id = ?`).get(scopeId)) as { archive_sync_error?: string } | undefined;
  return !!row?.archive_sync_error;
}

/** El mismo chat 1:1 con el otro id que conoce WhatsApp (teléfono ↔ lid), si la libreta lo sabe. */
export async function altJid(contacts: Target['contacts'], jid: string): Promise<string> {
  if (isGroupJid(jid)) return '';
  const db = getDb();
  if (isLidJid(jid)) {
    const lid = lidDigits(jid);
    const r = (await db.prepare("SELECT phone FROM wa_contacts WHERE app = ? AND account_id = ? AND lid = ? AND phone <> '' LIMIT 1").get(contacts.app, contacts.accountId, lid)) as
      | { phone: string }
      | undefined;
    return r?.phone ? `${r.phone}@s.whatsapp.net` : '';
  }
  const phone = phoneDigits(jid);
  if (!phone) return '';
  const r = (await db.prepare("SELECT lid FROM wa_contacts WHERE app = ? AND account_id = ? AND phone = ? AND lid <> '' LIMIT 1").get(contacts.app, contacts.accountId, phone)) as
    | { lid: string }
    | undefined;
  return r?.lid ? `${r.lid}@lid` : '';
}

/**
 * Con qué id va el archivado de un chat (y con cuál se reintenta si ese falla). WhatsApp guarda el archivado de un
 * 1:1 con el lid del chat cuando la cuenta ya pasó a lids: así llega el estado que manda el teléfono (al vincular la
 * línea el 15/11, 305 de los 346 avisos de 1:1 archivados vinieron por lid). Mandado con el número de teléfono, el
 * teléfono lo toma como otro chat y no archiva nada. Si la libreta conoce el lid va ese; si no, el id que tenemos.
 */
export async function archiveJids(contacts: Target['contacts'], chatJid: string): Promise<[string, string]> {
  const other = await altJid(contacts, chatJid).catch(() => '');
  return isLidJid(other) ? [other, chatJid] : [chatJid, other];
}

async function attempt(row: PushRow): Promise<Attempt> {
  const target = row.app === 'inbox' ? await inboxTarget(row) : await linesTarget(row);
  if (!target || target.archived === null) return { kind: 'skip', reason: 'gone' };
  const want = row.archived === 1;
  // El chat ya no está como se pidió (un mensaje lo desarchivó, o se cambió desde el teléfono): no se pisa.
  if (target.archived !== want) return { kind: 'skip', reason: 'superseded' };
  if (!target.connected) return { kind: 'fail', error: 'not_connected', retry: true };
  let provider: GroupsProvider;
  try {
    provider = target.provider();
  } catch {
    return { kind: 'fail', error: 'not_connected', retry: true };
  }
  if (!provider.archiveChat) return { kind: 'skip', reason: 'unsupported' };
  // Una sola orden por chat. Antes se mandaba también con el otro id del mismo 1:1 (teléfono ↔ lid), y WhatsApp
  // recibía dos cambios para dos "chats" que son el mismo: el 14/11 desvinculó todos los dispositivos de la cuenta
  // 30 s después de un par así. El otro id solo se usa si el principal falla.
  const [first, second] = await archiveJids(target.contacts, target.chatJid);
  // Un envío que el teléfono no tomó (verifyArchivePushes) se vuelve a mandar con otra forma: primero con el otro id
  // del mismo 1:1 (el teléfono puede tener el chat guardado por número aunque los mensajes lleguen por lid), después
  // con un rango armado solo con la hora del último mensaje (sin la clave de un mensaje que el teléfono no reconoce).
  const step = Math.max(0, Math.min(2, Number(row.verify_step) || 0));
  const swap = step === 1 && !!second;
  const main = swap ? second : first;
  const alt = swap ? first : second;
  const forceRange = step === 2 || (step === 1 && !second);
  const ref = await target.ref(main);
  let altRef: ArchiveRef | undefined;
  try {
    try {
      // El otro id del mismo 1:1 va de dato: el último mensaje puede estar guardado bajo cualquiera de los dos.
      await provider.archiveChat(main, want, ref, alt || undefined, target.activity, forceRange ? { forceRange: true } : undefined);
      await target.setSyncError('').catch(() => null);
      return { kind: 'sent', sent: JSON.stringify({ jid: main, archive: want, ts: ref?.timestamp ?? null, ...(step ? { step, ...(forceRange ? { range: true } : {}) } : {}) }) };
    } catch (err) {
      if (isAppStateError(err)) throw err;
      if (!alt) throw err;
      altRef = await target.ref(alt);
      await provider.archiveChat(alt, want, altRef, main, target.activity, forceRange ? { forceRange: true } : undefined);
      await target.setSyncError('').catch(() => null);
      return { kind: 'sent', sent: JSON.stringify({ jid: alt, archive: want, ts: ref?.timestamp ?? null, mainFailed: true }) };
    }
  } catch (err) {
    // Sin ningún mensaje de referencia (ni nuestro ni de Evolution: un chat vacío, o un grupo con solo mensajes ajenos
    // sin remitente) va la última actividad del chat, y Evolution con el parche 0027 archiva con un rango sin mensajes.
    // Si aun así responde 500 ("Last message not found", un Evolution sin el parche), reintentar con lo mismo no
    // cambia nada: queda como no_reference.
    if (isNoReference(err, ref, altRef)) return { kind: 'skip', reason: NO_REFERENCE };
    // La línea no puede sincronizar el archivado (sin clave de app-state o con el estado roto): no se reintenta ni
    // se manda con otro id; queda anotado en la cuenta o el número y su configuración pide volver a vincularla.
    if (!isAppStateError(err)) throw err;
    await target.setSyncError(APP_STATE_UNAVAILABLE).catch(() => null);
    return { kind: 'fail', error: APP_STATE_UNAVAILABLE, retry: false };
  }
}

export const APP_STATE_UNAVAILABLE = 'app_state_unavailable';
/** No había mensaje con el que WhatsApp pueda ubicar el chat (ver attempt). */
export const NO_REFERENCE = 'no_reference';

/** El gateway rechazó el pedido (400/500) y no teníamos referencia propia para mandar. */
export function isNoReference(err: unknown, ref: ArchiveRef | undefined, altRef: ArchiveRef | undefined): boolean {
  if (ref || altRef) return false;
  return err instanceof ProviderError && err.code === 'provider_error' && (err.httpStatus === 400 || err.httpStatus === 500);
}

function isAppStateError(err: unknown): boolean {
  return err instanceof ProviderError && err.code === APP_STATE_UNAVAILABLE;
}

/** Al volver a vincular una línea, su aviso de archivado roto (y lo que vio el chequeo de salud, lib/wa-archive-health.ts) ya no vale. */
export async function clearArchiveSyncError(app: ArchiveApp, accountId: string): Promise<void> {
  const table = app === 'inbox' ? 'inbox_accounts' : 'groups_numbers';
  await getDb()
    .prepare(`UPDATE ${table} SET archive_sync_error = '', archive_health = '' WHERE id = ? AND (archive_sync_error <> '' OR archive_health <> '')`)
    .run(accountId);
}

/** La última actividad de un chat en segundos: su último mensaje, si no cuando se creó, si no ahora. */
export function activitySeconds(lastMessageAt: string | null | undefined, createdAt: string | null | undefined, now = Date.now()): number {
  for (const at of [lastMessageAt, createdAt]) {
    const s = at ? secondsOf(at) : NaN;
    if (Number.isFinite(s) && s > 0) return s;
  }
  return Math.floor(now / 1000);
}

/** Segundos de una fecha guardada (ISO, o "YYYY-MM-DD HH:MM:SS" de SQLite, que es UTC). */
export function secondsOf(at: string): number {
  const s = String(at ?? '').trim();
  const norm = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s) ? `${s.replace(' ', 'T')}Z` : s;
  return Math.floor(Date.parse(norm) / 1000);
}

/** El mensaje más nuevo que sirve de referencia (en un grupo, uno mío o uno ajeno con quién lo mandó). */
export function pickRef(rows: Array<{ id: string; fromMe: boolean; at: string; sender: string }>, group: boolean): ArchiveRef | undefined {
  for (const r of rows) {
    const ts = secondsOf(r.at);
    if (!r.id || !Number.isFinite(ts) || ts <= 0) continue;
    if (!group || r.fromMe) return { id: r.id, fromMe: r.fromMe, timestamp: ts };
    const digits = phoneDigits(r.sender);
    if (digits) return { id: r.id, fromMe: false, timestamp: ts, participant: `${digits}@s.whatsapp.net` };
  }
  return undefined;
}

async function inboxTarget(row: PushRow): Promise<Target | null> {
  const db = getDb();
  const t = (await db
    .prepare('SELECT id, account_id, external_id, archived_at, done_at, channel, last_message_at, created_at FROM inbox_threads WHERE id = ? AND owner_id = ?')
    .get(row.chat_id, row.scope_id)) as
    | { id: string; account_id: string; external_id: string; archived_at: string | null; done_at: string | null; channel: string; last_message_at: string | null; created_at: string | null }
    | undefined;
  if (!t || t.channel !== 'whatsapp') return null;
  const { getAccount } = await import('./inbox/core');
  const { waProviderFor } = await import('./inbox/whatsapp');
  const account = await getAccount(row.scope_id, t.account_id).catch(() => null);
  if (!account) return null;
  return {
    // Archivados en Inbox son los archivados y los "hechos" (la misma vista y el mismo botón).
    archived: !!t.archived_at || !!t.done_at,
    connected: account.status === 'connected',
    provider: () => waProviderFor(account),
    chatJid: t.external_id,
    activity: activitySeconds(t.last_message_at, t.created_at),
    contacts: { app: 'inbox', accountId: account.id },
    setSyncError: async (code) => {
      await db.prepare('UPDATE inbox_accounts SET archive_sync_error = ? WHERE id = ? AND archive_sync_error <> ?').run(code, account.id, code);
    },
    ref: async (jid) => {
      const rows = (await db
        .prepare("SELECT external_id, from_me, sent_at, sender_handle FROM inbox_messages WHERE thread_id = ? AND external_id NOT LIKE 'local-%' ORDER BY sent_at DESC LIMIT 20")
        .all(t.id)) as Array<{ external_id: string; from_me: number; sent_at: string; sender_handle: string }>;
      return pickRef(
        rows.map((r) => ({ id: r.external_id, fromMe: r.from_me === 1, at: r.sent_at, sender: r.sender_handle })),
        isGroupJid(jid),
      );
    },
  };
}

async function linesTarget(row: PushRow): Promise<Target | null> {
  const db = getDb();
  const chat = (await db
    .prepare('SELECT id, number_id, provider_chat_id, archived_at, last_message_at, created_at FROM groups_chats WHERE id = ? AND user_id = ?')
    .get(row.chat_id, row.scope_id)) as
    | { id: string; number_id: string; provider_chat_id: string; archived_at: string | null; last_message_at: string | null; created_at: string | null }
    | undefined;
  if (!chat) return null;
  const { getNumberRow, providerFor } = await import('./groups');
  const number = await getNumberRow(row.scope_id, chat.number_id);
  if (!number) return null;
  return {
    archived: !!chat.archived_at,
    connected: number.status === 'connected',
    provider: () => providerFor(number),
    chatJid: chat.provider_chat_id,
    activity: activitySeconds(chat.last_message_at, chat.created_at),
    contacts: { app: 'lines', accountId: number.id },
    setSyncError: async (code) => {
      await db.prepare('UPDATE groups_numbers SET archive_sync_error = ? WHERE id = ? AND archive_sync_error <> ?').run(code, number.id, code);
    },
    ref: async (jid) => {
      const rows = (await db
        .prepare(
          `SELECT provider_message_id, direction, created_at, sender_phone FROM groups_messages
           WHERE chat_id = ? AND direction IN ('in', 'out') AND provider_message_id IS NOT NULL AND provider_message_id <> ''
           ORDER BY created_at DESC LIMIT 20`,
        )
        .all(chat.id)) as Array<{ provider_message_id: string; direction: string; created_at: string; sender_phone: string }>;
      return pickRef(
        rows.map((r) => ({ id: r.provider_message_id, fromMe: r.direction === 'out', at: r.created_at, sender: r.sender_phone })),
        isGroupJid(jid),
      );
    },
  };
}
