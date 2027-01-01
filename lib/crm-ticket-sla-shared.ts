/**
 * CRM tickets: SLAs como los de HubSpot (Ajustes › SLAs del help desk).
 * Por prioridad, dos metas: tiempo hasta la primera respuesta y tiempo hasta
 * el cierre, contadas desde que se creó el ticket. Cada meta tiene su fecha
 * límite y un estado: en curso, vence pronto, vencida, cumplida o incumplida.
 *
 * Sin imports de servidor: la usan lib/crm-ticket-sla.ts, la ficha, la tabla
 * y el panel de Ajustes. Por defecto el tiempo corre las 24 horas; con horario
 * laboral (como "Use business hours" en HubSpot) solo cuenta dentro del horario
 * de cada día de la semana, en la zona horaria elegida, y los feriados no cuentan.
 */
import { CRM_TICKET_PRIORITIES, type CrmTicketPriority } from './crm-tickets-shared';

export const SLA_GOALS = ['response', 'close'] as const;
export type SlaGoal = (typeof SLA_GOALS)[number];

export const SLA_STATUSES = ['on_track', 'due_soon', 'overdue', 'met', 'missed'] as const;
export type SlaStatus = (typeof SLA_STATUSES)[number];

/** Lo que filtra el listado ("Necesitan atención"): vencidas o por vencer. */
export const SLA_FILTERS = ['overdue', 'due_soon'] as const;
export type SlaFilter = (typeof SLA_FILTERS)[number];

/** Minutos de cada meta por prioridad; null = sin esa meta. */
export type SlaTargets = { response: number | null; close: number | null };
export type SlaPolicy = Partial<Record<CrmTicketPriority, SlaTargets>> & {
  /** Horario laboral en el que corre el tiempo; sin esto, las 24 horas. */
  hours?: SlaBusinessHours;
};

/** Un día abierto: desde `start` hasta `end`, en minutos desde la medianoche local (0 a 1440). */
export type SlaDayHours = { start: number; end: number };

export interface SlaBusinessHours {
  /** Zona horaria IANA del horario. */
  timezone: string;
  /** Siete días, el 0 es domingo; null = cerrado ese día. */
  days: Array<SlaDayHours | null>;
  /** Feriados ('YYYY-MM-DD', en la zona del horario): ese día no cuenta. */
  holidays: string[];
}

/** Hasta cuántos feriados se guardan. */
export const SLA_MAX_HOLIDAYS = 200;

/** Unidades del panel de Ajustes, en minutos. */
export const SLA_UNITS = { minutes: 1, hours: 60, days: 1440 } as const;
export type SlaUnit = keyof typeof SLA_UNITS;

/** Una meta de hasta un año. */
export const SLA_MAX_MINUTES = 365 * 1440;

/** "Vence pronto": queda una cuarta parte del plazo o menos. */
export const SLA_DUE_SOON_SHARE = 0.25;

/** Fecha de la base ('YYYY-MM-DD HH:MM:SS' en UTC, o ISO) a milisegundos; NaN si no se entiende. */
export function dbTimeMs(s: string): number {
  const v = s.includes('T') ? s : s.replace(' ', 'T');
  return Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v : `${v}Z`);
}

/** Milisegundos a la forma de la base ('YYYY-MM-DD HH:MM:SS', UTC). */
export function toDbTime(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
}

// ---------- Horario laboral ----------

const fmtCache = new Map<string, Intl.DateTimeFormat>();

export function isValidTimeZone(tz: string): boolean {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function fmtFor(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
    fmtCache.set(tz, f);
  }
  return f;
}

type LocalDay = { y: number; m: number; d: number };

/** Fecha y minuto local de un instante en `tz`. */
function localAt(ms: number, tz: string): LocalDay & { minutes: number } {
  const p: Record<string, string> = {};
  for (const x of fmtFor(tz).formatToParts(new Date(ms))) p[x.type] = x.value;
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), minutes: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}

/** Fecha y minuto local de `tz` a instante UTC (con el cambio de horario incluido). */
function zonedMs(day: LocalDay, minutes: number, tz: string): number {
  const guess = Date.UTC(day.y, day.m - 1, day.d, 0, minutes);
  let ts = guess;
  for (let i = 0; i < 2; i++) {
    const p = localAt(ts, tz);
    ts += guess - Date.UTC(p.y, p.m - 1, p.d, 0, p.minutes);
  }
  return ts;
}

