/**
 * Inbox: respuesta automática de ausencia (como la de Gmail u Outlook). Cada cuenta de correo la prende en Ajustes ›
 * Cuentas con un texto y, si quiere, fechas (desde y hasta). Mientras está activa, a quien escribe se le contesta una
 * vez en su hilo con ese texto, y de nuevo solo si vuelve a escribir 4 días después.
 *
 * - Lo corre el cron de Inbox (lib/inbox/cron.ts), en tandas chicas.
 * - Solo correos que llegan después de guardarla (y dentro de las fechas), de una persona: nunca a una lista
 *   (List-Unsubscribe), a un correo automático (Auto-Submitted, Precedence bulk; lib/inbox/away-rules.ts), a una
 *   dirección no-reply, a un remitente bloqueado, a la papelera o el spam, ni a la propia cuenta.
 * - Sale solo a quien escribió (no a todos), con Auto-Submitted: auto-replied y sin confirmación de lectura.
 * - El hilo queda como estaba: sigue en "Para responder" y con lo que llegó como último mensaje en la lista; la
 *   respuesta automática se ve en el hilo marcada como tal.
 * - Cada correo se mira una vez (`inbox_threads.away_msg`, compare-and-set) y cada persona se reserva antes de mandar
 *   (`inbox_away_replies`), así dos corridas del cron nunca contestan dos veces.
 */
import { getDb } from '../db';
import { AWAY_REPEAT_MS, awayActive, autoOfMeta, cleanAwayInput, isNoReplyAddress } from './away-rules';
import { getAccount, type AccountRow, type ThreadRow } from './core';
import { unsubOfMeta } from './unsubscribe-header';
import { InboxError } from './types';

export const AWAY_LIMITS = {
  /** Respuestas por corrida del cron, entre todas las cuentas. */
  batch: 10,
  /** Solo correos de los últimos días (uno viejo que se sincroniza tarde no recibe respuesta). */
  maxAgeMs: 2 * 86_400_000,
} as const;

/** Manda la respuesta (por defecto, por el proveedor de la cuenta). Se cambia en los tests. */
export type AwaySender = (account: AccountRow, thread: ThreadRow, text: string) => Promise<void>;

async function defaultSender(account: AccountRow, thread: ThreadRow, text: string): Promise<void> {
  const { emailProvider } = await import('./email-provider');
  await emailProvider(account).sendReply(account, thread, text, [], { replyAll: false, autoReply: true });
}

interface Candidate {
  thread_id: string;
  account_id: string;
  msg_id: string;
  sender: string;
  meta: string | null;
}

async function candidates(now: Date): Promise<Candidate[]> {
  const nowS = now.toISOString();
  const since = new Date(now.getTime() - AWAY_LIMITS.maxAgeMs).toISOString();
  return (await getDb()
    .prepare(
      `SELECT t.id AS thread_id, a.id AS account_id, m.id AS msg_id, LOWER(m.sender_handle) AS sender, m.meta
       FROM inbox_accounts a
       JOIN inbox_threads t ON t.account_id = a.id
       JOIN inbox_messages m ON m.id = (SELECT x.id FROM inbox_messages x WHERE x.thread_id = t.id AND x.hidden_at IS NULL ORDER BY x.sent_at DESC LIMIT 1)
       WHERE a.kind = 'gmail' AND a.status = 'connected' AND a.away_on = 1 AND a.away_text <> '' AND a.away_since IS NOT NULL
         AND (a.away_from IS NULL OR a.away_from <= ?) AND (a.away_until IS NULL OR a.away_until > ?)
         AND t.channel = 'gmail' AND t.removed_at IS NULL AND COALESCE(t.email_bin, '') = ''
         AND m.from_me = 0 AND m.sent_at >= a.away_since AND m.sent_at >= ?
         AND (a.away_from IS NULL OR m.sent_at >= a.away_from)
         AND COALESCE(t.away_msg, '') <> m.id
       ORDER BY m.sent_at ASC LIMIT ?`,
    )
    .all(nowS, nowS, since, AWAY_LIMITS.batch * 4)) as unknown as Candidate[];
}

/** ¿A este correo no se le contesta? Listas, correos automáticos, no-reply, la propia cuenta y remitentes bloqueados. */
async function skip(account: AccountRow, c: Candidate): Promise<boolean> {
  if (!c.sender || !c.sender.includes('@')) return true;
  if (c.sender === account.address.toLowerCase()) return true;
  if (unsubOfMeta(c.meta) || autoOfMeta(c.meta) || isNoReplyAddress(c.sender)) return true;
  const { isSenderBlocked } = await import('./subscriptions');
  return isSenderBlocked(account.owner_id, c.sender);
}

/**
 * Reserva a la persona: una respuesta cada AWAY_REPEAT_MS, y lo contestado antes de guardar la respuesta no cuenta
 * (un texto nuevo vuelve a contestar). Devuelve lo que había (para devolverlo si el envío falla) o false si ya se le
 * contestó.
 */
