/**
 * Lines: mensajes automáticos por línea, como los de WhatsApp Business. Cada línea prende, en Ajustes › Respuestas
 * rápidas, un mensaje de bienvenida (a quien escribe por primera vez o después de 14 días sin mensajes) y uno de
 * ausencia (siempre, fuera del horario de atención o entre dos fechas). Las reglas: lib/wa-auto-reply-rules.ts.
 *
 * - Lo corre el cron de cada minuto (lib/groups-cron.ts), en tandas chicas: solo chats 1:1 (nunca grupos), mensajes
 *   recién llegados y después de guardar los ajustes. Nunca a un contacto interno (lib/internal-contacts.ts), a un
 *   chat bloqueado, ni si alguien del equipo ya contestó.
 * - Cada chat se mira una vez por mensaje nuevo (`groups_auto_reply_seen`, compare-and-set por la hora) y cada envío
 *   se reserva antes de salir (`groups_auto_reply_sent`), así dos corridas nunca mandan dos veces.
 * - El mensaje sale como `author_kind = 'auto'`, con una línea del historial que dice que fue automático. El chat
 *   queda como estaba: sigue esperando respuesta del equipo, sin leer y con lo que escribió el cliente en la lista.
 */
import { getDb } from './db';
import { pokeLive } from './wa-live';
import { phoneDigits } from './groups-provider';
import {
  AUTO_MAX_AGE_MS,
  GREETING_GAP_MS,
  autoRepliesActive,
  cleanAutoReplyInput,
  defaultAutoReplies,
  parseAutoReplies,
  pickAutoReply,
  type AutoReplySettings,
} from './wa-auto-reply-rules';
import type { ChatRow, NumberRow } from './groups';

export interface LineAutoReplies {
  numberId: string;
  settings: AutoReplySettings;
  /** Hay algo prendido. */
  active: boolean;
  updatedAt: string | null;
}

export const AUTO_REPLY_LIMITS = {
  /** Mensajes por corrida del cron, entre todas las líneas. */
  batch: 20,
} as const;

interface StoredRow {
  number_id: string;
  user_id: string;
  data: string;
  active: number;
  since: string | null;
  updated_at: string;
}

/** Los ajustes de las líneas pedidas (las que la persona ve). Las que nunca se tocaron, apagadas. */
export async function listAutoReplies(ws: string, numberIds: string[]): Promise<LineAutoReplies[]> {
  if (!numberIds.length) return [];
  const rows = (await getDb()
    .prepare(`SELECT * FROM groups_auto_replies WHERE user_id = ? AND number_id IN (SELECT value FROM json_each(?))`)
    .all(ws, JSON.stringify(numberIds))) as unknown as StoredRow[];
  const byId = new Map(rows.map((r) => [r.number_id, r]));
  return numberIds.map((id) => {
    const r = byId.get(id);
    const settings = r ? parseAutoReplies(r.data) : defaultAutoReplies();
    return { numberId: id, settings, active: r ? r.active === 1 : false, updatedAt: r?.updated_at ?? null };
  });
}

/**
 * Guarda los ajustes de una línea (quien llama ya revisó que la administra). Cambiar algo vuelve a contar desde ahora:
 * contesta lo que llega desde este momento. null si lo que vino no sirve.
 */
export async function setAutoReplies(ws: string, numberId: string, actor: string, raw: unknown, now = new Date()): Promise<LineAutoReplies | null> {
  const input = cleanAutoReplyInput(raw);
  if (!input) return null;
  const db = getDb();
  const prev = (await db.prepare('SELECT * FROM groups_auto_replies WHERE number_id = ? AND user_id = ?').get(numberId, ws)) as StoredRow | undefined;
  const data = JSON.stringify(input);
  const active = autoRepliesActive(input);
  const at = now.toISOString();
  const since = active ? (prev && prev.active === 1 && prev.data === data ? (prev.since ?? at) : at) : null;
  await db
    .prepare(
      `INSERT INTO groups_auto_replies (number_id, user_id, data, active, since, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (number_id) DO UPDATE SET data = excluded.data, active = excluded.active, since = excluded.since, updated_by = excluded.updated_by, updated_at = excluded.updated_at
       WHERE groups_auto_replies.user_id = excluded.user_id`,
    )
    .run(numberId, ws, data, active ? 1 : 0, since, actor, at);
  return { numberId, settings: input, active, updatedAt: at };
}

interface Candidate {
  number_id: string;
  user_id: string;
  data: string;
  since: string;
  msg_id: string;
  chat_id: string;
  created_at: string;
}

