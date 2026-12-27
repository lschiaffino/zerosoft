/**
 * Inbox: mensajes automáticos de cada número de WhatsApp, como los de WhatsApp Business (lo mismo que Lines hace por
 * línea, lib/groups-auto-replies.ts; las reglas, lib/wa-auto-reply-rules.ts). Se prenden en Ajustes de Inbox: una
 * bienvenida (a quien escribe por primera vez o después de 14 días sin mensajes) y un mensaje de ausencia (siempre,
 * fuera del horario de atención o entre dos fechas).
 *
 * - Lo corre el cron de Inbox (lib/inbox/cron.ts), en tandas chicas: solo chats 1:1 (nunca grupos), mensajes recién
 *   llegados y después de guardar los ajustes. Nunca a un contacto interno del workspace desde el que se guardó, a un
 *   contacto bloqueado, a un chat quitado de Inbox, ni si la persona ya contestó (desde acá o desde el teléfono).
 * - Cada chat se mira una vez por mensaje nuevo (`inbox_wa_auto_seen`, compare-and-set por la hora) y cada envío se
 *   reserva antes de salir (`inbox_wa_auto_sent`): dos corridas nunca mandan dos veces.
 * - El mensaje queda marcado (`meta.autoReply`) y el chat queda como estaba en la lista: sigue en "Para responder",
 *   sin leer y con lo que escribió la otra persona como último mensaje.
 */
import { getDb } from '../db';
import { pokeLive } from '../wa-live';
import { AUTO_MAX_AGE_MS, GREETING_GAP_MS, autoRepliesActive, cleanAutoReplyInput, defaultAutoReplies, parseAutoReplies, pickAutoReply, type AutoReplySettings } from '../wa-auto-reply-rules';
import type { AccountRow, ThreadRow } from './core';

export interface AccountAutoReplies {
  accountId: string;
  settings: AutoReplySettings;
  active: boolean;
  updatedAt: string | null;
}

export const INBOX_AUTO_LIMITS = {
  /** Mensajes por corrida del cron, entre todas las cuentas. */
  batch: 20,
} as const;

interface StoredRow {
  account_id: string;
  owner_id: string;
  workspace_id: string;
  data: string;
  active: number;
  since: string | null;
  updated_at: string;
}

/** Los ajustes de los números de WhatsApp de la persona. Los que nunca se tocaron, apagados. */
export async function listInboxAutoReplies(owner: string, accountIds: string[]): Promise<AccountAutoReplies[]> {
  if (!accountIds.length) return [];
  const rows = (await getDb()
    .prepare('SELECT * FROM inbox_wa_auto_replies WHERE owner_id = ? AND account_id IN (SELECT value FROM json_each(?))')
    .all(owner, JSON.stringify(accountIds))) as unknown as StoredRow[];
  const byId = new Map(rows.map((r) => [r.account_id, r]));
  return accountIds.map((id) => {
    const r = byId.get(id);
    return { accountId: id, settings: r ? parseAutoReplies(r.data) : defaultAutoReplies(), active: r ? r.active === 1 : false, updatedAt: r?.updated_at ?? null };
  });
}

/**
 * Guarda los ajustes de un número de la persona (quien llama ya revisó que la cuenta es suya y de WhatsApp). `ws`: el
 * workspace desde el que se guarda, para saber quién es interno. Cambiar algo vuelve a contar desde ahora. null si lo
 * que vino no sirve.
 */
export async function setInboxAutoReplies(owner: string, ws: string, accountId: string, raw: unknown, now = new Date()): Promise<AccountAutoReplies | null> {
  const input = cleanAutoReplyInput(raw);
  if (!input) return null;
  const db = getDb();
  const prev = (await db.prepare('SELECT * FROM inbox_wa_auto_replies WHERE account_id = ? AND owner_id = ?').get(accountId, owner)) as StoredRow | undefined;
  const data = JSON.stringify(input);
  const active = autoRepliesActive(input);
  const at = now.toISOString();
  const since = active ? (prev && prev.active === 1 && prev.data === data ? (prev.since ?? at) : at) : null;
  await db
    .prepare(
      `INSERT INTO inbox_wa_auto_replies (account_id, owner_id, workspace_id, data, active, since, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (account_id) DO UPDATE SET workspace_id = excluded.workspace_id, data = excluded.data, active = excluded.active, since = excluded.since, updated_at = excluded.updated_at
       WHERE inbox_wa_auto_replies.owner_id = excluded.owner_id`,
    )
    .run(accountId, owner, ws, data, active ? 1 : 0, since, at);
  return { accountId, settings: input, active, updatedAt: at };
}

