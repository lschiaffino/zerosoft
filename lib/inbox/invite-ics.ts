/**
 * Inbox: lo que dice una invitación de calendario (.ics, RFC 5545) que llegó
 * por correo: el primer VEVENT con su título, cuándo, dónde, quién organiza,
 * los invitados y si es una cancelación. Puro (sin red ni base): lo usa
 * lib/inbox/invite.ts y lo prueban los tests.
 */
import { parseIcsDate } from '../icloud-calendar';

export type PartStat = 'accepted' | 'tentative' | 'declined' | 'needsAction';

export interface ParsedInvite {
  uid: string;
  /** REQUEST (invitación o cambio), CANCEL, REPLY, PUBLISH... en mayúsculas; '' si no dice. */
  method: string;
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  location: string;
  /** Un link de videollamada (https) del evento, si trae. */
  meetingUrl: string | null;
  organizer: { name: string; email: string } | null;
  attendees: Array<{ name: string; email: string; partstat: PartStat }>;
  cancelled: boolean;
}

const MAX_ICS = 256 * 1024;
const MAX_ATTENDEES = 200;

/** Texto de ICS → texto: \n, \, \; y \\ (RFC 5545 3.3.11). */
function unescapeText(v: string): string {
  return v.replace(/\\([\\;,nN])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c));
}

function partstat(v: string | undefined): PartStat {
  switch ((v ?? '').toUpperCase()) {
    case 'ACCEPTED':
      return 'accepted';
    case 'TENTATIVE':
      return 'tentative';
    case 'DECLINED':
      return 'declined';
    default:
      return 'needsAction';
  }
}

interface Prop {
  name: string;
  params: Record<string, string>;
  value: string;
}

/** Una línea ya desplegada: NOMBRE;PARAM=valor;PARAM="valor":valor. */
function parseLine(line: string): Prop | null {
  let i = 0;
  let inQuote = false;
  for (; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQuote = !inQuote;
    else if (c === ':' && !inQuote) break;
  }
  if (i >= line.length) return null;
  const head = line.slice(0, i);
  const value = line.slice(i + 1);
  const parts = head.match(/(?:[^;"]|"[^"]*")+/g) ?? [];
  const name = (parts.shift() ?? '').toUpperCase();
  const params: Record<string, string> = {};
  for (const p of parts) {
    const eq = p.indexOf('=');
    if (eq < 0) continue;
    params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return name ? { name, params, value } : null;
}

function mailto(v: string): string {
  const email = v.replace(/^mailto:/i, '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+$/.test(email) ? email.slice(0, 320) : '';
}

/** El primer VEVENT de un .ics; null si no hay uno con UID y comienzo. */
export function parseInvite(raw: string): ParsedInvite | null {
  if (!raw || raw.length > MAX_ICS) return null;
  const lines = raw.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  let method = '';
  let inEvent = false;
  let depth = 0;
  const props: Prop[] = [];
  for (const l of lines) {
    const p = parseLine(l);
    if (!p) continue;
    if (p.name === 'METHOD' && !inEvent) method = p.value.trim().toUpperCase().slice(0, 20);
    if (p.name === 'BEGIN' && p.value.trim().toUpperCase() === 'VEVENT') {
      if (props.length) break;
      inEvent = true;
      continue;
    }
    if (!inEvent) continue;
    // Las alarmas (VALARM) van dentro del evento: lo de adentro no es del evento.
    if (p.name === 'BEGIN') depth++;
    else if (p.name === 'END' && depth > 0) depth--;
    else if (p.name === 'END') break;
    else if (depth === 0) props.push(p);
  }
  const get = (name: string) => props.find((p) => p.name === name);
  const uid = get('UID')?.value.trim().slice(0, 500) ?? '';
  const dtStart = get('DTSTART');
  if (!uid || !dtStart) return null;
  const allDay = dtStart.params.VALUE === 'DATE' || /^\d{8}$/.test(dtStart.value.trim());
  const start = parseIcsDate(dtStart.value, dtStart.params.TZID);
  if (!start) return null;
  const dtEnd = get('DTEND');
  let end = dtEnd ? parseIcsDate(dtEnd.value, dtEnd.params.TZID) : null;
  if (!end) {
    const dur = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(get('DURATION')?.value.trim() ?? '');
    const ms = dur ? ((Number(dur[1] ?? 0) * 7 + Number(dur[2] ?? 0)) * 86_400 + Number(dur[3] ?? 0) * 3600 + Number(dur[4] ?? 0) * 60 + Number(dur[5] ?? 0)) * 1000 : 0;
    end = new Date(start.getTime() + (ms > 0 ? ms : allDay ? 86_400_000 : 3_600_000));
  }
  if (end <= start) end = new Date(start.getTime() + (allDay ? 86_400_000 : 3_600_000));
  const org = get('ORGANIZER');
  const location = unescapeText(get('LOCATION')?.value ?? '').trim().slice(0, 500);
  const description = unescapeText(get('DESCRIPTION')?.value ?? '');
  const urlProp = get('URL')?.value.trim() ?? '';
  const meet =
    [get('X-GOOGLE-CONFERENCE')?.value.trim() ?? '', /^https:\/\//.test(location) ? location : '', urlProp, /https:\/\/(?:meet\.google\.com|[\w-]+\.zoom\.us|teams\.microsoft\.com)\/[^\s<>"]+/.exec(description)?.[0] ?? ''].find(
      (u) => /^https:\/\/[^\s<>"]+$/.test(u),
    ) ?? null;
  return {
    uid,
    method,
    title: unescapeText(get('SUMMARY')?.value ?? '').trim().slice(0, 300),
    start,
    end,
    allDay,
    location,
    meetingUrl: meet ? meet.slice(0, 1000) : null,
    organizer: org && mailto(org.value) ? { name: unescapeText(org.params.CN ?? '').slice(0, 200), email: mailto(org.value) } : null,
    attendees: props
      .filter((p) => p.name === 'ATTENDEE' && mailto(p.value))
      .slice(0, MAX_ATTENDEES)
      .map((p) => ({ name: unescapeText(p.params.CN ?? '').slice(0, 200), email: mailto(p.value), partstat: partstat(p.params.PARTSTAT) })),
    cancelled: method === 'CANCEL' || (get('STATUS')?.value.trim().toUpperCase() ?? '') === 'CANCELLED',
  };
}

/** Los rangos que se pisan con [start, end) (los de un día entero también). */
export function overlapping<T extends { startsAt: string; endsAt: string }>(start: Date, end: Date, events: T[]): T[] {
  const a = start.getTime();
  const b = end.getTime();
  return events.filter((e) => Date.parse(e.startsAt) < b && Date.parse(e.endsAt) > a);
}
