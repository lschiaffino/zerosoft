/**
 * CRM, página de Reuniones (el índice de reuniones de HubSpot): las reuniones
 * del equipo en lista o en una semana de calendario. Puro: el estado del
 * listado como lo guarda la URL, los rangos de días en la zona de quien mira
 * y el armado de la semana. Lo usan el server, el componente y los unitarios.
 *
 * Una reunión es una actividad `type = 'meeting'`; empieza en `due_at` (las
 * registradas sin hora, en `created_at`) y dura `duration_min`.
 */

/**
 * Minutos que `tz` le lleva a UTC en `at` (como lib/user-tz.ts, que es
 * server-only: este módulo también lo importa el cliente).
 */
function tzOffsetMinutes(tz: string, at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60000);
}

/** Pestañas de la lista: próximas, hoy, esta semana, pasadas y todas. */
export const MEETING_RANGES = ['upcoming', 'today', 'week', 'past', 'all'] as const;
export type MeetingRange = (typeof MEETING_RANGES)[number];

/** Resultado de la reunión, como en HubSpot (lo mismo que elige el timeline). */
export const MEETING_OUTCOMES = ['scheduled', 'completed', 'rescheduled', 'no_show', 'canceled'] as const;
export type MeetingOutcome = (typeof MEETING_OUTCOMES)[number];

export const MEETING_VIEWS = ['list', 'calendar'] as const;
export type MeetingView = (typeof MEETING_VIEWS)[number];

export const MEETING_SORTS = ['start', '-start', 'subject', '-subject'] as const;
export type MeetingSort = (typeof MEETING_SORTS)[number];

export const MEETING_PAGE_SIZE = 50;
/** Tope de reuniones de una semana en el calendario (más que eso es otra cosa que una agenda). */
export const MEETING_WEEK_LIMIT = 500;

export interface MeetingFilter {
  view: MeetingView;
  range: MeetingRange;
  /** Persona, 'me' (quien mira) o 'unassigned'. */
  owner?: string;
  /** Un resultado o 'none' (sin resultado). */
  outcome?: MeetingOutcome | 'none';
  q?: string;
  sort: MeetingSort;
  /** Calendario: el lunes de la semana a mostrar, 'YYYY-MM-DD' en la zona de quien mira. */
  week?: string;
}

function pick<T extends string>(list: readonly T[], v: unknown): T | undefined {
  return typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : undefined;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function validDay(v: unknown): string | undefined {
  if (typeof v !== 'string' || !DAY.test(v)) return undefined;
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? undefined : v;
}

function idParam(v: unknown): string | undefined {
  return typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : undefined;
}

/** Filtro desde la URL. Lo que no se entiende se ignora. */
export function parseMeetingFilter(state: Record<string, string | string[] | undefined>): MeetingFilter {
  const one = (k: string): string | undefined => {
    const v = state[k];
    return typeof v === 'string' ? v : undefined;
  };
  const range = pick(MEETING_RANGES, one('range')) ?? 'upcoming';
  const q = (one('q') ?? '').trim().slice(0, 200);
  const owner = one('owner');
  const outcome = one('outcome');
  const week = validDay(one('week'));
  return {
    view: pick(MEETING_VIEWS, one('view')) ?? 'list',
    range,
    owner: owner === 'me' || owner === 'unassigned' ? owner : idParam(owner),
    outcome: outcome === 'none' ? 'none' : pick(MEETING_OUTCOMES, outcome),
    q: q || undefined,
    // Las pasadas, de la más reciente a la más vieja; el resto, por la que viene primero.
    sort: pick(MEETING_SORTS, one('sort')) ?? (range === 'past' || range === 'all' ? '-start' : 'start'),
    week: week ? mondayOf(week) : undefined,
  };
}

/** Params de la URL que reproducen el filtro (sin los valores por defecto). */
export function meetingQuery(f: MeetingFilter, extra: Partial<Record<string, string | undefined>> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  if (f.view !== 'list') out.view = f.view;
  if (f.range !== 'upcoming') out.range = f.range;
  if (f.owner) out.owner = f.owner;
  if (f.outcome) out.outcome = f.outcome;
  if (f.q) out.q = f.q;
  const defaultSort = f.range === 'past' || f.range === 'all' ? '-start' : 'start';
  if (f.sort !== defaultSort) out.sort = f.sort;
  if (f.week) out.week = f.week;
  for (const [k, v] of Object.entries(extra)) {
    if (v === undefined || v === '') delete out[k];
    else out[k] = v;
  }
  return out;
}

// ---------- Días en la zona de quien mira ----------

function sqlUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
}

