/**
 * Inbox: la agenda de la persona al lado de la bandeja (como el calendario de
 * Superhuman o Notion Mail). Server-only.
 *
 * No hay otra conexión de calendario: son los calendarios que la persona ya
 * conectó en Cal (Google y Outlook, Cal › Ajustes › Conexiones, con los
 * calendarios que revisa para conflictos) más las reservas de Cal que atiende
 * en el workspace activo. La misma lista que usa Voice (lib/voice-calendar.ts).
 * Solo la persona de la sesión ve la suya.
 */
import { googleCalendarConnected } from '../google-calendar';
import { outlookCalendarConnected } from '../outlook-calendar';
import { icloudCalendarConnected } from '../icloud-calendar';
import { listBusyRanges } from '../calendar';
import { dayWindow, listCalendarEvents } from '../voice-calendar';
import type { VoiceCalendarEvent } from '../voice-types';

export interface AgendaEvent {
  key: string;
  provider: 'cal' | 'google' | 'outlook';
  title: string;
  startsAt: string;
  endsAt: string;
  meetingUrl: string | null;
  /** Cuántas personas más van (sin la persona). */
  guests: number;
}

export interface AgendaDto {
  /** Qué calendarios externos tiene conectados (sin ninguno, la agenda muestra solo las reservas de Cal). */
  connected: { google: boolean; outlook: boolean };
  events: AgendaEvent[];
}

const TITLE_MAX = 200;

/** Lo que viaja a la pantalla: sin direcciones de los invitados. */
export function toAgendaEvent(e: VoiceCalendarEvent): AgendaEvent {
  return {
    key: e.key,
    provider: e.provider,
    title: e.title.slice(0, TITLE_MAX),
    startsAt: e.startsAt,
    endsAt: e.endsAt,
    meetingUrl: e.meetingUrl && /^https:\/\//.test(e.meetingUrl) ? e.meetingUrl : null,
    guests: e.attendees.length,
  };
}

/** El día que pide la pantalla (su día local, hasta 36 h); null si la ventana no vale. */
export function agendaWindow(from: string | null, to: string | null): { from: Date; to: Date } | null {
  return dayWindow(from, to);
}

export interface BusyDto {
  /** ¿Tiene algún calendario externo conectado en Cal? Sin ninguno, solo cuentan sus reservas de Cal. */
  connected: boolean;
  /** Lo ocupado, sin títulos ni invitados (epoch ms). */
  busy: Array<{ start: number; end: number }>;
}

/** Hasta 9 días: alcanza para cinco días hábiles con un fin de semana en el medio, no para leer el calendario entero. */
const BUSY_MAX_MS = 9 * 86_400_000;

/** La ventana que pide "Compartir disponibilidad"; null si no vale. */
export function busyWindow(fromRaw: string | null, toRaw: string | null): { from: Date; to: Date } | null {
  const from = fromRaw ? new Date(fromRaw) : null;
  const to = toRaw ? new Date(toRaw) : null;
  if (!from || !to || Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return null;
  if (to <= from || to.getTime() - from.getTime() > BUSY_MAX_MS) return null;
  return { from, to };
}

/**
 * Lo ocupado de la persona en la ventana, para "Compartir disponibilidad" en
 * el campo de Lines y de Inbox: lo mismo que mira Cal para ofrecer horarios
 * (sus reservas, bloqueos y calendarios conectados, lib/calendar.ts).
 */
export async function busyFor(personId: string, window: { from: Date; to: Date }): Promise<BusyDto> {
  const [google, outlook, icloud, ranges] = await Promise.all([
    googleCalendarConnected(personId).catch(() => false),
    outlookCalendarConnected(personId).catch(() => false),
    icloudCalendarConnected(personId).catch(() => false),
    listBusyRanges(personId, window.from, window.to),
  ]);
  return {
    connected: google || outlook || icloud,
    busy: ranges
      .map((r) => ({ start: r.start.getTime(), end: r.end.getTime() }))
      .filter((r) => r.end > window.from.getTime() && r.start < window.to.getTime())
      .sort((a, b) => a.start - b.start),
  };
}

/**
 * Los eventos de la persona en la ventana (su día local). `workspaceId` es el
 * workspace activo (de ahí salen las reservas de Cal que atiende); `personId`,
 * la persona real de la sesión.
 */
export async function agendaFor(workspaceId: string, personId: string, window: { from: Date; to: Date }): Promise<AgendaDto> {
  const [google, outlook] = await Promise.all([
    googleCalendarConnected(personId).catch(() => false),
    outlookCalendarConnected(personId).catch(() => false),
  ]);
  const events = await listCalendarEvents({ workspaceId, personId, bookingScope: personId }, { window }).catch(() => []);
  return {
    connected: { google, outlook },
    events: events.filter((e) => Date.parse(e.endsAt) > window.from.getTime() && Date.parse(e.startsAt) < window.to.getTime()).map(toAgendaEvent),
  };
}
