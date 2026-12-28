/**
 * "Compartir disponibilidad" del campo de Lines y de Inbox (como Share
 * availability de Superhuman): los horarios libres de la persona en sus días
 * hábiles, para elegir algunos y pegarlos en el mensaje como texto.
 *
 * Puro (cliente y servidor). Lo ocupado viene de /api/inbox/availability (sus
 * calendarios conectados en Cal y sus reservas, lib/calendar.ts
 * listBusyRanges); los días y las horas son los del navegador.
 */

export interface TimeSlot {
  /** Epoch ms. */
  start: number;
  end: number;
}

/** Horario que se ofrece: de 9 a 18 hora local, en bloques de 30 minutos. */
export const AVAILABILITY_HOURS = { start: 9, end: 18 } as const;
export const AVAILABILITY_STEP_MIN = 30;
/** Días hábiles por página. */
export const AVAILABILITY_DAYS = 5;
/** Hasta cuántas páginas hacia adelante (unas cuatro semanas). */
export const AVAILABILITY_MAX_PAGE = 3;
/** Un horario que empieza en menos de esto ya no se ofrece. */
const LEAD_MS = 15 * 60_000;

const isWeekday = (d: Date) => d.getDay() !== 0 && d.getDay() !== 6;

/** Medianoche local de `d`. */
function midnight(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Clave local del día ("2026-12-08"). */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Los días hábiles de la página `page` (0 = desde hoy, o desde el próximo día
 * hábil si hoy ya no queda horario). Medianoches locales.
 */
export function workDays(page: number, now = new Date(), count = AVAILABILITY_DAYS): Date[] {
  let d = midnight(now);
  // Hoy cuenta solo si todavía queda horario.
  const endToday = new Date(d.getFullYear(), d.getMonth(), d.getDate(), AVAILABILITY_HOURS.end).getTime();
  if (!isWeekday(d) || endToday - LEAD_MS <= now.getTime()) d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  const out: Date[] = [];
  let skip = page * count;
  while (out.length < count) {
    if (isWeekday(d)) {
      if (skip > 0) skip--;
      else out.push(d);
    }
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  }
  return out;
}

/** La ventana [desde, hasta) que hay que pedir al servidor para esos días. */
export function daysWindow(days: Date[]): { from: Date; to: Date } {
  const first = days[0];
  const last = days[days.length - 1];
  return { from: first, to: new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1) };
}

/** Los bloques libres de un día: dentro del horario, sin pisar nada ocupado y sin los que ya pasaron. */
export function freeSlots(day: Date, busy: TimeSlot[], now = Date.now()): TimeSlot[] {
  const out: TimeSlot[] = [];
  const step = AVAILABILITY_STEP_MIN * 60_000;
  const open = new Date(day.getFullYear(), day.getMonth(), day.getDate(), AVAILABILITY_HOURS.start).getTime();
  const close = new Date(day.getFullYear(), day.getMonth(), day.getDate(), AVAILABILITY_HOURS.end).getTime();
  // Con new Date(y, m, d, h, min) cada bloque respeta un cambio de horario en el medio del día.
  for (let i = 0; ; i++) {
    const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), AVAILABILITY_HOURS.start, i * AVAILABILITY_STEP_MIN).getTime();
    const end = start + step;
    if (start < open || end > close) break;
    if (start < now + LEAD_MS) continue;
    if (busy.some((b) => b.start < end && b.end > start)) continue;
    out.push({ start, end });
  }
  return out;
}

/** Junta los bloques seguidos ("9:00 – 9:30" y "9:30 – 10:00" son "9:00 – 10:00"). */
export function mergeSlots(slots: TimeSlot[]): TimeSlot[] {
  const sorted = [...slots].sort((a, b) => a.start - b.start);
  const out: TimeSlot[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
    else out.push({ ...s });
  }
  return out;
}

/** "GMT-3", "UTC", "EST": la zona del navegador, corta, para que quien lee sepa de qué hora se habla. */
export function zoneLabel(locale: string, at = new Date(), timeZone?: string): string {
  try {
    const part = new Intl.DateTimeFormat(locale, { timeZoneName: 'short', ...(timeZone ? { timeZone } : {}) }).formatToParts(at).find((p) => p.type === 'timeZoneName');
    return part?.value ?? '';
  } catch {
    return '';
  }
}

/**
 * El texto que va al campo: una línea de introducción (`intro`, con la zona
 * ya puesta) y un renglón por día con sus horarios juntos.
 * "Tue, Dec 9: 10:00 AM – 11:30 AM, 3:00 PM – 3:30 PM".
 */
export function availabilityText(selected: TimeSlot[], locale: string, intro: string, timeZone?: string): string {
  const tz = timeZone ? { timeZone } : {};
  const day = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', ...tz });
  const time = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', ...tz });
  const byDay = new Map<string, TimeSlot[]>();
  for (const s of mergeSlots(selected)) {
    const k = day.format(new Date(s.start));
    byDay.set(k, [...(byDay.get(k) ?? []), s]);
  }
  const lines = [...byDay].map(([label, ranges]) => `${label}: ${ranges.map((r) => `${time.format(new Date(r.start))} – ${time.format(new Date(r.end))}`).join(', ')}`);
  return [intro, ...lines].join('\n');
}

/**
 * El texto del campo con la disponibilidad puesta donde está el cursor, en
 * renglones propios. Devuelve el texto nuevo y dónde queda el cursor.
 */
export function insertBlock(current: string, block: string, start: number, end = start): { text: string; caret: number } {
  const before = current.slice(0, start);
  const after = current.slice(end);
  const lead = before && !before.endsWith('\n') ? '\n' : '';
  const trail = after && !after.startsWith('\n') ? '\n' : '';
  return { text: `${before}${lead}${block}${trail}${after}`, caret: before.length + lead.length + block.length };
}
