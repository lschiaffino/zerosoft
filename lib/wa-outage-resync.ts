/**
 * Lines e Inbox: después de una caída, volver a traer de WhatsApp lo que llegó mientras tanto.
 *
 * Cuando la base no responde (o la app no corre), los avisos que manda el servidor de WhatsApp (Evolution) fallan y
 * no se reintentan: esos mensajes quedan solo en el servidor. El cron de cada minuto deja su pulso en
 * wa_outage_watch; si la corrida anterior que anduvo fue hace más de OUTAGE_MIN_MS, hubo una caída (o el cron no
 * corrió) y se encola un sync:
 *
 * - Lines: la importación de cada línea conectada (lib/groups-import.ts queueImport), que recorre los chats desde lo
 *   más nuevo y corta al llegar a lo que ya tenía. Las que ya están importando siguen con lo suyo.
 * - Inbox: una importación de WhatsApp acotada a la caída en cada cuenta conectada (lib/inbox/import-jobs.ts,
 *   `since`): solo los chats con movimiento desde poco antes de la caída, y de cada uno las páginas hasta esa hora.
 *   No se ve en la pantalla y se reemplaza sola si la persona pide una importación completa.
 *
 * Lo que ya está no se duplica (el id de WhatsApp de cada mensaje). Un pulso por minuto: una lectura y una escritura
 * (compare-and-set, dos corridas a la vez no encolan dos veces). Server-only.
 */
import { getDb } from './db';

/** Sin pulso por más que esto: hubo una caída. */
export const OUTAGE_MIN_MS = 5 * 60_000;
/** El sync empieza un poco antes de la última corrida buena (lo que llegó justo antes de caer). */
export const RESYNC_MARGIN_MS = 10 * 60_000;
/** Una caída más larga que esto se sincroniza solo desde acá hacia atrás (no todo el historial). */
export const RESYNC_MAX_BACK_MS = 3 * 86_400_000;
/** Dos corridas del mismo minuto: la segunda no escribe. */
const SAME_RUN_MS = 30_000;
/** Tope de líneas y de cuentas por sync (lo demás lo cubre la próxima caída o el repaso diario). */
const MAX_TARGETS = 1000;

export interface OutageResync {
  /** Desde cuándo se sincroniza (ms). */
  from: number;
  to: number;
  lines: number;
  inbox: number;
}

/** El pulso del cron. Devuelve el sync que encoló, o null si no hubo caída. Nunca tira. */
export async function checkOutageResync(now = Date.now()): Promise<OutageResync | null> {
  try {
    const db = getDb();
    const row = (await db.prepare('SELECT last_ok_at FROM wa_outage_watch WHERE id = 1').get()) as { last_ok_at: number } | undefined;
    if (!row) {
      // Primera vez: sin pulso anterior no se puede saber si hubo caída.
      await db.prepare('INSERT OR IGNORE INTO wa_outage_watch (id, last_ok_at) VALUES (1, ?)').run(now);
      return null;
    }
    const prev = Number(row.last_ok_at) || 0;
    if (now - prev < SAME_RUN_MS) return null;
    const won = await db.prepare('UPDATE wa_outage_watch SET last_ok_at = ? WHERE id = 1 AND last_ok_at = ?').run(now, prev);
    if (won.changes === 0 || prev <= 0 || now - prev < OUTAGE_MIN_MS) return null;
    const from = Math.max(prev - RESYNC_MARGIN_MS, now - RESYNC_MAX_BACK_MS);
    const lines = await resyncLines();
    const inbox = await resyncInbox(Math.floor(from / 1000), now);
    await db
      .prepare('UPDATE wa_outage_watch SET last_resync_at = ?, last_gap_from = ?, last_gap_to = ?, lines_queued = ?, inbox_queued = ? WHERE id = 1')
      .run(now, prev, now, lines, inbox);
    // eslint-disable-next-line no-console
    console.info(`[wa-resync] ${Math.round((now - prev) / 60_000)} min without cron: lines ${lines}, inbox ${inbox}`);
    return { from, to: now, lines, inbox };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[wa-resync] failed', (err as Error)?.message ?? 'error');
    return null;
  }
}

async function resyncLines(): Promise<number> {
  const { canImport, queueImport } = await import('./groups-import');
  const rows = (await getDb()
    .prepare(`SELECT id, user_id, provider FROM groups_numbers WHERE status = 'connected' ORDER BY updated_at DESC LIMIT ${MAX_TARGETS}`)
    .all()) as Array<{ id: string; user_id: string; provider: import('./groups-provider').ProviderKind }>;
  let n = 0;
  for (const r of rows) {
    if (!canImport(r.provider)) continue;
    // Sin `restart`: una línea que ya está importando sigue con lo suyo.
    if (await queueImport(r).catch(() => false)) n++;
  }
  return n;
}

async function resyncInbox(sinceSec: number, now: number): Promise<number> {
  const { startWhatsappResync } = await import('./inbox/import-jobs');
  const rows = (await getDb()
    .prepare(`SELECT id, owner_id FROM inbox_accounts WHERE kind = 'whatsapp' AND status = 'connected' ORDER BY updated_at DESC LIMIT ${MAX_TARGETS}`)
    .all()) as Array<{ id: string; owner_id: string }>;
  let n = 0;
  for (const r of rows) if (await startWhatsappResync(r, sinceSec, new Date(now)).catch(() => false)) n++;
  return n;
}
