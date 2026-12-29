/**
 * Inbox y Lines: archivados del teléfono para chats que todavía no están acá.
 *
 * WhatsApp avisa el archivado de cada chat al vincular la línea (y cada vez que se archiva en el teléfono), muchas
 * veces con el lid del chat. Si el chat todavía no estaba en la app (sus mensajes llegan después, con el historial) o
 * llegó por un lid cuyo teléfono no se conocía, el aviso se perdía y el chat aparecía sin archivar.
 *
 * Ahora queda anotado (una fila por chat: gana el último aviso) y el cron del minuto lo reintenta con esperas cada vez
 * más largas. Cuando el chat aparece se aplica con las mismas reglas que un aviso en vivo (applyPhoneArchive: eco,
 * estado viejo, "mantener archivado"). Un archivado no se aplica si el chat tiene un mensaje posterior al aviso: el
 * mensaje lo sacó de Archivados en WhatsApp. Vence a la semana.
 *
 * Server-only. Sin datos del chat en los logs.
 */
import { getDb } from './db';
import { isGroupJid, isLidJid } from './groups-provider';
import { secondsOf, type ArchiveApp } from './wa-archive-sync';

/** Esperas entre intentos (cada una desde el anterior): 1 min, 3 min, 10 min, 30 min, 2 h, 6 h, 24 h, 72 h. */
export const PENDING_BACKOFF_MS = [60_000, 180_000, 600_000, 1_800_000, 7_200_000, 21_600_000, 86_400_000, 259_200_000];
const CLAIM_MS = 5 * 60_000;

