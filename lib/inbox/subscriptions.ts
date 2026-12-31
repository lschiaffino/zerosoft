/**
 * Inbox: las suscripciones de correo (boletines y listas) y los remitentes bloqueados, como "Administrar
 * suscripciones" de Gmail y el bloqueo de Superhuman.
 *
 * - Una suscripción es quien manda correos con List-Unsubscribe (lo guarda la sincronización en el meta del correo,
 *   lib/inbox/unsubscribe-header.ts). La lista los agrupa por dirección: cuántos correos, el último, si ya pediste la
 *   baja y cuántos llegaron después ("sigue escribiendo").
 * - Bloquear a una dirección (inbox_blocked_senders) manda sus hilos a Hecho (también en Gmail u Outlook) y sus
 *   correos nuevos llegan directo a Hecho y leídos (applyGmailThread en lib/inbox/gmail.ts). Desbloquear lo deja de
 *   hacer; lo que ya está en Hecho queda ahí.
 *
 * Todo por dueña: nada de esto se ve desde otra persona del workspace. Server-only.
 */
import { getDb } from '../db';
import { nowIso } from './core';
import { threadAction } from './send';
import { InboxError, type SubscriptionDto } from './types';
import { publicUnsub, unsubOfMeta } from './unsubscribe-header';

/** Una dirección de correo en minúsculas, o '' si no parece una. */
export function normalizeSender(raw: unknown): string {
  const h = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (h.length > 254 || !/^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/.test(h)) return '';
  return h;
}

/** ¿La dueña bloqueó esta dirección? */
export async function isSenderBlocked(owner: string, handle: string): Promise<boolean> {
  const h = normalizeSender(handle);
  if (!h) return false;
  return !!(await getDb().prepare('SELECT 1 AS x FROM inbox_blocked_senders WHERE owner_id = ? AND handle = ?').get(owner, h));
}

/** Hasta cuántos correos de listas se leen para armar la lista (los más nuevos). */
const SCAN = 3000;
const MAX_SENDERS = 200;

/** Las suscripciones de la dueña, la más reciente primero, con las bloqueadas aunque ya no escriban. */
export async function listSubscriptions(owner: string): Promise<SubscriptionDto[]> {
  const db = getDb();
  const rows = (await db
    .prepare(
      `SELECT m.id, m.thread_id, m.sender_name, lower(m.sender_handle) AS handle, m.sent_at, m.meta
         FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id
        WHERE m.owner_id = ? AND t.owner_id = ? AND t.channel = 'gmail' AND t.removed_at IS NULL AND m.from_me = 0
          AND m.sender_handle <> '' AND m.meta LIKE '%"unsub":%'
        ORDER BY m.sent_at DESC LIMIT ${SCAN}`,
    )
    .all(owner, owner)) as Array<{ id: string; thread_id: string; sender_name: string | null; handle: string; sent_at: string; meta: string | null }>;
  const blockedRows = (await db.prepare('SELECT handle FROM inbox_blocked_senders WHERE owner_id = ?').all(owner)) as Array<{ handle: string }>;
  const blocked = new Set(blockedRows.map((r) => r.handle));
  const by = new Map<string, SubscriptionDto & { target: { id: string; pending: boolean } | null }>();
  for (const r of rows) {
    const info = unsubOfMeta(r.meta);
    if (!info || !normalizeSender(r.handle)) continue;
    let s = by.get(r.handle);
    if (!s) {
      if (by.size >= MAX_SENDERS) continue;
      s = { handle: r.handle, name: r.sender_name || r.handle, count: 0, lastAt: r.sent_at, threadId: r.thread_id, messageId: r.id, method: null, after: 0, blocked: blocked.has(r.handle), target: null };
      by.set(r.handle, s);
    }
    s.count++;
    if (info.at && (!s.unsubAt || info.at > s.unsubAt)) s.unsubAt = info.at;
    // El correo para la baja: el más nuevo sin pedir; si todos la tienen pedida, el más nuevo.
    if (!s.target || (!s.target.pending && !info.at)) {
      const pub = publicUnsub(info);
      s.target = { id: r.id, pending: !info.at };
      s.messageId = r.id;
      s.method = pub?.method ?? null;
      if (pub?.url) s.url = pub.url;
      else delete s.url;
    }
  }
  // Cuántos llegaron después de la baja (con o sin List-Unsubscribe).
  const unsubbed = [...by.values()].filter((s) => s.unsubAt);
  if (unsubbed.length) {
    const since = unsubbed.reduce((min, s) => (s.unsubAt! < min ? s.unsubAt! : min), unsubbed[0].unsubAt!);
    const late = (await db
      .prepare(
        `SELECT lower(m.sender_handle) AS handle, m.sent_at FROM inbox_messages m
          WHERE m.owner_id = ? AND m.from_me = 0 AND m.sent_at > ? AND lower(m.sender_handle) IN (${unsubbed.map(() => '?').join(',')})`,
      )
      .all(owner, since, ...unsubbed.map((s) => s.handle))) as Array<{ handle: string; sent_at: string }>;
    for (const r of late) {
      const s = by.get(r.handle);
      if (s?.unsubAt && r.sent_at > s.unsubAt) s.after++;
    }
  }
  const list: SubscriptionDto[] = [...by.values()].map(({ target: _t, ...s }) => (void _t, s));
  // Las bloqueadas que no tienen correos de lista (bloqueadas desde un hilo común) también se ven, para desbloquearlas.
  for (const h of blocked) {
    if (by.has(h) || list.length >= MAX_SENDERS + 50) continue;
    const last = (await db
      .prepare(
        `SELECT m.thread_id, m.sender_name, m.sent_at, m.id, (SELECT COUNT(*) FROM inbox_messages c WHERE c.owner_id = m.owner_id AND c.from_me = 0 AND lower(c.sender_handle) = ?) AS n
           FROM inbox_messages m WHERE m.owner_id = ? AND m.from_me = 0 AND lower(m.sender_handle) = ? ORDER BY m.sent_at DESC LIMIT 1`,
      )
      .get(h, owner, h)) as { thread_id: string; sender_name: string | null; sent_at: string; id: string; n: number } | undefined;
    if (!last) continue;
    list.push({ handle: h, name: last.sender_name || h, count: Number(last.n) || 0, lastAt: last.sent_at, threadId: last.thread_id, messageId: last.id, method: null, after: 0, blocked: true });
  }
  return list;
}