interface Candidate {
  account_id: string;
  owner_id: string;
  workspace_id: string;
  data: string;
  msg_id: string;
  thread_id: string;
  created_at: string;
}

/** Manda el texto al chat (por defecto, como cualquier envío de Inbox). Devuelve el id de WhatsApp. Se cambia en los tests. */
export type InboxAutoSender = (account: AccountRow, thread: ThreadRow, text: string) => Promise<string>;

async function defaultSender(account: AccountRow, thread: ThreadRow, text: string): Promise<string> {
  const { sendWhatsappText } = await import('./whatsapp');
  return sendWhatsappText(account, thread, text, { linkPreview: false });
}

/** Lo recién llegado a chats 1:1 de números con algo prendido, que todavía no se miró. Parte del índice de prendidos. */
async function candidates(now: Date): Promise<Candidate[]> {
  const cutoff = new Date(now.getTime() - AUTO_MAX_AGE_MS).toISOString();
  return (await getDb()
    .prepare(
      `SELECT a.account_id, a.owner_id, a.workspace_id, a.data, m.id AS msg_id, m.thread_id, m.sent_at AS created_at
       FROM inbox_wa_auto_replies a
       JOIN inbox_messages m ON m.owner_id = a.owner_id AND m.sent_at >= ?
       JOIN inbox_threads t ON t.id = m.thread_id
       LEFT JOIN inbox_wa_auto_seen s ON s.thread_id = m.thread_id
       WHERE a.active = 1 AND a.since IS NOT NULL AND m.from_me = 0 AND m.sent_at >= a.since AND COALESCE(m.media_type, '') <> 'system'
         AND t.account_id = a.account_id AND t.channel = 'whatsapp' AND t.kind = 'dm' AND t.removed_at IS NULL
         AND (s.at IS NULL OR s.at < m.sent_at)
       ORDER BY m.sent_at ASC LIMIT ?`,
    )
    .all(cutoff, INBOX_AUTO_LIMITS.batch * 5)) as unknown as Candidate[];
}

async function lastSent(threadId: string): Promise<{ greeting: number | null; away: number | null }> {
  const rows = (await getDb().prepare('SELECT kind, sent_at FROM inbox_wa_auto_sent WHERE thread_id = ?').all(threadId)) as Array<{ kind: string; sent_at: string }>;
  const of = (k: string) => {
    const r = rows.find((x) => x.kind === k);
    return r ? Date.parse(r.sent_at) : null;
  };
  return { greeting: of('greeting'), away: of('away') };
}

/** Reserva el envío: solo si lo de antes sigue igual. */
async function claimSend(threadId: string, kind: string, prev: number | null, now: Date): Promise<boolean> {
  const db = getDb();
  const at = now.toISOString();
  const r =
    prev === null
      ? await db.prepare('INSERT OR IGNORE INTO inbox_wa_auto_sent (thread_id, kind, sent_at) VALUES (?, ?, ?)').run(threadId, kind, at)
      : await db.prepare('UPDATE inbox_wa_auto_sent SET sent_at = ? WHERE thread_id = ? AND kind = ? AND sent_at = ?').run(at, threadId, kind, new Date(prev).toISOString());
  return r.changes > 0;
}

async function releaseSend(threadId: string, kind: string, prev: number | null, now: Date): Promise<void> {
  const db = getDb();
  const at = now.toISOString();
  if (prev === null) await db.prepare('DELETE FROM inbox_wa_auto_sent WHERE thread_id = ? AND kind = ? AND sent_at = ?').run(threadId, kind, at);
  else await db.prepare('UPDATE inbox_wa_auto_sent SET sent_at = ? WHERE thread_id = ? AND kind = ? AND sent_at = ?').run(new Date(prev).toISOString(), threadId, kind, at);
}

function blockedInfo(info: string | null | undefined): boolean {
  if (!info) return false;
  try {
    return (JSON.parse(info) as { blocked?: unknown }).blocked === true;
  } catch {
    return false;
  }
}

/**
 * Una corrida: contesta con la bienvenida o la ausencia a los chats 1:1 que acaban de escribir. Devuelve cuántos
 * mandó, cuántos chats salteó y cuántos envíos fallaron.
 */