export interface PendingRow {
  app: ArchiveApp;
  account_id: string;
  jid: string;
  archived: number;
  at: string;
  attempts: number;
  next_at: string;
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

/** Ids de chat que vale la pena guardar (1:1 por teléfono o lid, y grupos). */
export function pendingWorthy(jid: string): boolean {
  return /^[\d-]{5,40}@(s\.whatsapp\.net|c\.us|g\.us|lid)$/.test(jid) || isGroupJid(jid) || isLidJid(jid);
}

/**
 * Anota un archivado del teléfono que no encontró su chat. Una fila por chat; un aviso igual al anotado no escribe
 * nada (el teléfono repite el estado en cada sincronización).
 */
export async function rememberPhoneArchive(app: ArchiveApp, accountId: string, jid: string, archived: boolean, now = Date.now()): Promise<void> {
  if (!accountId || !pendingWorthy(jid)) return;
  await getDb()
    .prepare(
      `INSERT INTO wa_archive_pending (app, account_id, jid, archived, at, attempts, next_at) VALUES (?, ?, ?, ?, ?, 0, ?)
       ON CONFLICT(app, account_id, jid) DO UPDATE SET archived = excluded.archived, at = excluded.at, attempts = 0, next_at = excluded.next_at
       WHERE wa_archive_pending.archived <> excluded.archived`,
    )
    .run(app, accountId, jid, archived ? 1 : 0, iso(now), iso(now + PENDING_BACKOFF_MS[0]));
}

/** El chat que apareció, con lo que hace falta para decidir. */
export interface PendingChat {
  last_message_at: string | null;
}

/** Cómo encuentra y aplica cada app (se puede cambiar en tests). */
export interface PendingResolver {
  /** null: la cuenta o el número ya no existe (la fila se borra). */
  find(app: ArchiveApp, accountId: string, jid: string): Promise<{ chat: PendingChat | null; apply: (archived: boolean) => Promise<boolean> } | null>;
}

/** ¿El chat tiene un mensaje posterior al aviso? Entonces un archivado viejo ya no vale (el mensaje lo desarchivó). */
export function newerThanNotice(chat: PendingChat, at: string): boolean {
  if (!chat.last_message_at) return false;
  return secondsOf(chat.last_message_at) > secondsOf(at);
}

const defaultResolver: PendingResolver = {
  async find(app, accountId, jid) {
    if (app === 'inbox') {
      const { getAccountById } = await import('./inbox/core');
      const account = await getAccountById(accountId);
      if (!account || account.kind !== 'whatsapp') return null;
      const { findPhoneThread, applyPhoneArchive } = await import('./inbox/whatsapp');
      const t = await findPhoneThread(account, jid);
      return { chat: t ?? null, apply: (archived) => applyPhoneArchive(account, jid, archived) };
    }
    const { getNumberRowById, findPhoneChat, applyPhoneArchive } = await import('./groups');
    const number = await getNumberRowById(accountId);
    if (!number) return null;
    const chat = await findPhoneChat(number, jid);
    return { chat: chat && !chat.hidden_at ? chat : null, apply: (archived) => applyPhoneArchive(number, jid, archived) };
  },
};

/**
 * Cron del minuto: los avisos anotados que toca reintentar. Cada fila se reclama (compare-and-set sobre next_at)
 * antes de mirarla. Devuelve cuántos se aplicaron, cuántos se descartaron y cuántos siguen esperando.
 */
export async function runPendingArchives(
  opts: { limit?: number; deadline?: number; now?: number; resolver?: PendingResolver } = {},
): Promise<{ applied: number; dropped: number; waiting: number }> {
  const db = getDb();
  const now = opts.now ?? Date.now();
  const resolver = opts.resolver ?? defaultResolver;
  const out = { applied: 0, dropped: 0, waiting: 0 };
  const rows = (await db
    .prepare('SELECT * FROM wa_archive_pending WHERE next_at <= ? ORDER BY next_at LIMIT ?')
    .all(iso(now), Math.max(1, Math.min(opts.limit ?? 100, 500)))) as PendingRow[];
  for (const r of rows) {
    if (opts.deadline && Date.now() > opts.deadline) break;
    const claim = await db
      .prepare('UPDATE wa_archive_pending SET next_at = ? WHERE app = ? AND account_id = ? AND jid = ? AND next_at = ?')
      .run(iso(now + CLAIM_MS), r.app, r.account_id, r.jid, r.next_at);
    if (claim.changes !== 1) continue;
    const drop = () => db.prepare('DELETE FROM wa_archive_pending WHERE app = ? AND account_id = ? AND jid = ? AND at = ?').run(r.app, r.account_id, r.jid, r.at);
    let found: Awaited<ReturnType<PendingResolver['find']>>;
    try {
      found = await resolver.find(r.app, r.account_id, r.jid);
    } catch {
      // Algo pasajero (la base): se suelta y se reintenta en el próximo turno sin contar el intento.
      await db.prepare('UPDATE wa_archive_pending SET next_at = ? WHERE app = ? AND account_id = ? AND jid = ? AND at = ?').run(r.next_at, r.app, r.account_id, r.jid, r.at);
      continue;
    }
    if (!found) {
      await drop();
      out.dropped++;
      continue;
    }
    if (!found.chat) {
      const attempts = r.attempts + 1;
      const wait = PENDING_BACKOFF_MS[attempts];
      if (wait === undefined) {
        await drop();
        out.dropped++;
      } else {
        await db
          .prepare('UPDATE wa_archive_pending SET attempts = ?, next_at = ? WHERE app = ? AND account_id = ? AND jid = ? AND at = ?')
          .run(attempts, iso(now + wait), r.app, r.account_id, r.jid, r.at);
        out.waiting++;
      }
      continue;
    }
    // Se borra antes de aplicar: si llega otro aviso mientras tanto, queda su fila (otro `at`) y se mira en su turno.
    const res = await drop();
    if (res.changes !== 1) continue;
    const archived = r.archived === 1;
    if (archived && newerThanNotice(found.chat, r.at)) {
      out.dropped++;
      continue;
    }
    if (await found.apply(archived).catch(() => false)) out.applied++;
    else out.dropped++;
  }
  // Lo que venció sin que el chat apareciera (por si una fila quedó con next_at lejano).
  await db.prepare('DELETE FROM wa_archive_pending WHERE at < ?').run(iso(now - 7 * 86_400_000));
  return out;
}