/** Manda el texto por la línea (por defecto, su proveedor). Se cambia en los tests. */
export type AutoReplySender = (number: NumberRow, chat: ChatRow, text: string) => Promise<string | null>;

async function defaultSender(number: NumberRow, chat: ChatRow, text: string): Promise<string | null> {
  const { providerFor, sendGate } = await import('./groups');
  await sendGate(number.id);
  const res = await providerFor(number).sendText(chat.provider_chat_id, text, { linkPreview: false });
  return res.id || null;
}

/** Lo recién llegado a chats 1:1 de líneas con algo prendido, que todavía no se miró. Parte del índice de prendidos. */
async function candidates(now: Date): Promise<Candidate[]> {
  const cutoff = new Date(now.getTime() - AUTO_MAX_AGE_MS).toISOString();
  return (await getDb()
    .prepare(
      `SELECT a.number_id, a.user_id, a.data, a.since, m.id AS msg_id, m.chat_id, m.created_at
       FROM groups_auto_replies a
       JOIN groups_messages m ON m.user_id = a.user_id AND m.created_at >= ? AND m.number_id = a.number_id
       JOIN groups_chats c ON c.id = m.chat_id
       LEFT JOIN groups_auto_reply_seen s ON s.chat_id = m.chat_id
       WHERE a.active = 1 AND a.since IS NOT NULL AND m.direction = 'in' AND m.created_at >= a.since
         AND c.kind = 'dm' AND c.blocked_at IS NULL AND (s.at IS NULL OR s.at < m.created_at)
       ORDER BY m.created_at ASC LIMIT ?`,
    )
    .all(cutoff, AUTO_REPLY_LIMITS.batch * 5)) as unknown as Candidate[];
}

async function lastSent(chatId: string): Promise<{ greeting: number | null; away: number | null }> {
  const rows = (await getDb().prepare('SELECT kind, sent_at FROM groups_auto_reply_sent WHERE chat_id = ?').all(chatId)) as Array<{ kind: string; sent_at: string }>;
  const of = (k: string) => {
    const r = rows.find((x) => x.kind === k);
    return r ? Date.parse(r.sent_at) : null;
  };
  return { greeting: of('greeting'), away: of('away') };
}

/** Reserva el envío: solo si lo de antes sigue igual. Devuelve lo que había (para devolverlo si falla) o false. */
async function claimSend(chatId: string, kind: 'greeting' | 'away', prev: number | null, now: Date): Promise<boolean> {
  const at = now.toISOString();
  const db = getDb();
  if (prev === null) {
    const r = await db.prepare('INSERT OR IGNORE INTO groups_auto_reply_sent (chat_id, kind, sent_at) VALUES (?, ?, ?)').run(chatId, kind, at);
    return r.changes > 0;
  }
  const r = await db.prepare('UPDATE groups_auto_reply_sent SET sent_at = ? WHERE chat_id = ? AND kind = ? AND sent_at = ?').run(at, chatId, kind, new Date(prev).toISOString());
  return r.changes > 0;
}

async function releaseSend(chatId: string, kind: string, prev: number | null, now: Date): Promise<void> {
  const db = getDb();
  const at = now.toISOString();
  if (prev === null) await db.prepare('DELETE FROM groups_auto_reply_sent WHERE chat_id = ? AND kind = ? AND sent_at = ?').run(chatId, kind, at);
  else await db.prepare('UPDATE groups_auto_reply_sent SET sent_at = ? WHERE chat_id = ? AND kind = ? AND sent_at = ?').run(new Date(prev).toISOString(), chatId, kind, at);
}

/**
 * Una corrida: contesta con la bienvenida o la ausencia a los chats 1:1 que acaban de escribir. Devuelve cuántos
 * mandó, cuántos chats salteó y cuántos envíos fallaron.
 */
