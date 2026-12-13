/**
 * Lines e Inbox: respuestas a eventos de WhatsApp (Voy, Quizás, No voy) que llegan antes que su evento.
 *
 * El historial de WhatsApp (al vincular o re-vincular la línea, o "Traer mensajes que faltan") llega en varias tandas,
 * y una respuesta puede venir en una tanda anterior a la del evento; en vivo, la respuesta puede llegar antes que el
 * mensaje del evento. Antes se descartaban y el evento quedaba sin quién va. Ahora esperan en `wa_event_waiting`
 * (migración 20261213_0027) y, cuando una tanda guarda mensajes, las que ya tienen su evento pasan a los votos
 * (lib/wa-event-rsvps.ts) por el mismo camino que en vivo.
 *
 * Una fila por cuenta, evento y persona: la respuesta más nueva gana. Lo que nunca encuentra su evento se borra a los
 * WAITING_DAYS días, y cada cuenta guarda como mucho MAX_WAITING. Server-only.
 */
import { getDb } from './db';
import type { InboundEvent } from './groups-provider';
import type { WaApp } from './wa-contacts';

export type EventResponseEvent = Extract<InboundEvent, { type: 'event_response' }>;

export const WAITING_DAYS = 30;
export const MAX_WAITING = 5000;

/** Quién respondió, para la clave de la fila: 'me', el teléfono o 'lid:<dígitos>'. '' si no se sabe. */
export function waitingVoter(ev: Pick<EventResponseEvent, 'fromMe' | 'voterPhone' | 'voterLid'>): string {
  if (ev.fromMe) return 'me';
  const phone = String(ev.voterPhone ?? '').replace(/\D/g, '');
  if (phone) return phone;
  const lid = String(ev.voterLid ?? '').replace(/\D/g, '');
  return lid ? `lid:${lid}` : '';
}

/** Cuándo respondió: la hora de WhatsApp si la dio, si no ahora. */
export function responseAt(ev: Pick<EventResponseEvent, 'at'>, now = new Date()): string {
  const t = ev.at ? Date.parse(ev.at) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : now.toISOString();
}

/**
 * Guarda una respuesta cuyo evento todavía no está. Devuelve si quedó esperando (false: no se sabe de quién es o la
 * cuenta ya tiene MAX_WAITING esperando).
 */
export async function parkEventResponse(app: WaApp, accountId: string, ev: EventResponseEvent, now = new Date()): Promise<boolean> {
  const voter = waitingVoter(ev);
  if (!voter || !ev.eventProviderMessageId) return false;
  const db = getDb();
  // Lo viejo que nunca encontró su evento ya no sirve (de todas las cuentas: es barato con el índice).
  await db.prepare('DELETE FROM wa_event_waiting WHERE created_at < ?').run(new Date(now.getTime() - WAITING_DAYS * 86_400_000).toISOString());
  const count = (await db.prepare('SELECT COUNT(*) AS n FROM wa_event_waiting WHERE app = ? AND account_id = ?').get(app, accountId)) as { n: number } | undefined;
  if (Number(count?.n ?? 0) >= MAX_WAITING) return false;
  const at = responseAt(ev, now);
  await db
    .prepare(
      `INSERT INTO wa_event_waiting (app, account_id, event_id, voter, ev, at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(app, account_id, event_id, voter) DO UPDATE SET ev = excluded.ev, at = excluded.at WHERE excluded.at >= wa_event_waiting.at`,
    )
    .run(app, accountId, ev.eventProviderMessageId.slice(0, 200), voter, JSON.stringify({ ...ev, at }), at, now.toISOString());
  return true;
}

/**
 * Las respuestas que esperaban y cuyo evento ya está guardado (`eventExists`: subconsulta con la fila `w` de
 * wa_event_waiting a mano; sus `?` van en `params`). Cada una se toma una sola vez (se borra antes de devolverla: dos tandas a la vez no la
 * guardan dos veces) y salen de la más vieja a la más nueva.
 */
export async function takeWaitingResponses(app: WaApp, accountId: string, eventExists: string, params: Array<string | number> = []): Promise<EventResponseEvent[]> {
  const db = getDb();
  const any = await db.prepare('SELECT 1 AS x FROM wa_event_waiting WHERE app = ? AND account_id = ? LIMIT 1').get(app, accountId);
  if (!any) return [];
  const rows = (await db
    .prepare(`SELECT event_id, voter, ev, at FROM wa_event_waiting w WHERE w.app = ? AND w.account_id = ? AND EXISTS (${eventExists}) ORDER BY w.at LIMIT 2000`)
    .all(app, accountId, ...params)) as Array<{ event_id: string; voter: string; ev: string; at: string }>;
  const out: EventResponseEvent[] = [];
  for (const r of rows) {
    const del = await db.prepare('DELETE FROM wa_event_waiting WHERE app = ? AND account_id = ? AND event_id = ? AND voter = ? AND at = ?').run(app, accountId, r.event_id, r.voter, r.at);
    if (!del.changes) continue;
    try {
      const ev = JSON.parse(r.ev) as EventResponseEvent;
      if (ev?.type === 'event_response') out.push(ev);
    } catch {
      // Una fila rota no frena a las demás.
    }
  }
  return out;
}

/** Lo que esperaba la cuenta se va con ella. */
export async function forgetWaitingResponses(app: WaApp, accountId: string): Promise<void> {
  await getDb().prepare('DELETE FROM wa_event_waiting WHERE app = ? AND account_id = ?').run(app, accountId);
}
