/**
 * Links para sumar una reserva al calendario del invitado desde la pantalla de
 * confirmación. Puro: solo arma URLs con los datos de la reserva.
 */
export interface AddToCalendarInput {
  title: string;
  /** ISO 8601 (UTC). */
  start: string;
  end: string;
  location?: string;
  details?: string;
}

function stamp(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function icsEscape(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/[,;]/g, (c) => `\\${c}`);
}

export function googleCalendarUrl(e: AddToCalendarInput): string {
  const p = new URLSearchParams({ action: 'TEMPLATE', text: e.title, dates: `${stamp(e.start)}/${stamp(e.end)}` });
  if (e.location) p.set('location', e.location);
  if (e.details) p.set('details', e.details);
  return `https://calendar.google.com/calendar/render?${p.toString()}`;
}

export function outlookCalendarUrl(e: AddToCalendarInput): string {
  const p = new URLSearchParams({ path: '/calendar/action/compose', rru: 'addevent', subject: e.title, startdt: new Date(e.start).toISOString(), enddt: new Date(e.end).toISOString() });
  if (e.location) p.set('location', e.location);
  if (e.details) p.set('body', e.details);
  return `https://outlook.live.com/calendar/0/deeplink/compose?${p.toString()}`;
}

export function icsDataUrl(e: AddToCalendarInput): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//zerosoft//Cal//EN',
    'BEGIN:VEVENT',
    `UID:${stamp(e.start)}-${stamp(e.end)}@zerosoft.ai`,
    `DTSTAMP:${stamp(new Date().toISOString())}`,
    `DTSTART:${stamp(e.start)}`,
    `DTEND:${stamp(e.end)}`,
    `SUMMARY:${icsEscape(e.title)}`,
    ...(e.location ? [`LOCATION:${icsEscape(e.location)}`] : []),
    ...(e.details ? [`DESCRIPTION:${icsEscape(e.details)}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(lines.join('\r\n'))}`;
}