export async function runLinesAutoReplies(now = new Date(), deadline = Date.now() + 15_000, send: AutoReplySender = defaultSender): Promise<{ sent: number; skipped: number; failed: number }> {
  const out = { sent: 0, skipped: 0, failed: 0 };
  const rows = await candidates(now);
  if (!rows.length) return out;
  const db = getDb();
  // Por chat: el primero de lo nuevo (para saber si venía de 14 días callado) y el último (lo que se marca como visto).
  const byChat = new Map<string, { first: Candidate; last: Candidate }>();
  for (const r of rows) {
    const cur = byChat.get(r.chat_id);
    if (!cur) byChat.set(r.chat_id, { first: r, last: r });
    else cur.last = r;
  }
  const { getChatRow, getNumberRow, insertMessage } = await import('./groups');
  const { loadInternalSet, isInternalHandle } = await import('./internal-contacts');
  const internals = new Map<string, Awaited<ReturnType<typeof loadInternalSet>> | null>();
  for (const { first, last } of byChat.values()) {
    if (out.sent + out.failed >= AUTO_REPLY_LIMITS.batch || Date.now() > deadline) break;
    // La traba del chat: lo nuevo se mira una sola vez, aunque dos corridas lo encuentren a la vez.
    const claim = await db
      .prepare(
        `INSERT INTO groups_auto_reply_seen (chat_id, msg_id, at) VALUES (?, ?, ?)
         ON CONFLICT (chat_id) DO UPDATE SET msg_id = excluded.msg_id, at = excluded.at WHERE groups_auto_reply_seen.at < excluded.at`,
      )
      .run(last.chat_id, last.msg_id, last.created_at);
    if (claim.changes === 0) continue;
    const ws = last.user_id;
    const settings = parseAutoReplies(last.data);
    const chat = await getChatRow(ws, last.chat_id);
    const number = chat ? await getNumberRow(ws, chat.number_id) : null;
    if (!chat || !number || chat.kind !== 'dm' || chat.blocked_at || number.status !== 'connected') {
      out.skipped++;
      continue;
    }
    // Alguien del equipo (o el teléfono) ya contestó después de lo que llegó: no hace falta.
    const answered = await db.prepare("SELECT 1 FROM groups_messages WHERE chat_id = ? AND direction = 'out' AND created_at >= ? LIMIT 1").get(chat.id, first.created_at);
    if (answered) {
      out.skipped++;
      continue;
    }
    if (!internals.has(ws)) internals.set(ws, await loadInternalSet(ws).catch(() => null));
    const internal = internals.get(ws);
    if (internal && isInternalHandle(internal, chat.phone || phoneDigits(chat.provider_chat_id) || chat.provider_chat_id)) {
      out.skipped++;
      continue;
    }
    const before = new Date(Date.parse(first.created_at) - GREETING_GAP_MS).toISOString();
    const earlier = await db
      .prepare("SELECT 1 FROM groups_messages WHERE chat_id = ? AND direction IN ('in', 'out') AND created_at >= ? AND created_at < ? AND id <> ? LIMIT 1")
      .get(chat.id, before, first.created_at, first.msg_id);
    const last2 = await lastSent(chat.id);
    const kind = pickAutoReply(settings, { now, quietBefore: !earlier, lastGreeting: last2.greeting, lastAway: last2.away });
    if (!kind) {
      out.skipped++;
      continue;
    }
    const prev = kind === 'away' ? last2.away : last2.greeting;
    if (!(await claimSend(chat.id, kind, prev, now))) {
      out.skipped++;
      continue;
    }
    const text = (kind === 'away' ? settings.awayText : settings.greetingText).trim();
    let providerId: string | null;
    try {
      providerId = await send(number, chat, text);
    } catch {
      await releaseSend(chat.id, kind, prev, now).catch(() => null);
      out.failed++;
      continue;
    }
    const at = new Date(Math.max(now.getTime(), Date.parse(last.created_at) + 2)).toISOString();
    // La línea del historial, justo antes del mensaje: "Mensaje de ausencia automático".
    await insertMessage({
      ws,
      chatId: chat.id,
      numberId: chat.number_id,
      providerMessageId: null,
      direction: 'system',
      authorId: null,
      authorKind: 'event',
      body: '',
      status: 'sent',
      createdAt: new Date(Date.parse(at) - 1).toISOString(),
      meta: { event: 'auto_reply', kind },
    });
    const row = await insertMessage({
      ws,
      chatId: chat.id,
      numberId: chat.number_id,
      providerMessageId: providerId,
      direction: 'out',
      authorId: null,
      authorKind: 'auto',
      body: text,
      status: 'sent',
      createdAt: at,
      meta: { auto: kind, noPreview: true },
    });
    if (!row && providerId) {
      // El eco del teléfono llegó antes y lo guardó como mandado desde el teléfono (que cuenta como respuesta): pasa a
      // ser el automático y el chat vuelve a esperar al equipo.
      await db
        .prepare("UPDATE groups_messages SET author_kind = 'auto', meta = json_set(CASE WHEN json_valid(meta) THEN meta ELSE '{}' END, '$.auto', ?) WHERE number_id = ? AND provider_message_id = ? AND author_kind = 'phone'")
        .run(kind, chat.number_id, providerId);
      await db.prepare('UPDATE groups_chats SET awaiting_since = COALESCE(awaiting_since, ?) WHERE id = ?').run(first.created_at, chat.id);
    }
    pokeLive('lines', ws);
    out.sent++;
  }
  return out;
}
