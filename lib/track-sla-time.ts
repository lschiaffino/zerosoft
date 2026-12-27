/**
 * Track — plazos de SLA en horas corridas o en días hábiles (como Linear:
 * los SLAs pueden contar solo de lunes a viernes). Lógica pura, sin base: la
 * usan lib/track-sla.ts y los componentes.
 *
 * En días hábiles, sábado y domingo (en la zona horaria del equipo) no
 * cuentan: un issue que entra el sábado empieza a correr el lunes a las 0 h, y
 * una semana de SLA son 5 días hábiles. Los plazos de menos de un día cuentan
 * horas de días hábiles.
 */

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export interface SlaClock {
  businessDays: boolean;
  /** Zona IANA donde caen los fines de semana. */
  timeZone: string;
}

/** Zona IANA válida o UTC. */
export function slaTimeZone(raw: string | null | undefined): string {
  if (!raw || raw.length > 64) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: raw });
    return raw;
  } catch {
    return 'UTC';
  }
}

interface LocalParts {
  year: number;
  month: number;
  day: number;
  /** 0 = domingo … 6 = sábado. */
  weekday: number;
  /** Desfase local − UTC en ms en ese instante. */
  offset: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function localParts(at: number, timeZone: string): LocalParts {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, f);
  }
  const parts = f.formatToParts(new Date(at));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? '0');
  const year = get('year');
  const month = get('month');
  const day = get('day');
  const asUtc = Date.UTC(year, month - 1, day, get('hour') % 24, get('minute'), get('second'));
  const offset = asUtc - Math.floor(at / 1000) * 1000;
  return { year, month, day, weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(), offset };
}

/** Instante de la próxima medianoche local (el comienzo del día siguiente) en la zona. */
function nextLocalMidnight(at: number, timeZone: string): number {
  const p = localParts(at, timeZone);
  const wall = Date.UTC(p.year, p.month - 1, p.day + 1);
  // Dos pasadas: el desfase puede cambiar entre ahora y esa medianoche (horario de verano).
  let guess = wall - p.offset;
  guess = wall - localParts(guess, timeZone).offset;
  // Nunca hacia atrás (zonas donde la medianoche no existe ese día).
  return guess > at ? guess : at + DAY_MS;
}

/** Suma `ms` de tiempo hábil (lunes a viernes en la zona) a `start`. */
export function addBusinessTime(start: Date, ms: number, timeZone: string): Date {
  const tz = slaTimeZone(timeZone);
  let t = start.getTime();
  let left = Math.max(0, ms);
  // Tope de vueltas: un año de días, por las dudas.
  for (let i = 0; i < 800; i++) {
    const p = localParts(t, tz);
    const end = nextLocalMidnight(t, tz);
    if (p.weekday === 0 || p.weekday === 6) {
      t = end;
      continue;
    }
    if (left <= end - t) return new Date(t + left);
    left -= end - t;
    t = end;
  }
  return new Date(t + left);
}

/**
 * Duración hábil de un plazo configurado en horas: las semanas son 5 días
 * hábiles; el resto, las mismas horas (24 h = 1 día hábil).
 */
export function businessDurationMs(hours: number): number {
  if (hours >= 168 && hours % 168 === 0) return (hours / 168) * 5 * DAY_MS;
  return hours * HOUR_MS;
}

/**
 * Vencimiento y momento "en riesgo" de un SLA de `hours` que empezó en
 * `started`. En riesgo: el último cuarto del plazo, como mucho 24 h antes.
 */
export function slaDeadlines(started: Date, hours: number, clock?: SlaClock | null): { dueAt: Date; riskAt: Date } {
  if (!clock?.businessDays) {
    const total = hours * HOUR_MS;
    const lead = Math.min(DAY_MS, total / 4);
    return { dueAt: new Date(started.getTime() + total), riskAt: new Date(started.getTime() + total - lead) };
  }
  const total = businessDurationMs(hours);
  const lead = Math.min(DAY_MS, total / 4);
  return {
    dueAt: addBusinessTime(started, total, clock.timeZone),
    riskAt: addBusinessTime(started, total - lead, clock.timeZone),
  };
}
