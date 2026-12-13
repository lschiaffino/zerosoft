/**
 * Eventos de WhatsApp (el "Evento" del menú de adjuntar del teléfono): nombre, cuándo, dónde, descripción y el link
 * de la llamada si es una llamada programada. Llegan como `eventMessage` de Baileys (Evolution y WAHA) y se guardan
 * en el meta del mensaje (`waEvent`) en Lines e Inbox; la burbuja es components/groups/wa/EventCard.tsx.
 *
 * Quién va llega aparte (lib/wa-event-rsvps.ts, con el parche 0019 de nuestro servidor de WhatsApp). Los cambios o la
 * cancelación hechos después de mandarlo llegan cifrados y nuestro servidor los descifra con el parche 0021
 * (lib/wa-event-edit.ts); un evento que llega ya cancelado lo dice en el mismo mensaje.
 *
 * Puro: sin base ni red; lo usan el servidor y el navegador.
 */

export interface WaEventInfo {
  name: string;
  description?: string;
  /** Inicio y fin (ISO, UTC). */
  start: string;
  end?: string;
  /** Lugar: nombre, dirección y, si vino, el punto en el mapa. */
  location?: { name?: string; address?: string; lat?: number; lng?: number };
  /** Llamada de WhatsApp del evento (https://call.whatsapp.com/...). */
  joinLink?: string;
  canceled?: boolean;
}

type Json = Record<string, unknown>;

/** Segundos de un int64 de protobuf como lo serializa cada servidor: número, texto o { low, high }. */
export function protoSeconds(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (typeof raw === 'string') return Number(raw) || 0;
  const o = (raw ?? {}) as { low?: unknown; high?: unknown };
  return typeof o.low === 'number' ? (o.low >>> 0) + (typeof o.high === 'number' ? o.high : 0) * 2 ** 32 : 0;
}

const text = (v: unknown, max: number): string | undefined => {
  if (typeof v !== 'string') return undefined;
  const s = v.replace(/\r\n?/g, '\n').trim();
  return s ? s.slice(0, max) : undefined;
};

/** Desde 2000 hasta 2100: lo demás es un dato roto (WhatsApp manda segundos; algunos, milisegundos). */
function isoOf(raw: unknown): string | undefined {
  let s = protoSeconds(raw);
  if (s > 1e11) s = Math.floor(s / 1000);
  if (s < 946_684_800 || s > 4_102_444_800) return undefined;
  return new Date(s * 1000).toISOString();
}

/** Solo links de llamada de WhatsApp: el link sale en la burbuja y no tiene que poder llevar a cualquier lado. */
export function safeJoinLink(raw: unknown): string | undefined {
  const s = text(raw, 300);
  return s && /^https:\/\/call\.whatsapp\.com\/[\w/-]+$/i.test(s) ? s : undefined;
}

/** `eventMessage` de Baileys → datos del evento, o null si no tiene nombre o cuándo. */
export function eventFrom(m: Json): WaEventInfo | null {
  const name = text(m.name, 300);
  const start = isoOf(m.startTime);
  if (!name || !start) return null;
  const endIso = isoOf(m.endTime);
  const end = endIso && endIso > start ? endIso : undefined;
  const loc = (m.location && typeof m.location === 'object' ? m.location : null) as Json | null;
  let location: WaEventInfo['location'];
  if (loc) {
    const lat = Number(loc.degreesLatitude);
    const lng = Number(loc.degreesLongitude);
    // Sin punto en el mapa, WhatsApp manda 0, 0.
    const point = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0);
    const locName = text(loc.name, 200);
    const address = text(loc.address, 300);
    if (locName || address || point) location = { ...(locName ? { name: locName } : {}), ...(address && address !== locName ? { address } : {}), ...(point ? { lat, lng } : {}) };
  }
  const description = text(m.description, 2000);
  const joinLink = safeJoinLink(m.joinLink);
  return {
    name,
    ...(description ? { description } : {}),
    start,
    ...(end ? { end } : {}),
    ...(location ? { location } : {}),
    ...(joinLink ? { joinLink } : {}),
    ...(m.isCanceled === true ? { canceled: true } : {}),
  };
}

