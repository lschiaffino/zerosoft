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
