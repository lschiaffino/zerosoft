/**
 * Lines e Inbox: chats bloqueados, como "Bloquear chat" de WhatsApp (faq.whatsapp.com "About chat lock").
 *
 * Cada persona bloquea los chats que quiere: salen de la lista principal, de la búsqueda y de los contadores, y
 * quedan en "Chats bloqueados", que pide el PIN de la persona para abrirse. Los avisos push de un chat bloqueado no
 * dicen quién escribió ni qué. Es de la persona: en Lines el resto del equipo ve el chat como siempre.
 *
 * El PIN (4 a 12 dígitos) se guarda con hash scrypt y vale para las dos apps. Abrir con el PIN deja una cookie
 * httpOnly con un token al azar; acá se guarda solo su hash con un vencimiento (UNLOCK_MS). "Bloquear de nuevo" o el
 * vencimiento cierran la carpeta. Intentos: 5 cada 15 minutos y 20 por día por persona.
 *
 * Tablas: chat_locks, chat_lock_pins, chat_lock_unlocks (lib/schema/migration-files/20261227_1117_chat_locks.ts).
 * Server-only.
 */
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'crypto';
import { promisify } from 'util';
import { getDb } from './db';

export type LockApp = 'lines' | 'inbox';

export const CHAT_LOCK_COOKIE = 'zs_chat_unlock';
/** Cuánto queda abierta la carpeta sin usarla, después del PIN. */
export const UNLOCK_MS = 10 * 60_000;
export const PIN_RE = /^\d{4,12}$/;
/** Cuántos chats se bloquean o desbloquean de una vez. */
export const MAX_LOCK_IDS = 200;

/**
 * El aviso push de un chat bloqueado: ni el nombre ni el texto. Sin idioma (los avisos push se arman en el servidor
 * sin el idioma de quien los recibe): el nombre de la app y un candado.
 */
export const LOCKED_PUSH = { title: 'WhatsApp', body: '\u{1F512}' } as const;

const scrypt = promisify(scryptCb) as (pw: string, salt: string, len: number) => Promise<Buffer>;

const nowIso = () => new Date().toISOString();
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export class ChatLockError extends Error {
  constructor(
    public code: 'invalid_pin' | 'wrong_pin' | 'no_pin' | 'pin_exists' | 'rate_limited' | 'locked',
    public status: number,
  ) {
    super(code);
  }
}

async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const key = await scrypt(pin, salt, 32);
  return `scrypt$${salt}$${key.toString('hex')}`;
}

async function pinMatches(pin: string, stored: string): Promise<boolean> {
  const [kind, salt, hex] = stored.split('$');
  if (kind !== 'scrypt' || !salt || !hex) return false;
  const key = await scrypt(pin, salt, 32);
  const want = Buffer.from(hex, 'hex');
  return want.length === key.length && timingSafeEqual(want, key);
}

async function pinRow(userId: string): Promise<{ pin_hash: string } | undefined> {
  return (await getDb().prepare('SELECT pin_hash FROM chat_lock_pins WHERE user_id = ?').get(userId)) as { pin_hash: string } | undefined;
}

export async function hasPin(userId: string): Promise<boolean> {
  return Boolean(await pinRow(userId));
}

/**
 * 5 PIN mal cada 15 minutos y 20 por día: un PIN de 4 dígitos no se adivina probando. Solo cuentan los que fallan
 * (como WhatsApp, abrir la carpeta muchas veces con el PIN bueno no traba): cada intento se cuenta antes de comparar,
 * así varios en paralelo no pasan juntos, y el bueno se devuelve.
 */
const ATTEMPTS = [
  { key: 'chat-lock', limit: 5, windowSec: 900 },
  { key: 'chat-lock-day', limit: 20, windowSec: 86_400 },
] as const;