/** El día ('YYYY-MM-DD') de un instante en `tz`. */
export function localDay(tz: string, at: Date): string {
  const offset = tzOffsetMinutes(tz, at);
  return new Date(at.getTime() + offset * 60_000).toISOString().slice(0, 10);
}

/** Suma días a 'YYYY-MM-DD'. */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** El lunes de la semana de `day` (semana de lunes a domingo, como ISO). */
export function mondayOf(day: string): string {
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay(); // 0 = domingo
  return addDays(day, -((dow + 6) % 7));
}

/** Medianoche de `day` en `tz`, como instante UTC en milisegundos (respeta el cambio de horario). */
function localMidnightMs(day: string, tz: string): number {
  const naive = Date.parse(`${day}T00:00:00Z`);
  // Dos pasadas: el offset de la medianoche local puede no ser el de las 00:00 UTC.
  let ms = naive - tzOffsetMinutes(tz, new Date(naive)) * 60_000;
  ms = naive - tzOffsetMinutes(tz, new Date(ms)) * 60_000;
  return ms;
}

/** Los días [from, from + days) de `tz` como rango UTC cerrado 'YYYY-MM-DD HH:MM:SS' (formato de la DB). */
export function daysRangeUtc(from: string, days: number, tz: string): { start: string; end: string } {
  const start = localMidnightMs(from, tz);
  const end = localMidnightMs(addDays(from, days), tz) - 1000;
  return { start: sqlUtc(start), end: sqlUtc(end) };
}

/**
 * Límites de cada pestaña en UTC. `start`/`end` cerrados; sin uno, no limita.
 * Próximas: desde ahora; pasadas: hasta ahora; hoy y esta semana: días de `tz`.
 */
export function rangeBoundsUtc(range: MeetingRange, tz: string, now: Date): { start?: string; end?: string } {
  const nowSql = sqlUtc(Math.floor(now.getTime() / 1000) * 1000);
  const today = localDay(tz, now);
  switch (range) {
    case 'upcoming':
      return { start: nowSql };
    case 'past':
      return { end: nowSql };
    case 'today':
      return daysRangeUtc(today, 1, tz);
    case 'week':
      return daysRangeUtc(mondayOf(today), 7, tz);
    case 'all':
      return {};
  }
}

// ---------- Semana del calendario ----------

export interface WeekDay<T> {
  /** 'YYYY-MM-DD' en la zona de quien mira. */
  day: string;
  isToday: boolean;
  items: T[];
}

/**
 * Los siete días de la semana que empieza en `monday`, cada uno con sus
 * reuniones en orden de hora. `startOf` da el inicio UTC de la DB de cada una.
 */
export function buildWeek<T>(monday: string, items: T[], startOf: (item: T) => string, tz: string, now: Date): WeekDay<T>[] {
  const today = localDay(tz, now);
  const days: WeekDay<T>[] = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(monday, i);
    return { day, isToday: day === today, items: [] };
  });
  const byDay = new Map(days.map((d) => [d.day, d]));
  const sorted = [...items].sort((a, b) => startOf(a).localeCompare(startOf(b)));
  for (const item of sorted) {
    const raw = startOf(item);
    const at = new Date(`${raw.replace(' ', 'T')}${raw.includes('Z') || raw.includes('+') ? '' : 'Z'}`);
    if (Number.isNaN(at.getTime())) continue;
    byDay.get(localDay(tz, at))?.items.push(item);
  }
  return days;
}
