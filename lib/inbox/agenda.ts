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
  /**
   * Evento de todo el día: sus fechas (YYYY-MM-DD, `end` es el día siguiente al último), sin hora ni zona. La
   * pantalla lo muestra en los días locales que cubre (components/inbox/agenda-day.ts); null si tiene hora.
   */
  allDay: { start: string; end: string } | null;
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
    allDay: e.allDay ?? null,
  };
}

const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * ¿El evento cae en la ventana (el día local que pidió la pantalla)? Uno con hora, si se pisa con ella. Uno de
 * todo el día no tiene zona: alcanza con que alguna de sus fechas toque la ventana leída en UTC (con un día de
 * margen para cualquier zona); la pantalla se queda con los de su día local.
 */
export function inAgendaWindow(e: Pick<AgendaEvent, 'startsAt' | 'endsAt' | 'allDay'>, window: { from: Date; to: Date }): boolean {
  if (e.allDay) return e.allDay.start <= utcDay(window.to.getTime() + 86_400_000) && e.allDay.end > utcDay(window.from.getTime() - 86_400_000);
  return Date.parse(e.endsAt) > window.from.getTime() && Date.parse(e.startsAt) < window.to.getTime();
}

/** El día que pide la pantalla (su día local, hasta 36 h); null si la ventana no vale. */
export function agendaWindow(from: string | null, to: string | null): { from: Date; to: Date } | null {
  return dayWindow(from, to);
}

export interface BusyDto {
  /** ¿Tiene algún calendario externo conectado en Cal? Sin ninguno, solo cuentan sus reservas de Cal. */
  connected: boolean;
  /** Algún calendario conectado no contestó (o no a tiempo): puede haber ocupado que no está. */
  incomplete: boolean;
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
  let incomplete = false;
  const [google, outlook, icloud, ranges] = await Promise.all([
    googleCalendarConnected(personId).catch(() => false),
    outlookCalendarConnected(personId).catch(() => false),
    icloudCalendarConnected(personId).catch(() => false),
    listBusyRanges(personId, window.from, window.to, { onExternalError: () => (incomplete = true) }),
  ]);
  return {
    connected: google || outlook || icloud,
    incomplete,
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
  const events = await listCalendarEvents({ workspaceId, personId, bookingScope: personId }, { window, allDay: true }).catch(() => []);
  return {
    connected: { google, outlook },
    events: events.map(toAgendaEvent).filter((e) => inAgendaWindow(e, window)),
  };
}
