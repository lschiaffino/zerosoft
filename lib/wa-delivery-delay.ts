/**
 * Inbox y Lines: una línea de WhatsApp que recibe con demora.
 *
 * El caso que lo motivó (diciembre 2026): WhatsApp empezó a mandar los estados de los contactos como un nodo
 * <status> que Baileys 7.0.0-rc.9 no confirma. Hasta que se confirma, WhatsApp retiene todo lo demás detrás: el
 * socket sigue "abierto" pero no llega nada, y a los 50 minutos WhatsApp corta, la sesión reconecta y entrega de
 * golpe lo retenido (Baileys #2858; el arreglo de fondo es el parche 0023 de infra/evolution). Desde acá eso se ve
 * así: los mensajes de otras personas llegan en tandas, con su hora de envío muy atrás.
 *
 * Qué hace:
 * 1. Detecta (en el webhook): una tanda en vivo con un mensaje recibido de hace 8 minutos o más es una tanda
 *    atrasada. Dos tandas atrasadas separadas en menos de 3 horas abren el aviso. Un mensaje recibido a tiempo, 5
 *    minutos o más después de la última tanda atrasada, lo cierra: la línea volvió a recibir en vivo.
 * 2. Se cura sola (cron de cada minuto): con el aviso abierto y un gateway que sabe reiniciar el socket
 *    (Evolution), lo reinicia; hasta 3 veces (enseguida, a los 10 y a los 20 minutos). Cada reinicio entrega lo
 *    retenido. Dos minutos después de cada reinicio pide al gateway los mensajes de la última hora y medio y los
 *    guarda (los ya guardados no se duplican): lo que el gateway recibió y no llegó por el webhook entra igual.
 * 3. Si después de los reinicios sigue atrasada (o el gateway no sabe reiniciar), la app muestra el aviso para
 *    volver a vincularla, y el chequeo interno de estado abre un incidente (un solo email al equipo).
 *
 * Escrituras: solo cuando el estado cambia (una tanda atrasada nueva, un reinicio, el pedido de recuperación,
 * recuperarse). Cada una con compare-and-set sobre el valor leído, así dos webhooks o dos crons no se pisan. Además,
 * `wa_last_inbound_at` (el último mensaje recibido en vivo) con 15 minutos de resolución, para el chequeo de estado.
 */
import { getDb } from './db';
import type { GroupsProvider, InboundEvent } from './groups-provider';

export type DelayApp = 'inbox' | 'lines';

export interface DelayState {
  /** Primera tanda atrasada del episodio (ISO). */
  since: string;
  /** Comienzo de la última tanda atrasada (ISO). */
  last: string;
  /** Tandas atrasadas del episodio (las llamadas al webhook de una misma tanda cuentan una vez). */
  bursts: number;
  /** El mayor atraso visto, en minutos. */
  maxMin: number;
  /** Reinicios del socket hechos en este episodio. */
  restarts: number;
  /** Cuándo toca el próximo reinicio (ISO); null si no toca. */
  next?: string | null;
  /** Cuándo se hizo el último reinicio (ISO). */
  restartedAt?: string | null;
  /** Falta pedir al gateway lo que se pudo perder alrededor del último reinicio. */
  sync?: boolean;
}

/** Un mensaje recibido que llega este atraso o más (minutos) hace atrasada a la tanda. */
export const LATE_MIN = 8;
/** Un mensaje recibido con menos de este atraso (minutos) llegó a tiempo. */
export const ON_TIME_MIN = 2;
/** Las llamadas al webhook a menos de esto de la anterior tanda atrasada son la misma tanda. */
export const BURST_GAP_MS = 5 * 60_000;
/** Sin tandas atrasadas por este tiempo, el episodio se da por terminado. */
export const EPISODE_MS = 3 * 60 * 60_000;
/** Tandas atrasadas para abrir el aviso (una sola puede ser un reinicio del gateway). */
export const FLAG_BURSTS = 2;
/** Reinicios automáticos por episodio, y la espera antes de cada uno. */
export const RESTART_DELAYS_MS = [0, 10 * 60_000, 20 * 60_000] as const;
export const MAX_RESTARTS = RESTART_DELAYS_MS.length;
/** La recuperación corre esto después del reinicio (que lo retenido llegue primero por el webhook). */
export const SYNC_AFTER_MS = 2 * 60_000;
/** Ventana que se recupera: antes del reinicio (un ciclo de 50 minutos entero, con margen) y hasta ahora. */
export const SYNC_WINDOW_MS = 90 * 60_000;
export const SYNC_LIMIT = 300;
/** Resolución de wa_last_inbound_at. */
export const HEARTBEAT_MS = 15 * 60_000;