export async function runInboxAutoReplies(now = new Date(), deadline = Date.now() + 15_000, send: InboxAutoSender = defaultSender): Promise<{ sent: number; skipped: number; failed: number }> {
  const out = { sent: 0, skipped: 0, failed: 0 };
  const rows = await candidates(now);
  if (!rows.length) return out;
  const db = getDb();
  const byThread = new Map<string, { first: Candidate; last: Candidate }>();
  for (const r of rows) {
    const cur = byThread.get(r.thread_id);
    if (!cur) byThread.set(r.thread_id, { first: r, last: r });
    else cur.last = r;
  }
  const { loadInternalSet, isInternalHandle } = await import('../internal-contacts');
  const internals = new Map<string, Awaited<ReturnType<typeof loadInternalSet>> | null>();
  for (const { first, last } of byThread.values()) {
    if (out.sent + out.failed >= INBOX_AUTO_LIMITS.batch || Date.now() > deadline) break;
    // La traba del chat: lo nuevo se mira una sola vez, aunque dos corridas lo encuentren a la vez.
    const claim = await db
      .prepare(
        `INSERT INTO inbox_wa_auto_seen (thread_id, msg_id, at) VALUES (?, ?, ?)
         ON CONFLICT (thread_id) DO UPDATE SET msg_id = excluded.msg_id, at = excluded.at WHERE inbox_wa_auto_seen.at < excluded.at`,
      )
      .run(last.thread_id, last.msg_id, last.created_at);
    if (claim.changes === 0) continue;
    const settings = parseAutoReplies(last.data);
    const thread = (await db.prepare('SELECT * FROM inbox_threads WHERE id = ? AND owner_id = ?').get(last.thread_id, last.owner_id)) as ThreadRow | undefined;
    const account = thread ? ((await db.prepare('SELECT * FROM inbox_accounts WHERE id = ? AND owner_id = ?').get(thread.account_id, last.owner_id)) as AccountRow | undefined) : undefined;
    if (!thread || !account || thread.kind !== 'dm' || thread.removed_at || account.status !== 'connected' || blockedInfo(thread.info)) {
      out.skipped++;
      continue;
    }
    // La persona ya contestó (desde acá o desde el teléfono) después de lo que llegó: no hace falta.
    const answered = await db.prepare('SELECT 1 FROM inbox_messages WHERE thread_id = ? AND from_me = 1 AND sent_at >= ? LIMIT 1').get(thread.id, first.created_at);
    if (answered) {
      out.skipped++;
      continue;
    }
    const wsKey = `${last.workspace_id}:${last.owner_id}`;
    if (!internals.has(wsKey)) internals.set(wsKey, await loadInternalSet(last.workspace_id, { inboxOwner: last.owner_id }).catch(() => null));
    const internal = internals.get(wsKey);
    if (internal && isInternalHandle(internal, thread.handle || thread.external_id)) {
      out.skipped++;
      continue;
    }
    const before = new Date(Date.parse(first.created_at) - GREETING_GAP_MS).toISOString();
    const earlier = await db
      .prepare("SELECT 1 FROM inbox_messages WHERE thread_id = ? AND sent_at >= ? AND sent_at < ? AND id <> ? AND COALESCE(media_type, '') <> 'system' LIMIT 1")
      .get(thread.id, before, first.created_at, first.msg_id);
    const prevSent = await lastSent(thread.id);
    const kind = pickAutoReply(settings, { now, quietBefore: !earlier, lastGreeting: prevSent.greeting, lastAway: prevSent.away });
    if (!kind) {
      out.skipped++;
      continue;
    }
    const prev = kind === 'away' ? prevSent.away : prevSent.greeting;
    if (!(await claimSend(thread.id, kind, prev, now))) {
      out.skipped++;
      continue;
    }
    // Lo que la lista muestra del chat, antes de mandar: después se deja igual (la persona todavía tiene que contestar).
    const keep = [thread.last_from_me, thread.preview, thread.last_sender ?? '', thread.last_kind ?? '', thread.last_status ?? '', thread.unread] as const;
    let externalId: string;
    try {
      externalId = await send(account, { ...thread }, (kind === 'away' ? settings.awayText : settings.greetingText).trim());
    } catch {
      await releaseSend(thread.id, kind, prev, now).catch(() => null);
      out.failed++;
      continue;
    }
    await db.prepare('UPDATE inbox_threads SET last_from_me = ?, preview = ?, last_sender = ?, last_kind = ?, last_status = ?, unread = ? WHERE id = ?').run(...keep, thread.id);
    if (externalId) {
      await db
        .prepare("UPDATE inbox_messages SET meta = json_set(CASE WHEN json_valid(meta) THEN meta ELSE '{}' END, '$.autoReply', ?) WHERE thread_id = ? AND external_id = ? AND from_me = 1")
        .run(kind, thread.id, externalId);
    }
    pokeLive('inbox', thread.owner_id);
    out.sent++;
  }
  return out;
}
