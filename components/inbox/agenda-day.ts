/** La agenda de Inbox (components/inbox/InboxAgenda.tsx): el día local que se pide al servidor y los huecos libres. */

/** El día local de `offset` días desde hoy: [00:00, 00:00 del siguiente). */
export function localDay(offset: number, now = new Date()): { from: Date; to: Date; iso: string } {
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  const to = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset + 1);
  const iso = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}-${String(from.getDate()).padStart(2, '0')}`;
  return { from, to, iso };
}

export interface Span {
  from: Date;
  to: Date;
}

export interface FreeOptions {
  /** Horario de trabajo (hora local): por defecto de 9 a 18. */
  startHour?: number;
  endHour?: number;
  /** El hueco más corto que vale ofrecer, en minutos (30). */
  minMinutes?: number;
  /** Lo que ya pasó no se ofrece; desde ahora, redondeado a la media hora siguiente. */
  now?: Date;
}

const HALF_HOUR = 30 * 60_000;

/** Los huecos libres de un día (local) en el horario de trabajo, sin los eventos ocupados. */
export function freeWindows(busy: Array<{ startsAt: string; endsAt: string }>, dayStart: Date, opts: FreeOptions = {}): Span[] {
  const start = new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate(), opts.startHour ?? 9);
  const end = new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate(), opts.endHour ?? 18);
  const min = (opts.minMinutes ?? 30) * 60_000;
  let cursor = start.getTime();
  if (opts.now && opts.now.getTime() > cursor) cursor = Math.ceil(opts.now.getTime() / HALF_HOUR) * HALF_HOUR;
  const ranges = busy
    .map((b) => ({ a: Date.parse(b.startsAt), b: Date.parse(b.endsAt) }))
    .filter((r) => Number.isFinite(r.a) && Number.isFinite(r.b) && r.b > r.a && r.b > cursor && r.a < end.getTime())
    .sort((x, y) => x.a - y.a);
  const out: Span[] = [];
  for (const r of ranges) {
    if (r.a - cursor >= min) out.push({ from: new Date(cursor), to: new Date(r.a) });
    cursor = Math.max(cursor, r.b);
  }
  if (end.getTime() - cursor >= min) out.push({ from: new Date(cursor), to: end });
  return out;
}

/** Los próximos días hábiles (lunes a viernes) desde hoy, como desplazamientos para localDay. */
export function nextWorkdays(count: number, now = new Date(), maxLook = 14): number[] {
  const out: number[] = [];
  for (let off = 0; off < maxLook && out.length < count; off++) {
    const d = localDay(off, now).from.getDay();
    if (d !== 0 && d !== 6) out.push(off);
  }
  return out;
}

/**
 * El texto para pegar en un correo: una línea por día con sus huecos ("mar 8 dic: 10:00 a 12:00, 15:00 a 17:30"),
 * hasta `perDay` por día. `range` arma "desde a hasta" en el idioma de la persona.
 */
export function availabilityLines(days: Array<{ day: Date; spans: Span[] }>, locale: string, range: (from: string, to: string) => string, perDay = 3): string[] {
  const hm = (d: Date) => d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  return days
    .filter((d) => d.spans.length > 0)
    .map((d) => `- ${d.day.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' })}: ${d.spans.slice(0, perDay).map((s) => range(hm(s.from), hm(s.to))).join(', ')}`);
}