/** Lo que se guarda: lo mismo que llegó, revisado otra vez (un evento armado a mano, el proveedor falso). */
export function cleanEvent(raw: unknown): WaEventInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Json;
  const startMs = Date.parse(String(e.start ?? ''));
  const endMs = Date.parse(String(e.end ?? ''));
  const loc = (e.location && typeof e.location === 'object' ? e.location : null) as Json | null;
  return eventFrom({
    name: e.name,
    description: e.description,
    startTime: Number.isFinite(startMs) ? Math.floor(startMs / 1000) : 0,
    endTime: Number.isFinite(endMs) ? Math.floor(endMs / 1000) : 0,
    location: loc ? { name: loc.name, address: loc.address, degreesLatitude: loc.lat ?? 0, degreesLongitude: loc.lng ?? 0 } : undefined,
    joinLink: e.joinLink,
    isCanceled: e.canceled === true,
  });
}

/** Mismo día (en la zona de quien mira): "lun 15 dic, 10:00 – 11:30"; si no, las dos fechas enteras. */
export function eventWhen(ev: Pick<WaEventInfo, 'start' | 'end'>, locale: string, timeZone?: string): string {
  const start = new Date(ev.start);
  const opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', ...(timeZone ? { timeZone } : {}) };
  const now = new Date();
  if (start.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
  const first = start.toLocaleString(locale, opts);
  if (!ev.end) return first;
  const end = new Date(ev.end);
  const day = (d: Date) => d.toLocaleDateString('en-CA', timeZone ? { timeZone } : {});
  const last = day(start) === day(end) ? end.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', ...(timeZone ? { timeZone } : {}) }) : end.toLocaleString(locale, opts);
  return `${first} – ${last}`;
}

/** Lugar en una línea (nombre y dirección). */
export function eventPlace(ev: Pick<WaEventInfo, 'location'>): string {
  const l = ev.location;
  if (!l) return '';
  return [l.name, l.address].filter(Boolean).join(', ');
}

function icsStamp(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function icsText(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\x00-\x09\x0b-\x1f\x7f]/g, ' ').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** Líneas de más de 75 octetos se pliegan con CRLF + espacio (RFC 5545), sin partir un carácter. */
function fold(line: string): string {
  const enc = new TextEncoder();
  const out: string[] = [];
  let rest = line;
  while (enc.encode(rest).length > 75) {
    let cut = 75;
    while (enc.encode(rest.slice(0, cut)).length > 75) cut--;
    // No partir un par sustituto (un emoji).
    if (/[\ud800-\udbff]/.test(rest.charAt(cut - 1))) cut--;
    out.push(rest.slice(0, cut));
    rest = ` ${rest.slice(cut)}`;
  }
  out.push(rest);
  return out.join('\r\n');
}

/**
 * El evento como archivo .ics para "Agregar al calendario". Sin fin: una hora, como lo agenda WhatsApp. `uid`:
 * estable por mensaje (bajarlo dos veces no lo duplica en el calendario).
 */
export function eventIcs(ev: WaEventInfo, uid: string): string {
  const end = ev.end ?? new Date(Date.parse(ev.start) + 60 * 60_000).toISOString();
  const place = eventPlace(ev);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Zerosoft//WhatsApp event//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid.replace(/[^\w.@-]/g, '')}`,
    `DTSTAMP:${icsStamp(new Date().toISOString())}`,
    `DTSTART:${icsStamp(ev.start)}`,
    `DTEND:${icsStamp(end)}`,
    `SUMMARY:${icsText(ev.name)}`,
    ev.description ? `DESCRIPTION:${icsText(ev.description)}` : '',
    place ? `LOCATION:${icsText(place)}` : '',
    ev.joinLink ? `URL:${ev.joinLink}` : '',
    `STATUS:${ev.canceled ? 'CANCELLED' : 'CONFIRMED'}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean);
  return lines.map(fold).join('\r\n') + '\r\n';
}

/** Lo que se pide mandar desde el menú de adjuntar (Lines e Inbox): el lugar es un texto, como en el teléfono. */
export interface EventDraft {
  name: string;
  description?: string;
  /** Inicio y fin (ISO). */
  start: string;
  end?: string;
  place?: string;
}

/** Topes del evento que se manda (los del servidor de WhatsApp, parche 0015 de infra/evolution). */
export const EVENT_LIMITS = { name: 300, description: 2048, place: 300 } as const;

/**
 * Revisa lo que se pide mandar y lo deja como lo guarda el mensaje. Error 'invalid_event' si falta el nombre o el
 * inicio, si el fin no es después del inicio o si algo se pasa de largo.
 */
export function normalizeEventDraft(raw: unknown): WaEventInfo {
  const fail = (): never => {
    throw new Error('invalid_event');
  };
  if (!raw || typeof raw !== 'object') fail();
  const d = raw as Record<string, unknown>;
  const name = typeof d.name === 'string' ? d.name.trim() : '';
  const description = typeof d.description === 'string' ? d.description.replace(/\r\n?/g, '\n').trim() : '';
  const place = typeof d.place === 'string' ? d.place.trim() : '';
  if (!name || name.length > EVENT_LIMITS.name || description.length > EVENT_LIMITS.description || place.length > EVENT_LIMITS.place) fail();
  const startMs = Date.parse(String(d.start ?? ''));
  const hasEnd = d.end != null && d.end !== '';
  const endMs = hasEnd ? Date.parse(String(d.end)) : NaN;
  if (!Number.isFinite(startMs)) fail();
  if (hasEnd && (!Number.isFinite(endMs) || endMs <= startMs)) fail();
  const ev = cleanEvent({
    name,
    description,
    start: new Date(startMs).toISOString(),
    ...(hasEnd ? { end: new Date(endMs).toISOString() } : {}),
    ...(place ? { location: { name: place } } : {}),
  });
  return ev ?? fail();
}

/** El evento entero del meta guardado de un mensaje (JSON, Lines e Inbox), o null. */
export function eventInMeta(raw: string | null | undefined): WaEventInfo | null {
  if (!raw) return null;
  try {
    return cleanEvent((JSON.parse(raw) as { waEvent?: unknown } | null)?.waEvent);
  } catch {
    return null;
  }
}

/** El evento guardado como lo muestra el formulario de "Editar evento" (el lugar es un texto, como en el teléfono). */
export function eventDraftOf(ev: WaEventInfo): EventDraft {
  const place = ev.location?.name ?? ev.location?.address ?? '';
  return {
    name: ev.name,
    start: ev.start,
    ...(ev.end ? { end: ev.end } : {}),
    ...(ev.description ? { description: ev.description } : {}),
    ...(place ? { place } : {}),
  };
}

/**
 * El evento nuevo de un cambio pedido desde la app (Lines e Inbox): `{ cancel: true }` lo cancela tal cual está, o
 * `{ event: EventDraft }` lo reemplaza. Lo que el formulario no edita se queda: el link de la llamada y, si el lugar
 * no cambió, su dirección y su punto del mapa. Error 'invalid_event' como normalizeEventDraft.
 */
export function editedEvent(current: WaEventInfo, raw: unknown): WaEventInfo {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { cancel?: unknown; event?: unknown };
  if (r.cancel === true) return { ...current, canceled: true };
  const next = normalizeEventDraft(r.event);
  const before = current.location ? (current.location.name ?? current.location.address ?? '') : '';
  const samePlace = !!before && next.location?.name === before;
  return {
    ...next,
    ...(samePlace ? { location: current.location } : {}),
    ...(current.joinLink ? { joinLink: current.joinLink } : {}),
  };
}

/** ¿Quedó igual? Para no mandar a WhatsApp un cambio que no cambia nada. */
export function sameEvent(a: WaEventInfo, b: WaEventInfo): boolean {
  return JSON.stringify(cleanEvent(a)) === JSON.stringify(cleanEvent(b));
}