function shiftDay(day: LocalDay, n: number): LocalDay & { weekday: number; ymd: string } {
  const dt = new Date(Date.UTC(day.y, day.m - 1, day.d + n));
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate(), weekday: dt.getUTCDay(), ymd: dt.toISOString().slice(0, 10) };
}

/** Cuántos días mira para adelante o para atrás (una meta de un año con pocas horas por semana entra). */
const MAX_DAYS = 6000;

/** La ventana abierta (en ms UTC) de un día local, o null si ese día no se trabaja. */
function windowOf(day: ReturnType<typeof shiftDay>, hours: SlaBusinessHours): [number, number] | null {
  const h = hours.days[day.weekday];
  if (!h || hours.holidays.includes(day.ymd)) return null;
  return [zonedMs(day, h.start, hours.timezone), zonedMs(day, h.end, hours.timezone)];
}

/** `startMs` más `ms` de tiempo laboral (sin horario: corrido). */
export function addBusinessMs(startMs: number, ms: number, hours?: SlaBusinessHours | null): number {
  if (!hours) return startMs + ms;
  const first = localAt(startMs, hours.timezone);
  let left = ms;
  for (let i = 0; i < MAX_DAYS; i++) {
    const w = windowOf(shiftDay(first, i), hours);
    if (!w) continue;
    const from = Math.max(startMs, w[0]);
    if (from >= w[1]) continue;
    if (left <= w[1] - from) return from + left;
    left -= w[1] - from;
  }
  return startMs + ms;
}

/** `endMs` menos `ms` de tiempo laboral: el último instante desde el que esa cantidad alcanza hasta `endMs`. */
export function subBusinessMs(endMs: number, ms: number, hours?: SlaBusinessHours | null): number {
  if (!hours) return endMs - ms;
  const last = localAt(endMs, hours.timezone);
  let left = ms;
  for (let i = 0; i < MAX_DAYS; i++) {
    const w = windowOf(shiftDay(last, -i), hours);
    if (!w) continue;
    const to = Math.min(endMs, w[1]);
    if (to <= w[0]) continue;
    if (left <= to - w[0]) return to - left;
    left -= to - w[0];
  }
  return endMs - ms;
}

/** 'HH:MM' o minutos a minutos del día (0 a 1440); NaN si no se entiende. */
export function dayMinutes(v: unknown): number {
  if (typeof v === 'number') return Number.isInteger(v) && v >= 0 && v <= 1440 ? v : NaN;
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v ?? '').trim());
  if (!m) return NaN;
  const n = Number(m[1]) * 60 + Number(m[2]);
  return Number(m[2]) < 60 && n <= 1440 ? n : NaN;
}

