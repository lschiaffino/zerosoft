/**
 * Lines: desde cuándo un chat espera respuesta (groups_chats.awaiting_since) y
 * si pasó el límite (flagged_at), recalculado a partir de sus mensajes.
 *
 * En vivo lo mantienen al día el webhook y el envío (lib/groups.ts: un cliente
 * que escribe hace esperar; lo que sale desde Lines o desde el teléfono, o lo
 * que escribe alguien del equipo, lib/internal-contacts.ts, es una respuesta).
 * Esto cubre lo que llega sin pasar por ahí: el historial que trae una
 * respuesta tardía del teléfono, o un número del equipo que se agrega después
 * de que ya respondió en grupos que seguían esperando.
 *
 * Nunca hace esperar a un chat que no esperaba: solo saca la espera o la corre
 * al primer mensaje del cliente posterior a la última respuesta. Server-only.
 */
import { getDb } from './db';
import { isInternalHandle, loadInternalSet, phoneVariants, type InternalSet } from './internal-contacts';

export interface WaitingMessage {
  direction: string;
  author_kind: string;
  status: string;
  sender_phone: string;
  created_at: string;
  /** Modo "preguntas": 0 si la AI dijo que no pide respuesta. */
  needs_reply?: number | null;
}

/** ¿Es una respuesta del equipo? Lo que salió (no un envío masivo ni uno que falló) o lo que escribe alguien interno. */
export function isTeamReply(m: WaitingMessage, internal: (phone: string) => boolean): boolean {
  if (m.direction === 'out') return m.author_kind !== 'broadcast' && m.status !== 'failed';
  return m.direction === 'in' && !!m.sender_phone && internal(m.sender_phone);
}

/**
 * Desde cuándo espera el chat, según sus mensajes en orden (del más viejo al más nuevo): el primer mensaje de un
 * cliente después de la última respuesta del equipo, o null si no queda ninguno sin responder.
 */
export function waitingStart(messages: WaitingMessage[], internal: (phone: string) => boolean): string | null {
  let start: string | null = null;
  for (const m of messages) {
    if (isTeamReply(m, internal)) start = null;
    else if (m.direction === 'in' && m.needs_reply !== 0) start ??= m.created_at;
  }
  return start;
}

const MAX_CHATS = 200;
const MAX_MESSAGES = 1000;

/**
 * Recalcula la espera de esos chats del workspace (solo los que esperan). Compare-and-set sobre awaiting_since: si
 * llegó otro mensaje mientras tanto, ese chat queda como lo dejó el mensaje nuevo. Devuelve cuántos cambiaron.
 */
export async function recomputeWaiting(ws: string, chatIds: string[], set?: InternalSet): Promise<number> {
  const ids = [...new Set(chatIds)].slice(0, MAX_CHATS);
  if (!ids.length) return 0;
  const db = getDb();
  const chats = (await db
    .prepare(`SELECT id, awaiting_since FROM groups_chats WHERE user_id = ? AND awaiting_since IS NOT NULL AND id IN (SELECT value FROM json_each(?))`)
    .all(ws, JSON.stringify(ids))) as Array<{ id: string; awaiting_since: string }>;
  if (!chats.length) return 0;
  const internal = set ?? (await loadInternalSet(ws));
  const isInternal = (phone: string) => isInternalHandle(internal, phone);
  let changed = 0;
  for (const c of chats) {
    const msgs = (await db
      .prepare(
        `SELECT direction, author_kind, status, sender_phone, created_at, needs_reply FROM groups_messages
         WHERE chat_id = ? AND direction IN ('in', 'out') AND created_at >= ? ORDER BY created_at, rowid LIMIT ?`,
      )
      .all(c.id, c.awaiting_since, MAX_MESSAGES)) as unknown as WaitingMessage[];
    const start = waitingStart(msgs, isInternal);
    if (start === c.awaiting_since) continue;
    // Respondido (o corrido a un mensaje posterior): la marca de vencido se va; el cron la vuelve a poner si toca.
    const r = await db
      .prepare('UPDATE groups_chats SET awaiting_since = ?, flagged_at = NULL WHERE id = ? AND user_id = ? AND awaiting_since = ?')
      .run(start, c.id, ws, c.awaiting_since);
    changed += r.changes;
  }
  return changed;
}

/**
 * Un teléfono que pasa a ser del equipo: los grupos que esperaban y donde ya respondió (después de que empezó la
 * espera) se recalculan. Los chats 1:1 con ese teléfono los resuelve stopWaiting (lib/internal-contacts.ts).
 */
export async function answeredByTeamPhone(ws: string, phone: string): Promise<number> {
  const variants = JSON.stringify(phoneVariants(phone));
  const rows = (await getDb()
    .prepare(
      `SELECT DISTINCT gc.id FROM groups_messages m JOIN groups_chats gc ON gc.id = m.chat_id
       WHERE m.user_id = ? AND m.direction = 'in' AND m.sender_phone IN (SELECT value FROM json_each(?))
         AND gc.user_id = ? AND gc.kind = 'group' AND gc.awaiting_since IS NOT NULL AND m.created_at >= gc.awaiting_since
       LIMIT ?`,
    )
    .all(ws, variants, ws, MAX_CHATS)) as Array<{ id: string }>;
  return rows.length ? recomputeWaiting(ws, rows.map((r) => r.id)) : 0;
}