const table = (app: DelayApp) => (app === 'inbox' ? 'inbox_accounts' : 'groups_numbers');

export function parseDelay(raw: string | null | undefined): DelayState | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as DelayState;
    if (!s || typeof s !== 'object' || !Number.isFinite(Date.parse(s.since)) || !Number.isFinite(Date.parse(s.last))) return null;
    return { ...s, bursts: Number(s.bursts) || 0, maxMin: Number(s.maxMin) || 0, restarts: Number(s.restarts) || 0 };
  } catch {
    return null;
  }
}

/** Atraso (minutos) de cada mensaje recibido en vivo de la tanda: los propios y el historial no cuentan. */
export function lagsOf(events: InboundEvent[], now: number): number[] {
  const out: number[] = [];
  for (const e of events) {
    if (e.type !== 'message' || e.fromMe || e.history || !e.timestamp) continue;
    const at = Date.parse(e.timestamp);
    if (!Number.isFinite(at)) continue;
    out.push(Math.max(0, (now - at) / 60_000));
  }
  return out;
}

/**
 * El estado después de una tanda del webhook. undefined = no cambia (no se escribe); null = se cierra el episodio.
 */
export function nextDelay(prev: DelayState | null, lags: number[], now: number): DelayState | null | undefined {
  if (!lags.length) return undefined;
  const worst = Math.max(...lags);
  const at = new Date(now).toISOString();
  if (worst >= LATE_MIN) {
    const sinceLast = prev ? now - Date.parse(prev.last) : Infinity;
    if (!prev || sinceLast >= EPISODE_MS || sinceLast < 0) {
      return { since: at, last: at, bursts: 1, maxMin: Math.round(worst), restarts: 0, next: null, restartedAt: null, sync: false };
    }
    // La misma tanda en otra llamada al webhook: no se escribe.
    if (sinceLast < BURST_GAP_MS) return undefined;
    const bursts = prev.bursts + 1;
    const next: DelayState = { ...prev, last: at, bursts, maxMin: Math.max(prev.maxMin, Math.round(worst)) };
    // Recién se abre el aviso: el primer reinicio toca ya.
    if (bursts === FLAG_BURSTS && prev.restarts === 0 && !prev.next) next.next = at;
    return next;
  }
  // Un mensaje a tiempo bastante después de la última tanda atrasada: la línea recibe en vivo otra vez.
  if (prev && Math.min(...lags) < ON_TIME_MIN && now - Date.parse(prev.last) >= BURST_GAP_MS) return null;
  return undefined;
}

/** ¿El aviso está abierto? Dos tandas atrasadas y la última hace menos de 3 horas. */
export function isFlagged(s: DelayState | null, now: number): boolean {
  return !!s && s.bursts >= FLAG_BURSTS && now - Date.parse(s.last) < EPISODE_MS;
}

/** ¿Hay que pedirle a la persona que la vuelva a vincular? Abierto, y los reinicios no alcanzaron (o no hay). */
export function needsRelink(s: DelayState | null, now: number, canRestart: boolean): boolean {
  return isFlagged(s, now) && (!canRestart || (s as DelayState).restarts >= MAX_RESTARTS);
}

/** Lo que ve la app de una línea: null si recibe bien o todavía se está curando sola. */
export function delayNotice(raw: string | null | undefined, now: number, canRestart: boolean): { maxMin: number } | null {
  const s = parseDelay(raw);
  return s && needsRelink(s, now, canRestart) ? { maxMin: s.maxMin } : null;
}

/** ¿Ese gateway sabe reiniciar el socket? (Evolution, el propio o el administrado.) */
export function restartableProvider(provider: string): boolean {
  return provider === 'managed' || provider === 'evolution';
}

/**
 * Después de una tanda en vivo del webhook: anota una tanda atrasada, cierra el episodio o mueve
 * wa_last_inbound_at. Una sola escritura y solo si algo cambió. Nunca lanza.
 */
