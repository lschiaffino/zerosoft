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

/** Calendario: un día, una semana (por defecto) o un mes, como el calendario de reuniones de HubSpot. */
export const MEETING_SPANS = ['day', 'week', 'month'] as const;
export type MeetingSpan = (typeof MEETING_SPANS)[number];

/** Params de la URL que no son de una vista guardada: lista o calendario y el período que muestra. */
export const MEETING_LAYOUT_PARAMS = ['view', 'span', 'week', 'day', 'month'] as const;

export const MEETING_SORTS = ['start', '-start', 'subject', '-subject'] as const;
export type MeetingSort = (typeof MEETING_SORTS)[number];

export const MEETING_PAGE_SIZE = 50;
/** Tope de reuniones del calendario (un día, una semana o un mes; más que eso es otra cosa que una agenda). */
export const MEETING_CALENDAR_LIMIT = 500;
/** Reuniones que muestra cada día del mes antes de "+N más". */
export const MEETING_MONTH_DAY_ITEMS = 3;

export interface MeetingFilter {
  view: MeetingView;
  range: MeetingRange;
  /** Persona, 'me' (quien mira) o 'unassigned'. */
  owner?: string;
  /** Un resultado o 'none' (sin resultado). */
  outcome?: MeetingOutcome | 'none';
  q?: string;
  sort: MeetingSort;
  /** Calendario: día, semana o mes. */
  span: MeetingSpan;
  /** Calendario por semana: el lunes de la semana a mostrar, 'YYYY-MM-DD' en la zona de quien mira. */
  week?: string;
  /** Calendario por día: el día a mostrar, 'YYYY-MM-DD'. */
  day?: string;
  /** Calendario por mes: 'YYYY-MM'. */
  month?: string;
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

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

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
  const day = validDay(one('day'));
  const month = one('month');
  return {
    view: pick(MEETING_VIEWS, one('view')) ?? 'list',
    range,
    owner: owner === 'me' || owner === 'unassigned' ? owner : idParam(owner),
    outcome: outcome === 'none' ? 'none' : pick(MEETING_OUTCOMES, outcome),
    q: q || undefined,
    // Las pasadas, de la más reciente a la más vieja; el resto, por la que viene primero.
    sort: pick(MEETING_SORTS, one('sort')) ?? (range === 'past' || range === 'all' ? '-start' : 'start'),
    span: pick(MEETING_SPANS, one('span')) ?? 'week',
    week: week ? mondayOf(week) : undefined,
    day,
    month: month && MONTH.test(month) ? month : undefined,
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
  if (f.span !== 'week') out.span = f.span;
  if (f.week) out.week = f.week;
  if (f.day) out.day = f.day;
  if (f.month) out.month = f.month;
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

// ---------- Calendario ----------

/** Último día ('YYYY-MM-DD') del mes 'YYYY-MM'. */
function lastOfMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** Suma meses a 'YYYY-MM'. */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

export interface CalendarWindow {
  span: MeetingSpan;
  /** Primer día que se pide y se dibuja (en el mes, el lunes de la primera semana). */
  from: string;
  /** Cantidad de días desde `from` (1, 7, o 35/42 en el mes). */
  days: number;
  /** El día que se mira: hoy si cae adentro, si no el primero del período. Lo usan los saltos entre día, semana y mes. */
  focus: string;
  /** Mes 'YYYY-MM' (solo en el mes: los días de afuera se ven apagados). */
  month?: string;
  /** Params del período anterior, el siguiente y el actual. */
  prev: Record<string, string>;
  next: Record<string, string>;
  /** El período contiene hoy. */
  isCurrent: boolean;
}

/**
 * El período del calendario que pide el filtro, en días de `tz`: un día, la
 * semana de lunes a domingo, o el mes en semanas completas de lunes a domingo.
 * Sin fecha en la URL, el que contiene hoy.
 */
export function calendarWindow(f: Pick<MeetingFilter, 'span' | 'week' | 'day' | 'month'>, tz: string, now: Date): CalendarWindow {
  const today = localDay(tz, now);
  if (f.span === 'day') {
    const day = f.day ?? today;
    return { span: 'day', from: day, days: 1, focus: day, prev: { day: addDays(day, -1) }, next: { day: addDays(day, 1) }, isCurrent: day === today };
  }
  if (f.span === 'month') {
    const month = f.month ?? today.slice(0, 7);
    const first = `${month}-01`;
    const from = mondayOf(first);
    const lastSunday = addDays(mondayOf(lastOfMonth(month)), 6);
    const days = Math.round((Date.parse(`${lastSunday}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
    const isCurrent = today.slice(0, 7) === month;
    return {
      span: 'month',
      from,
      days,
      focus: isCurrent ? today : first,
      month,
      prev: { month: addMonths(month, -1) },
      next: { month: addMonths(month, 1) },
      isCurrent,
    };
  }
  const monday = f.week ?? mondayOf(today);
  const isCurrent = mondayOf(today) === monday;
  return {
    span: 'week',
    from: monday,
    days: 7,
    focus: isCurrent ? today : monday,
    prev: { week: addDays(monday, -7) },
    next: { week: addDays(monday, 7) },
    isCurrent,
  };
}

/**
 * Params para pasar a otro período (día, semana o mes) mirando el mismo día:
 * limpia las fechas de los otros. '' quita el param (meetingQuery); no
 * `undefined`, que se pierde al pasar del server al cliente.
 */
export function spanQuery(span: MeetingSpan, focus: string): Record<string, string> {
  return {
    span: span === 'week' ? '' : span,
    day: span === 'day' ? focus : '',
    week: span === 'week' ? mondayOf(focus) : '',
    month: span === 'month' ? focus.slice(0, 7) : '',
  };
}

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
  return buildDays(monday, 7, items, startOf, tz, now);
}

/** Los `count` días desde `from`, cada uno con sus reuniones en orden de hora (en la zona de quien mira). */
export function buildDays<T>(from: string, count: number, items: T[], startOf: (item: T) => string, tz: string, now: Date): WeekDay<T>[] {
  const today = localDay(tz, now);
  const days: WeekDay<T>[] = Array.from({ length: count }, (_, i) => {
    const day = addDays(from, i);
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