/** Minutos del día a 'HH:MM' (1440 es '24:00'). */
export function hhmm(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** De lunes a viernes de 9 a 18, en `timezone`. */
export function defaultSlaHours(timezone: string): SlaBusinessHours {
  const day = { start: 9 * 60, end: 18 * 60 };
  return { timezone: isValidTimeZone(timezone) ? timezone : 'UTC', days: [null, day, day, day, day, day, null], holidays: [] };
}

/**
 * El horario que llega del panel o de la base: zona válida, siete días (cada uno cerrado o con
 * apertura antes del cierre) y al menos uno abierto, y feriados 'YYYY-MM-DD' sin repetir.
 * null si no sirve.
 */
export function sanitizeSlaHours(input: unknown): SlaBusinessHours | null {
  if (!input || typeof input !== 'object') return null;
  const r = input as Record<string, unknown>;
  const timezone = typeof r.timezone === 'string' ? r.timezone.trim() : '';
  if (!isValidTimeZone(timezone) || !Array.isArray(r.days) || r.days.length !== 7) return null;
  const days: Array<SlaDayHours | null> = [];
  for (const d of r.days) {
    if (!d || typeof d !== 'object') {
      days.push(null);
      continue;
    }
    const start = dayMinutes((d as Record<string, unknown>).start);
    const end = dayMinutes((d as Record<string, unknown>).end);
    if (!(start < end)) return null;
    days.push({ start, end });
  }
  if (!days.some(Boolean)) return null;
  const holidays = Array.isArray(r.holidays)
    ? [...new Set(r.holidays.filter((h): h is string => typeof h === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(h) && !Number.isNaN(Date.parse(`${h}T00:00:00Z`))))]
        .sort()
        .slice(-SLA_MAX_HOLIDAYS)
    : [];
  return { timezone, days, holidays };
}

export interface SlaGoalState {
  minutes: number;
  /** Fecha límite, en la forma de la base (UTC). */
  dueAt: string;
  status: SlaStatus;
}

/**
 * El estado de una meta: desde `start`, `minutes` de plazo (laborales si hay horario), hecha en
 * `doneAt` (o no). Vence pronto cuando ya pasaron tres cuartos del plazo.
 */
export function slaGoalState(start: string, minutes: number, doneAt: string | null, nowMs: number, hours?: SlaBusinessHours | null): SlaGoalState | null {
  const startMs = dbTimeMs(start);
  if (!Number.isFinite(startMs) || !(minutes > 0)) return null;
  const dueMs = addBusinessMs(startMs, minutes * 60_000, hours);
  const dueAt = toDbTime(dueMs);
  if (doneAt) {
    const doneMs = dbTimeMs(doneAt);
    return { minutes, dueAt, status: Number.isFinite(doneMs) && doneMs <= dueMs ? 'met' : 'missed' };
  }
  if (nowMs > dueMs) return { minutes, dueAt, status: 'overdue' };
  if (nowMs >= addBusinessMs(startMs, minutes * 60_000 * (1 - SLA_DUE_SOON_SHARE), hours)) return { minutes, dueAt, status: 'due_soon' };
  return { minutes, dueAt, status: 'on_track' };
}

export interface TicketSlaInput {
  priority: string;
  created_at: string;
  closed_at: string | null;
  /** La primera respuesta al ticket (email o llamada saliente), si hubo. */
  first_response_at?: string | null;
}

export type TicketSla = Partial<Record<SlaGoal, SlaGoalState>>;

/**
 * Las metas de un ticket según su prioridad. Un ticket cerrado sin primera
 * respuesta la cuenta como hecha al cerrarse (como HubSpot, que la cierra con
 * el ticket).
 */
export function ticketSla(ticket: TicketSlaInput, policy: SlaPolicy, nowMs: number): TicketSla {
  const targets = policy[ticket.priority as CrmTicketPriority];
  if (!targets) return {};
  const out: TicketSla = {};
  if (targets.response) {
    const s = slaGoalState(ticket.created_at, targets.response, ticket.first_response_at ?? ticket.closed_at ?? null, nowMs, policy.hours);
    if (s) out.response = s;
  }
  if (targets.close) {
    const s = slaGoalState(ticket.created_at, targets.close, ticket.closed_at, nowMs, policy.hours);
    if (s) out.close = s;
  }
  return out;
}

/** El estado que resume el ticket (el peor de los que siguen abiertos, o el de la meta de cierre). */
export function worstSlaStatus(sla: TicketSla): SlaStatus | null {
  const order: SlaStatus[] = ['overdue', 'due_soon', 'missed', 'on_track', 'met'];
  const all = SLA_GOALS.map((g) => sla[g]?.status).filter((s): s is SlaStatus => !!s);
  return order.find((s) => all.includes(s)) ?? null;
}

function cleanMinutes(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(Math.round(n), SLA_MAX_MINUTES);
}

/** La política que llega del panel: solo prioridades conocidas y minutos enteros entre 1 y un año. */
export function sanitizeSlaPolicy(input: unknown): SlaPolicy {
  const out: SlaPolicy = {};
  if (!input || typeof input !== 'object') return out;
  for (const p of CRM_TICKET_PRIORITIES) {
    const raw = (input as Record<string, unknown>)[p];
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const targets = { response: cleanMinutes(r.response), close: cleanMinutes(r.close) };
    if (targets.response || targets.close) out[p] = targets;
  }
  return out;
}

/** Minutos a la unidad más grande que los divide justo (para mostrar 2 días en vez de 2880 minutos). */
export function splitMinutes(minutes: number): { value: number; unit: SlaUnit } {
  if (minutes % SLA_UNITS.days === 0) return { value: minutes / SLA_UNITS.days, unit: 'days' };
  if (minutes % SLA_UNITS.hours === 0) return { value: minutes / SLA_UNITS.hours, unit: 'hours' };
  return { value: minutes, unit: 'minutes' };
}

export function hasSlaPolicy(policy: SlaPolicy): boolean {
  return CRM_TICKET_PRIORITIES.some((p) => policy[p]?.response || policy[p]?.close);
}