async function claimSender(account: AccountRow, sender: string, now: Date): Promise<{ prev: string | null } | false> {
  const db = getDb();
  const cutoff = new Date(Math.max(now.getTime() - AWAY_REPEAT_MS, Date.parse(account.away_since ?? '') || 0)).toISOString();
  const prev = (await db.prepare('SELECT sent_at FROM inbox_away_replies WHERE account_id = ? AND address = ?').get(account.id, sender)) as { sent_at: string } | undefined;
  const r = await db
    .prepare(
      `INSERT INTO inbox_away_replies (account_id, address, sent_at) VALUES (?, ?, ?)
       ON CONFLICT (account_id, address) DO UPDATE SET sent_at = excluded.sent_at WHERE inbox_away_replies.sent_at < ?`,
    )
    .run(account.id, sender, now.toISOString(), cutoff);
  return r.changes > 0 ? { prev: prev?.sent_at ?? null } : false;
}

async function releaseSender(accountId: string, sender: string, prev: string | null): Promise<void> {
  const db = getDb();
  if (prev) await db.prepare('UPDATE inbox_away_replies SET sent_at = ? WHERE account_id = ? AND address = ?').run(prev, accountId, sender);
  else await db.prepare('DELETE FROM inbox_away_replies WHERE account_id = ? AND address = ?').run(accountId, sender);
}

/**
 * Una corrida: contesta los correos nuevos de las cuentas con la respuesta de ausencia activa. Devuelve cuántas mandó,
 * cuántos correos salteó (listas, automáticos, ya contestados) y cuántas fallaron.
 */
export async function runAwayReplies(now = new Date(), deadline = Date.now() + 20_000, send: AwaySender = defaultSender): Promise<{ sent: number; skipped: number; failed: number }> {
  const out = { sent: 0, skipped: 0, failed: 0 };
  const db = getDb();
  const rows = await candidates(now);
  const accounts = new Map<string, AccountRow | null>();
  for (const c of rows) {
    if (out.sent + out.failed >= AWAY_LIMITS.batch || Date.now() > deadline) break;
    // La traba del correo: se mira una sola vez, aunque dos corridas lo encuentren a la vez.
    const claim = await db.prepare("UPDATE inbox_threads SET away_msg = ? WHERE id = ? AND COALESCE(away_msg, '') <> ?").run(c.msg_id, c.thread_id, c.msg_id);
    if (claim.changes === 0) continue;
    if (!accounts.has(c.account_id)) accounts.set(c.account_id, ((await db.prepare('SELECT * FROM inbox_accounts WHERE id = ?').get(c.account_id)) as AccountRow | undefined) ?? null);
    const account = accounts.get(c.account_id);
    if (!account || !awayActive({ on: account.away_on === 1, text: account.away_text ?? '', from: account.away_from ?? null, until: account.away_until ?? null }, now) || (await skip(account, c))) {
      out.skipped++;
      continue;
    }
    const held = await claimSender(account, c.sender, now);
    if (!held) {
      out.skipped++;
      continue;
    }
    const thread = (await db.prepare('SELECT * FROM inbox_threads WHERE id = ?').get(c.thread_id)) as ThreadRow | undefined;
    if (!thread) {
      await releaseSender(account.id, c.sender, held.prev);
      out.skipped++;
      continue;
    }
    // Lo que la lista muestra del hilo, antes de mandar (guardar el mensaje cambia también la fila que se pasa).
    const keep = [thread.last_from_me, thread.preview, thread.last_sender ?? '', thread.last_kind ?? '', thread.last_status ?? '', thread.unread] as const;
    try {
      await send(account, { ...thread }, (account.away_text ?? '').trim());
    } catch {
      await releaseSender(account.id, c.sender, held.prev).catch(() => null);
      out.failed++;
      continue;
    }
    // El hilo queda como estaba antes de la respuesta automática: la persona todavía tiene que contestar.
    await db
      .prepare('UPDATE inbox_threads SET last_from_me = ?, preview = ?, last_sender = ?, last_kind = ?, last_status = ?, unread = ? WHERE id = ?')
      .run(...keep, thread.id);
    out.sent++;
  }
  return out;
}

/**
 * Guarda la respuesta de ausencia de una cuenta de correo de la persona. Prenderla o cambiar el texto o las fechas
 * vuelve a contar desde ahora: contesta lo que llega desde este momento, también a quien ya recibió la anterior.
 */
export async function setAccountAway(owner: string, id: string, raw: unknown): Promise<void> {
  const account = await getAccount(owner, id);
  if (account.kind !== 'gmail') throw new InboxError('invalid_account', 400);
  const input = cleanAwayInput(raw);
  if (!input) throw new InboxError('invalid_input', 400);
  const now = new Date().toISOString();
  const same =
    account.away_on === 1 && input.on && (account.away_text ?? '') === input.text && (account.away_from ?? null) === input.from && (account.away_until ?? null) === input.until;
  await getDb()
    .prepare('UPDATE inbox_accounts SET away_on = ?, away_text = ?, away_from = ?, away_until = ?, away_since = ?, updated_at = ? WHERE id = ? AND owner_id = ?')
    .run(input.on ? 1 : 0, input.text, input.from, input.until, same ? (account.away_since ?? now) : input.on ? now : null, now, id, owner);
}