async function countAttempt(userId: string): Promise<() => Promise<void>> {
  const { rateLimit, refundRateLimit } = await import('./rate-limit');
  const counted: Array<{ key: string; windowSec: number; r: Awaited<ReturnType<typeof rateLimit>> }> = [];
  const refund = async () => {
    for (const c of counted) await refundRateLimit(c.key, c.windowSec, c.r);
  };
  for (const a of ATTEMPTS) {
    const key = `${a.key}:${userId}`;
    const r = await rateLimit(key, a.limit, a.windowSec);
    counted.push({ key, windowSec: a.windowSec, r });
    if (!r.ok) {
      // Trabado: este pedido no compara nada, así que tampoco suma (si no, esperar no destrabaría el del día).
      await refund();
      throw new ChatLockError('rate_limited', 429);
    }
  }
  return refund;
}

/** Compara el PIN (si falla, cuenta como intento). Sin PIN puesto: no_pin. */
export async function verifyPin(userId: string, pin: string): Promise<void> {
  const row = await pinRow(userId);
  if (!row) throw new ChatLockError('no_pin', 409);
  const refund = await countAttempt(userId);
  if (!PIN_RE.test(pin) || !(await pinMatches(pin, row.pin_hash))) throw new ChatLockError('wrong_pin', 403);
  await refund();
}

/** Pone el PIN. Si ya había uno, hace falta el actual (`current`). */
export async function setPin(userId: string, pin: string, current?: string): Promise<void> {
  if (!PIN_RE.test(pin)) throw new ChatLockError('invalid_pin', 400);
  const row = await pinRow(userId);
  if (row) {
    if (typeof current !== 'string') throw new ChatLockError('pin_exists', 409);
    await verifyPin(userId, current);
  }
  const hash = await hashPin(pin);
  const now = nowIso();
  await getDb()
    .prepare(
      `INSERT INTO chat_lock_pins (user_id, pin_hash, created_at, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET pin_hash = excluded.pin_hash, updated_at = excluded.updated_at`,
    )
    .run(userId, hash, now, now);
}

/** Abre la carpeta: devuelve el token para la cookie (acá queda solo su hash). */
export async function openUnlock(userId: string, now = Date.now()): Promise<{ token: string; until: string }> {
  const token = randomBytes(24).toString('base64url');
  const until = new Date(now + UNLOCK_MS).toISOString();
  const db = getDb();
  // De paso, las aperturas vencidas de la persona.
  await db.prepare('DELETE FROM chat_lock_unlocks WHERE user_id = ? AND until < ?').run(userId, new Date(now).toISOString());
  await db.prepare('INSERT INTO chat_lock_unlocks (token_hash, user_id, until) VALUES (?, ?, ?)').run(sha(token), userId, until);
  return { token, until };
}

/** La carpeta está abierta para este navegador (el token de su cookie) y no venció. */
export async function isUnlocked(userId: string, token: string | null | undefined, now = Date.now()): Promise<boolean> {
  if (!token || token.length > 100) return false;
  const row = (await getDb().prepare('SELECT until FROM chat_lock_unlocks WHERE token_hash = ? AND user_id = ?').get(sha(token), userId)) as
    | { until: string }
    | undefined;
  if (!row) return false;
  const left = Date.parse(row.until) - now;
  if (left <= 0) return false;
  // Mientras se usa, sigue abierta: con menos de la mitad del lapso por delante, se corre (una escritura cada 5 minutos como mucho).
  if (left < UNLOCK_MS / 2) {
    await getDb().prepare('UPDATE chat_lock_unlocks SET until = ? WHERE token_hash = ?').run(new Date(now + UNLOCK_MS).toISOString(), sha(token));
  }
  return true;
}

/** Cierra la carpeta en este navegador. */
export async function closeUnlock(userId: string, token: string | null | undefined): Promise<void> {
  if (!token) return;
  await getDb().prepare('DELETE FROM chat_lock_unlocks WHERE token_hash = ? AND user_id = ?').run(sha(token), userId);
}

/**
 * "Olvidé el PIN": desbloquea todos los chats de la persona (vuelven a la lista), borra el PIN y cierra todas las
 * aperturas. Los chats no se borran: en un buzón de equipo, perder mensajes por olvidar un PIN sería peor.
 */
export async function resetPin(userId: string): Promise<number> {
  const db = getDb();
  const r = await db.prepare('DELETE FROM chat_locks WHERE person_id = ?').run(userId);
  await db.prepare('DELETE FROM chat_lock_pins WHERE user_id = ?').run(userId);
  await db.prepare('DELETE FROM chat_lock_unlocks WHERE user_id = ?').run(userId);
  await bumpInbox(userId).catch(() => undefined);
  return Number((r as { changes?: number }).changes ?? 0);
}