export async function noteInboundBatch(
  app: DelayApp,
  row: { id: string; wa_delay?: string | null; wa_last_inbound_at?: string | null },
  events: InboundEvent[],
  now = Date.now(),
): Promise<void> {
  try {
    const lags = lagsOf(events, now);
    if (!lags.length) return;
    const raw = row.wa_delay ?? '';
    const next = nextDelay(parseDelay(raw), lags, now);
    const lastIn = row.wa_last_inbound_at ? Date.parse(row.wa_last_inbound_at) : NaN;
    const beat = !Number.isFinite(lastIn) || now - lastIn >= HEARTBEAT_MS || now < lastIn;
    if (next === undefined && !beat) return;
    const value = next === undefined ? raw : next === null ? '' : JSON.stringify(next);
    await getDb()
      .prepare(`UPDATE ${table(app)} SET wa_delay = ?, wa_last_inbound_at = COALESCE(?, wa_last_inbound_at) WHERE id = ? AND wa_delay = ?`)
      .run(value, beat ? new Date(now).toISOString() : null, row.id, raw);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[wa-delay] note failed', app, (err as Error)?.name ?? 'error');
  }
}

/** Al desvincular una línea: lo que se vio de la sesión vieja ya no vale. */
export async function clearDelay(app: DelayApp, id: string): Promise<void> {
  await getDb().prepare(`UPDATE ${table(app)} SET wa_delay = '' WHERE id = ? AND wa_delay <> ''`).run(id);
}

/** Lo que el cron necesita de una línea para curarla: su gateway y cómo guardar lo recuperado. */
export interface HealTarget {
  provider: Pick<GroupsProvider, 'restart' | 'recentMessages'> | null;
  ingest(events: InboundEvent[]): Promise<unknown>;
}

export type HealResolver = (app: DelayApp, id: string) => Promise<HealTarget | null>;

/** Qué hacer con un episodio en este minuto (puro). */
export function healStep(
  s: DelayState | null,
  now: number,
  canRestart: boolean,
): { action: 'clear' } | { action: 'sync'; state: DelayState; from: number } | { action: 'restart'; state: DelayState } | { action: 'none' } {
  if (!s) return { action: 'clear' };
  const restartedAt = s.restartedAt ? Date.parse(s.restartedAt) : NaN;
  // Primero la recuperación pendiente del último reinicio (aunque el episodio ya se haya cerrado por tiempo).
  if (s.sync && Number.isFinite(restartedAt) && now - restartedAt >= SYNC_AFTER_MS) {
    return { action: 'sync', state: { ...s, sync: false }, from: restartedAt - SYNC_WINDOW_MS };
  }
  if (now - Date.parse(s.last) >= EPISODE_MS && !s.sync) return { action: 'clear' };
  if (!canRestart || !isFlagged(s, now) || s.restarts >= MAX_RESTARTS) return { action: 'none' };
  const due = s.next ? Date.parse(s.next) : NaN;
  if (!Number.isFinite(due) || now < due) return { action: 'none' };
  const restarts = s.restarts + 1;
  const wait = RESTART_DELAYS_MS[restarts];
  return {
    action: 'restart',
    state: { ...s, restarts, restartedAt: new Date(now).toISOString(), next: wait === undefined ? null : new Date(now + wait).toISOString(), sync: true },
  };
}

async function defaultResolver(app: DelayApp, id: string): Promise<HealTarget | null> {
  if (app === 'inbox') {
    const { getAccountById } = await import('./inbox/core');
    const { waProviderFor, ingestWhatsappEvents } = await import('./inbox/whatsapp');
    const account = await getAccountById(id);
    if (!account || account.kind !== 'whatsapp' || account.status !== 'connected') return null;
    let provider: GroupsProvider | null = null;
    try {
      provider = waProviderFor(account);
    } catch {
      provider = null;
    }
    return { provider, ingest: (events) => ingestWhatsappEvents(account, events) };
  }
  const { getNumberRowById, providerFor, ingestEvents } = await import('./groups');
  const row = await getNumberRowById(id);
  if (!row || row.status !== 'connected') return null;
  let provider: GroupsProvider | null = null;
  try {
    provider = providerFor(row);
  } catch {
    provider = null;
  }
  return { provider, ingest: (events) => ingestEvents(row, events) };
}

