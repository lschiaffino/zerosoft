/**
 * Mensajes automáticos de WhatsApp, como los de WhatsApp Business: el de bienvenida (a quien escribe por primera vez
 * o después de 14 días sin mensajes) y el de ausencia (siempre, fuera del horario o entre dos fechas). Las reglas sin
 * base de datos, para el servidor (Lines: lib/groups-auto-replies.ts), la pantalla y los tests.
 */

/** El texto de cada mensaje, como mucho (WhatsApp Business deja hasta 1000 caracteres). */
export const AUTO_TEXT_MAX = 1000;
/** Bienvenida: a quien escribe por primera vez o después de tantos días sin mensajes en el chat. */
export const GREETING_GAP_MS = 14 * 86_400_000;
/** Ausencia: una vez por chat cada tantas horas, aunque escriba varias veces. */
export const AWAY_COOLDOWN_MS = 12 * 3_600_000;
/** Solo mensajes recién llegados (uno viejo que entra tarde, o el historial al conectar, no recibe respuesta). */
export const AUTO_MAX_AGE_MS = 10 * 60_000;

export const AWAY_MODES = ['always', 'outside', 'dates'] as const;
export type AwayMode = (typeof AWAY_MODES)[number];

/** Un día del horario: days[i] con i = Date.getDay() (0 = domingo … 6 = sábado). */
export interface HoursDay {
  on: boolean;
  /** 'HH:MM' */
  start: string;
  /** 'HH:MM' */
  end: string;
}

export interface AutoReplySettings {
  greetingOn: boolean;
  greetingText: string;
  awayOn: boolean;
  awayText: string;
  /** always = siempre; outside = fuera del horario; dates = entre `from` y `until`. */
  awayMode: AwayMode;
  /** Horario de atención (7 días, domingo primero), para `outside`. */
  hours: HoursDay[];
  /** Zona IANA del horario. */
  timezone: string;
  /** ISO: desde cuándo (`dates`). */
  from: string | null;
  /** ISO: hasta cuándo (`dates`; el comienzo del día siguiente al último). */
  until: string | null;
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function defaultHours(): HoursDay[] {
  // Lunes a viernes de 9 a 18, como el horario del widget de Chat.
  return Array.from({ length: 7 }, (_, i) => ({ on: i >= 1 && i <= 5, start: '09:00', end: '18:00' }));
}

export function defaultAutoReplies(timezone = 'UTC'): AutoReplySettings {
  return { greetingOn: false, greetingText: '', awayOn: false, awayText: '', awayMode: 'outside', hours: defaultHours(), timezone, from: null, until: null };
}

export function validTimezone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function cleanText(raw: unknown): string | null {
  if (raw === undefined || raw === null) return '';
  if (typeof raw !== 'string') return null;
  const t = raw.replace(/\r\n/g, '\n').trim();
  return t.length > AUTO_TEXT_MAX ? null : t;
}

function cleanIso(raw: unknown): string | null | undefined {
  if (raw === null || raw === '' || raw === undefined) return null;
  if (typeof raw !== 'string' || raw.length > 40) return undefined;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

function cleanHours(raw: unknown): HoursDay[] | null {
  if (raw === undefined || raw === null) return defaultHours();
  if (!Array.isArray(raw) || raw.length !== 7) return null;
  const out: HoursDay[] = [];
  for (const d of raw) {
    const o = (d ?? {}) as Record<string, unknown>;
    const start = typeof o.start === 'string' ? o.start : '';
    const end = typeof o.end === 'string' ? o.end : '';
    if (!HHMM.test(start) || !HHMM.test(end)) return null;
    out.push({ on: o.on === true, start, end });
  }
  return out;
}

/**
 * Lo que manda la pantalla, limpio: null si algo no sirve (un mensaje prendido sin texto, un horario sin días, una
 * fecha que no es fecha o "hasta" antes de "desde").
 */
export function cleanAutoReplyInput(raw: unknown): AutoReplySettings | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.greetingOn !== 'boolean' || typeof r.awayOn !== 'boolean') return null;
  const greetingText = cleanText(r.greetingText);
  const awayText = cleanText(r.awayText);
  if (greetingText === null || awayText === null) return null;
  if (r.greetingOn && !greetingText) return null;
  if (r.awayOn && !awayText) return null;
  const awayMode = (AWAY_MODES as readonly unknown[]).includes(r.awayMode) ? (r.awayMode as AwayMode) : null;
  if (!awayMode) return null;
  const hours = cleanHours(r.hours);
  if (!hours) return null;
  const timezone = r.timezone === undefined ? 'UTC' : r.timezone;
  if (!validTimezone(timezone)) return null;
  const from = cleanIso(r.from);
  const until = cleanIso(r.until);
  if (from === undefined || until === undefined) return null;
  if (from && until && Date.parse(until) <= Date.parse(from)) return null;
  if (r.awayOn && awayMode === 'outside' && !hours.some((d) => d.on)) return null;
  if (r.awayOn && awayMode === 'dates' && !from && !until) return null;
  return { greetingOn: r.greetingOn, greetingText, awayOn: r.awayOn, awayText, awayMode, hours, timezone, from, until };
}

