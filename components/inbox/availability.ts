/**
 * Inbox: "Insertar disponibilidad" al escribir un correo (como Superhuman o Notion Mail). Pide la agenda de los
 * próximos días hábiles (la misma de components/inbox/InboxAgenda.tsx: los calendarios conectados en Cal y las
 * reservas de Cal) y arma el texto con los huecos libres de 9 a 18, hora local. Nada sale de la pantalla de la
 * persona hasta que ella manda el correo.
 */
import type { AgendaDto } from '@/lib/inbox/agenda';
import { api } from './api';
import { availabilityLines, freeWindows, localDay, nextWorkdays, type Span } from './agenda-day';

export type AvailabilityResult = { ok: true; lines: string[]; tz: string } | { ok: false; code: 'availability_no_calendar' | 'availability_failed' | 'availability_none' };

const DAYS_LOOKED = 5;
const DAYS_SHOWN = 3;

/** La zona de la persona como la escribe su idioma ("GMT-3", "EST"). */
export function shortZone(locale: string, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat(locale, { timeZoneName: 'short' }).formatToParts(now).find((p) => p.type === 'timeZoneName')?.value ?? '';
  } catch {
    return '';
  }
}

export async function loadAvailability(locale: string, range: (from: string, to: string) => string, now = new Date()): Promise<AvailabilityResult> {
  const offsets = nextWorkdays(DAYS_LOOKED, now);
  const replies = await Promise.all(
    offsets.map((off) => {
      const d = localDay(off, now);
      return api<AgendaDto>(`/api/inbox/agenda?${new URLSearchParams({ from: d.from.toISOString(), to: d.to.toISOString() }).toString()}`).then((r) => ({ d, r }));
    }),
  );
  if (replies.some(({ r }) => !r.ok || !Array.isArray(r.data.events))) return { ok: false, code: 'availability_failed' };
  const first = replies[0]?.r.data;
  // Sin calendario conectado, "libre" sería todo el día: mejor no inventar disponibilidad.
  if (!first || (!first.connected.google && !first.connected.outlook)) return { ok: false, code: 'availability_no_calendar' };
  const days: Array<{ day: Date; spans: Span[] }> = replies.map(({ d, r }) => ({ day: d.from, spans: freeWindows(r.data.events, d.from, { now }) }));
  const lines = availabilityLines(days.filter((d) => d.spans.length > 0).slice(0, DAYS_SHOWN), locale, range);
  if (!lines.length) return { ok: false, code: 'availability_none' };
  return { ok: true, lines, tz: shortZone(locale, now) };
}