/**
 * Bloquea o desbloquea chats de la persona. Los ids ya vienen filtrados por quien llama (chats que la persona ve).
 * Bloquear pide tener PIN (no_pin); desbloquear, la carpeta abierta (locked), como WhatsApp.
 */
export async function setChatsLocked(app: LockApp, ws: string, personId: string, chatIds: string[], on: boolean): Promise<number> {
  const ids = [...new Set(chatIds)].slice(0, MAX_LOCK_IDS);
  if (!ids.length) return 0;
  const db = getDb();
  const marks = ids.map(() => '?').join(',');
  let n = 0;
  if (!on) {
    const r = await db.prepare(`DELETE FROM chat_locks WHERE person_id = ? AND app = ? AND chat_id IN (${marks})`).run(personId, app, ...ids);
    n = Number((r as { changes?: number }).changes ?? 0);
  } else {
    const now = nowIso();
    for (const id of ids) {
      const r = await db
        .prepare('INSERT INTO chat_locks (person_id, app, chat_id, ws, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(person_id, app, chat_id) DO NOTHING')
        .run(personId, app, id, ws, now);
      n += Number((r as { changes?: number }).changes ?? 0);
    }
  }
  if (n && app === 'inbox') await bumpInbox(personId);
  return n;
}

/** La lista de Inbox responde 304 mientras no cambie la versión de la persona (lib/inbox/revisions.ts): se sube a mano. */
async function bumpInbox(owner: string): Promise<void> {
  await getDb().prepare('INSERT INTO inbox_rev (owner_id, rev) VALUES (?, 1) ON CONFLICT(owner_id) DO UPDATE SET rev = rev + 1').run(owner);
}

/** Los chats de `ids` que la persona tiene bloqueados. */
export async function lockedAmong(app: LockApp, personId: string, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const out = new Set<string>();
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500);
    const rows = (await getDb()
      .prepare(`SELECT chat_id FROM chat_locks WHERE person_id = ? AND app = ? AND chat_id IN (${part.map(() => '?').join(',')})`)
      .all(personId, app, ...part)) as Array<{ chat_id: string }>;
    for (const r of rows) out.add(r.chat_id);
  }
  return out;
}

export async function isChatLocked(app: LockApp, personId: string, chatId: string): Promise<boolean> {
  return Boolean(await getDb().prepare('SELECT 1 FROM chat_locks WHERE person_id = ? AND app = ? AND chat_id = ?').get(personId, app, chatId));
}

/** Cuántos chats tiene bloqueados la persona en la app (para la fila "Chats bloqueados"). */
export async function lockedCount(app: LockApp, personId: string, ws: string): Promise<number> {
  const r = (await getDb().prepare('SELECT COUNT(*) AS c FROM chat_locks WHERE person_id = ? AND app = ? AND ws = ?').get(personId, app, ws)) as { c: number } | undefined;
  return Number(r?.c ?? 0);
}

/**
 * Condición SQL sobre la fila del chat (alias `alias`, columna id): `true` deja solo los bloqueados de la persona,
 * `false` los saca.
 */
export function lockedSql(app: LockApp, personId: string, alias: string, locked: boolean): { sql: string; args: string[] } {
  const exists = `EXISTS (SELECT 1 FROM chat_locks zl WHERE zl.person_id = ? AND zl.app = '${app}' AND zl.chat_id = ${alias}.id)`;
  return { sql: locked ? exists : `NOT ${exists}`, args: [personId] };
}

/** El estado para la interfaz: si hay PIN, cuántos bloqueados y si la carpeta está abierta en este navegador. */
export async function lockState(app: LockApp, personId: string, ws: string, token: string | null | undefined): Promise<{ hasPin: boolean; count: number; unlocked: boolean }> {
  const [pin, count, unlocked] = await Promise.all([hasPin(personId), lockedCount(app, personId, ws), isUnlocked(personId, token)]);
  return { hasPin: pin, count, unlocked };
}