/** Lo guardado (JSON) a ajustes, con lo que falte en su valor por defecto. Nunca falla. */
export function parseAutoReplies(raw: string | null | undefined): AutoReplySettings {
  if (!raw) return defaultAutoReplies();
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const d = defaultAutoReplies(validTimezone(parsed.timezone) ? parsed.timezone : 'UTC');
    return cleanAutoReplyInput({ ...d, ...parsed }) ?? { ...d, greetingText: String(parsed.greetingText ?? ''), awayText: String(parsed.awayText ?? '') };
  } catch {
    return defaultAutoReplies();
  }
}

function toMinutes(s: string): number {
  const m = HHMM.exec(s);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Día de la semana (0 = domingo) y minuto del día en la zona. null si la zona no sirve. */
function localNow(timezone: string, now: Date): { day: number; minutes: number } | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(now);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    const day = WEEKDAYS.indexOf(get('weekday'));
    if (day < 0) return null;
    return { day, minutes: (Number(get('hour')) % 24) * 60 + Number(get('minute')) };
  } catch {
    return null;
  }
}

/** ¿Es horario de atención? Un día con "hasta" antes de "desde" cruza la medianoche (22:00 a 06:00). */
export function withinHours(hours: HoursDay[], timezone: string, now: Date): boolean {
  const local = localNow(timezone, now);
  if (!local) return true;
  const today = hours[local.day];
  if (today?.on) {
    const start = toMinutes(today.start);
    const end = toMinutes(today.end);
    if (start === end) return true;
    if (start < end ? local.minutes >= start && local.minutes < end : local.minutes >= start) return true;
  }
  // La madrugada de un día que empezó ayer y cruza la medianoche.
  const yesterday = hours[(local.day + 6) % 7];
  if (yesterday?.on) {
    const start = toMinutes(yesterday.start);
    const end = toMinutes(yesterday.end);
    if (end < start && local.minutes < end) return true;
  }
  return false;
}

/** ¿El mensaje de ausencia contesta ahora? Prendido, con texto y en su horario o fechas. */
export function awayActiveAt(s: AutoReplySettings, now: Date): boolean {
  if (!s.awayOn || !s.awayText.trim()) return false;
  if (s.awayMode === 'always') return true;
  if (s.awayMode === 'outside') return !withinHours(s.hours, s.timezone, now);
  const t = now.getTime();
  if (s.from && Date.parse(s.from) > t) return false;
  if (s.until && Date.parse(s.until) <= t) return false;
  return Boolean(s.from || s.until);
}

/** ¿Hay algo prendido? (lo que el cron mira por índice). */
export function autoRepliesActive(s: AutoReplySettings): boolean {
  return (s.greetingOn && Boolean(s.greetingText.trim())) || (s.awayOn && Boolean(s.awayText.trim()));
}

/**
 * Qué mandar a un chat 1:1 que acaba de escribir. Cuando corresponden los dos, va solo el de ausencia (lo que la
 * persona necesita saber es que nadie le va a contestar enseguida), y un solo mensaje automático por vez.
 *
 * - `quietBefore`: no hubo mensajes en el chat en los 14 días antes de lo que acaba de llegar.
 * - `lastGreeting` / `lastAway`: cuándo se mandó por última vez cada uno a este chat (ms; null = nunca).
 */
export function pickAutoReply(
  s: AutoReplySettings,
  ctx: { now: Date; quietBefore: boolean; lastGreeting: number | null; lastAway: number | null },
): 'away' | 'greeting' | null {
  const t = ctx.now.getTime();
  if (awayActiveAt(s, ctx.now) && (ctx.lastAway === null || t - ctx.lastAway >= AWAY_COOLDOWN_MS)) return 'away';
  if (s.greetingOn && s.greetingText.trim() && ctx.quietBefore && (ctx.lastGreeting === null || t - ctx.lastGreeting >= GREETING_GAP_MS)) return 'greeting';
  return null;
}

/** Las fechas del formulario (día local, AAAA-MM-DD) a ISO en la zona del navegador: "desde" a las 00:00, "hasta" al final del día. */
export function dayToIso(day: string, end = false): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + (end ? 1 : 0), 0, 0, 0, 0);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

/** ISO a día local (AAAA-MM-DD). `end`: lo guardado es el comienzo del día siguiente. */
export function isoToDayInput(iso: string | null | undefined, end = false): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms - (end ? 1 : 0));
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
