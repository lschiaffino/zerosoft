/**
 * Quién va a un evento de WhatsApp (Voy, Quizás, No voy), en Lines y en Inbox. WhatsApp manda cada respuesta cifrada
 * con el secreto del evento; nuestro servidor de WhatsApp la descifra (parche 0019 de infra/evolution) y llega como
 * el evento `event_response` (lib/groups-provider.ts).
 *
 * Se guarda en las mismas tablas que los votos de las encuestas (groups_poll_votes e inbox_poll_votes, una fila por
 * persona y por mensaje, lib/wa-poll-votes.ts), con `options` = ["going"], ["maybe"] o ["not_going"]: el mensaje es
 * un evento y no una encuesta, así que las dos cosas no se cruzan, y el aviso en vivo al chat abierto ya existe para
 * esas tablas. La respuesta de la cuenta misma (desde el teléfono) va bajo POLL_ME.
 *
 * Puro: sin base ni red; lo usan el servidor y el navegador.
 */
import { POLL_ME, voterPhone, type PollVoteRow } from './groups-polls';

export const EVENT_RESPONSES = ['going', 'maybe', 'not_going'] as const;
export type WaEventResponse = (typeof EVENT_RESPONSES)[number];

/** Una persona que respondió. */
export interface WaEventRsvp {
  /** Nombre (de perfil o de la libreta); '' si no se sabe. */
  name: string;
  /** Teléfono en dígitos ('' si solo se sabe el lid); para quien no ve teléfonos llega enmascarado. */
  phone: string;
  response: WaEventResponse;
  /** La respuesta de la cuenta misma (la línea o el WhatsApp de la persona). */
  me?: boolean;
  /** La respuesta propia mandada desde la app que WhatsApp todavía no confirmó. */
  pending?: boolean;
  at: string;
}

export interface WaEventRsvps {
  going: number;
  maybe: number;
  notGoing: number;
  /** Quién respondió, por respuesta (Voy, Quizás, No voy) y el más nuevo primero dentro de cada una. */
  people: WaEventRsvp[];
}

/** Lo que manda el servidor de WhatsApp ('GOING', 'NOT_GOING', 'MAYBE', o 1, 2, 3 del protobuf) → la nuestra. */
export function eventResponseOf(raw: unknown): WaEventResponse | null {
  const s = String(raw ?? '')
    .trim()
    .toUpperCase();
  if (s === 'GOING' || s === '1') return 'going';
  if (s === 'NOT_GOING' || s === '2') return 'not_going';
  if (s === 'MAYBE' || s === '3') return 'maybe';
  return null;
}

/** El evento del meta guardado de un mensaje (JSON): su nombre y si se canceló; null si no es un evento. */
export function eventOfMeta(raw: string | null | undefined): { name: string; canceled: boolean } | null {
  if (!raw) return null;
  try {
    const ev = (JSON.parse(raw) as { waEvent?: { name?: unknown; canceled?: unknown } } | null)?.waEvent;
    return ev && typeof ev.name === 'string' ? { name: ev.name, canceled: ev.canceled === true } : null;
  } catch {
    return null;
  }
}

/** ¿El meta guardado de un mensaje (JSON) es el de un evento de WhatsApp? */
export function isEventMeta(raw: string | null | undefined): boolean {
  return eventOfMeta(raw) !== null;
}

function responseOfRow(raw: string): WaEventResponse | null {
  try {
    const v = JSON.parse(raw) as unknown;
    const first = Array.isArray(v) ? v[0] : null;
    return typeof first === 'string' && (EVENT_RESPONSES as readonly string[]).includes(first) ? (first as WaEventResponse) : null;
  } catch {
    return null;
  }
}

/**
 * Filas guardadas → conteos y quién respondió. `names`: nombres de la libreta para quien respondió sin nombre de
 * perfil (por teléfono). Sin respuestas, null (la tarjeta no muestra nada).
 */
export function eventRsvpsFrom(rows: PollVoteRow[], names: Map<string, string> = new Map()): WaEventRsvps | null {
  const people: WaEventRsvp[] = [];
  for (const r of rows) {
    const response = responseOfRow(r.options);
    if (!response) continue;
    const me = r.voter === POLL_ME;
    const phone = me ? '' : voterPhone(r.voter);
    people.push({ name: me ? '' : r.voter_name || names.get(phone) || '', phone, response, ...(me ? { me: true, ...(r.pending ? { pending: true } : {}) } : {}), at: r.updated_at });
  }
  return rsvpsOf(people);
}

function rsvpsOf(people: WaEventRsvp[]): WaEventRsvps | null {
  if (!people.length) return null;
  const order = (x: WaEventRsvp) => EVENT_RESPONSES.indexOf(x.response);
  people.sort((a, b) => order(a) - order(b) || (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  const count = (x: WaEventResponse) => people.filter((p) => p.response === x).length;
  return { going: count('going'), maybe: count('maybe'), notGoing: count('not_going'), people };
}

/** La respuesta propia (la de la línea o la cuenta), o null si no respondió. */
export function myEventResponse(rsvps: WaEventRsvps | null | undefined): WaEventResponse | null {
  return rsvps?.people.find((p) => p.me)?.response ?? null;
}

/**
 * Lo que se ve mientras sale la respuesta propia (optimista): la propia cambia a `response`, como pendiente, y los
 * conteos se rehacen. Las de las demás personas no se tocan. Puro.
 */
export function withMyEventResponse(rsvps: WaEventRsvps | null | undefined, response: WaEventResponse, at = new Date().toISOString()): WaEventRsvps {
  const others = (rsvps?.people ?? []).filter((p) => !p.me);
  return rsvpsOf([...others.map((p) => ({ ...p })), { name: '', phone: '', response, me: true, pending: true, at }])!;
}

/** Lo que espera el servidor de WhatsApp (parche 0020 de infra/evolution) por cada respuesta nuestra. */
export function evolutionEventResponse(response: WaEventResponse): 'GOING' | 'NOT_GOING' | 'MAYBE' {
  return response === 'going' ? 'GOING' : response === 'not_going' ? 'NOT_GOING' : 'MAYBE';
}

/** ¿Es una de las tres respuestas? (lo que llega del navegador). */
export function isEventResponse(raw: unknown): raw is WaEventResponse {
  return typeof raw === 'string' && (EVENT_RESPONSES as readonly string[]).includes(raw);
}