/**
 * Cron de cada minuto: reinicia el socket de las líneas con el aviso abierto (con espera entre intentos y tope),
 * recupera lo que pudo perderse y cierra los episodios viejos. Solo mira las filas con un episodio abierto (índice
 * parcial). Cada cambio se reclama con compare-and-set antes de actuar.
 */
export async function runDelayHealing(opts: { now?: number; deadline?: number; limit?: number; resolve?: HealResolver } = {}): Promise<{ restarted: number; synced: number; cleared: number }> {
  const now = opts.now ?? Date.now();
  const resolve = opts.resolve ?? defaultResolver;
  const out = { restarted: 0, synced: 0, cleared: 0 };
  const db = getDb();
  for (const app of ['inbox', 'lines'] as const) {
    const rows = (await db
      .prepare(`SELECT id, provider, wa_delay FROM ${table(app)} WHERE wa_delay <> '' LIMIT ?`)
      .all(opts.limit ?? 50)) as Array<{ id: string; provider: string; wa_delay: string }>;
    for (const row of rows) {
      if (opts.deadline && Date.now() > opts.deadline) return out;
      const s = parseDelay(row.wa_delay);
      const step = healStep(s, now, restartableProvider(row.provider));
      if (step.action === 'none') continue;
      const value = step.action === 'clear' ? '' : JSON.stringify(step.state);
      const claimed = await db.prepare(`UPDATE ${table(app)} SET wa_delay = ? WHERE id = ? AND wa_delay = ?`).run(value, row.id, row.wa_delay);
      if (claimed.changes !== 1) continue;
      if (step.action === 'clear') {
        out.cleared++;
        continue;
      }
      try {
        const target = await resolve(app, row.id);
        if (!target?.provider) continue;
        if (step.action === 'restart') {
          if (!target.provider.restart) continue;
          await target.provider.restart();
          out.restarted++;
        } else if (target.provider.recentMessages) {
          const events = await target.provider.recentMessages(Math.floor(step.from / 1000), Math.floor(now / 1000), SYNC_LIMIT);
          if (events.length) await target.ingest(events);
          out.synced++;
        }
      } catch (err) {
        // El intento cuenta igual: el próximo espera su turno y, con el tope, la app pide volver a vincular.
        // eslint-disable-next-line no-console
        console.error('[wa-delay] heal failed', app, step.action, (err as Error)?.name ?? 'error');
      }
    }
  }
  return out;
}

/** Resumen sin identificar líneas, para el chequeo interno de estado (lib/status/checks.ts). */
export interface DeliverySummary {
  lines: number;
  late: number;
  relink: number;
  inboundUnder1h: number;
  inbound1to6h: number;
  inboundOver6h: number;
  inboundUnknown: number;
}

export function summarizeDelivery(rows: Array<{ provider: string; wa_delay: string | null; wa_last_inbound_at: string | null }>, now: number): DeliverySummary {
  const s: DeliverySummary = { lines: rows.length, late: 0, relink: 0, inboundUnder1h: 0, inbound1to6h: 0, inboundOver6h: 0, inboundUnknown: 0 };
  for (const r of rows) {
    const d = parseDelay(r.wa_delay);
    if (isFlagged(d, now)) s.late++;
    if (needsRelink(d, now, restartableProvider(r.provider))) s.relink++;
    const at = r.wa_last_inbound_at ? Date.parse(r.wa_last_inbound_at) : NaN;
    if (!Number.isFinite(at)) s.inboundUnknown++;
    else if (now - at < 60 * 60_000) s.inboundUnder1h++;
    else if (now - at < 6 * 60 * 60_000) s.inbound1to6h++;
    else s.inboundOver6h++;
  }
  return s;
}

/** Las líneas de WhatsApp conectadas de las dos apps (sin ids ni teléfonos: solo lo que resume summarizeDelivery). */
export async function deliveryRows(): Promise<Array<{ provider: string; wa_delay: string | null; wa_last_inbound_at: string | null }>> {
  return (await getDb()
    .prepare(
      `SELECT provider, wa_delay, wa_last_inbound_at FROM inbox_accounts WHERE kind = 'whatsapp' AND status = 'connected' AND provider = 'managed'
       UNION ALL
       SELECT provider, wa_delay, wa_last_inbound_at FROM groups_numbers WHERE status = 'connected' AND provider IN ('managed', 'evolution')`,
    )
    .all()) as Array<{ provider: string; wa_delay: string | null; wa_last_inbound_at: string | null }>;
}