/**
 * Bloquea una dirección: sus hilos que están en la bandeja pasan a Hecho y leídos (y en Gmail u Outlook salen de la
 * bandeja), y lo que mande después llega directo a Hecho. Solo una dirección que ya te escribió (si no, not_found).
 * Devuelve los hilos que movió (para Deshacer).
 */
export async function blockSender(owner: string, raw: unknown): Promise<{ handle: string; threadIds: string[] }> {
  const handle = normalizeSender(raw);
  if (!handle) throw new InboxError('invalid_input', 400);
  const db = getDb();
  const known = await db
    .prepare("SELECT 1 AS x FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id WHERE m.owner_id = ? AND t.channel = 'gmail' AND m.from_me = 0 AND lower(m.sender_handle) = ? LIMIT 1")
    .get(owner, handle);
  if (!known) throw new InboxError('not_found', 404);
  await db.prepare('INSERT INTO inbox_blocked_senders (owner_id, handle, created_at) VALUES (?, ?, ?) ON CONFLICT (owner_id, handle) DO NOTHING').run(owner, handle, nowIso());
  const threads = (await db
    .prepare(
      `SELECT id FROM inbox_threads WHERE owner_id = ? AND channel = 'gmail' AND kind = 'email' AND removed_at IS NULL AND lower(handle) = ?
          AND done_at IS NULL AND archived_at IS NULL LIMIT 200`,
    )
    .all(owner, handle)) as Array<{ id: string }>;
  const ids = threads.map((t) => t.id);
  if (!ids.length) return { handle, threadIds: [] };
  const moved = await threadAction(owner, ids, { action: 'done' }, 'bulk');
  await threadAction(owner, ids, { action: 'read' }).catch(() => []);
  return { handle, threadIds: moved };
}

/** Deja de bloquear una dirección. Lo que ya está en Hecho queda ahí. */
export async function unblockSender(owner: string, raw: unknown): Promise<{ handle: string }> {
  const handle = normalizeSender(raw);
  if (!handle) throw new InboxError('invalid_input', 400);
  await getDb().prepare('DELETE FROM inbox_blocked_senders WHERE owner_id = ? AND handle = ?').run(owner, handle);
  return { handle };
}
