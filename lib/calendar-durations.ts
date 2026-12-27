/**
 * Cal — varias duraciones en un mismo tipo de evento (como "Duration options"
 * de Calendly y "Multiple durations" de Cal.com): el invitado elige 15, 30 o
 * 60 minutos desde el mismo link. Puro (sin DB): lo usan el motor de slots,
 * las rutas, el editor y la página pública.
 *
 * Se guarda en booking_rules.durationOptions (las duraciones extra, sin la
 * principal). La principal (duration_min) es la que se ve preseleccionada.
 */

/** Duraciones que el editor ofrece tildar (minutos). */
export const DURATION_CHOICES = [15, 20, 30, 45, 60, 90, 120] as const;
/** Rango aceptado para una opción (igual que el schema). */
export const DURATION_OPTION_MIN = 5;
export const DURATION_OPTION_MAX = 720;
/** Tope de opciones en total (la principal incluida). */
export const MAX_DURATION_OPTIONS = 6;

interface DurationSource {
  duration_min: number;
  /** booking_rules ya parseado. */
  bookingRulesParsed?: Record<string, unknown> | null;
  seats?: number | null;
  one_off_times?: string | null;
}

function validOption(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= DURATION_OPTION_MIN && n <= DURATION_OPTION_MAX;
}

/** Limpia una lista suelta: enteros válidos, sin repetidos, ordenados, sin la principal. */
export function normalizeDurationOptions(raw: unknown, mainMin: number): number[] {
  if (!Array.isArray(raw)) return [];
  const out = [...new Set(raw.filter(validOption))].filter((n) => n !== mainMin).sort((a, b) => a - b);
  return out.slice(0, MAX_DURATION_OPTIONS - 1);
}

/**
 * Duraciones que puede elegir el invitado, ordenadas (la principal incluida).
 * Un evento grupal o una reunión única ofrecen solo la principal: los cupos se
 * cuentan por horario y los horarios de la reunión única se eligieron con su largo.
 */
export function durationOptionsOf(eventType: DurationSource): number[] {
  const main = eventType.duration_min;
  if ((eventType.seats ?? 0) > 0 || eventType.one_off_times) return [main];
  const extra = normalizeDurationOptions(eventType.bookingRulesParsed?.durationOptions, main);
  return extra.length === 0 ? [main] : [...extra, main].sort((a, b) => a - b);
}

/**
 * Duración de una reserva: la pedida si el evento la ofrece, la principal si
 * no se pidió ninguna, y null si se pidió una que el evento no ofrece.
 */
export function resolveDuration(eventType: DurationSource, requested?: number | null): number | null {
  if (requested === undefined || requested === null) return eventType.duration_min;
  return durationOptionsOf(eventType).includes(requested) ? requested : null;
}

/**
 * Largo con el que se reprograma una reserva: el suyo si el evento todavía lo
 * ofrece; si el anfitrión lo sacó, la duración principal de hoy.
 */
export function rescheduleDuration(eventType: DurationSource, booking: { starts_at: string; ends_at: string }): number {
  const own = Math.round((Date.parse(booking.ends_at) - Date.parse(booking.starts_at)) / 60_000);
  return durationOptionsOf(eventType).includes(own) ? own : eventType.duration_min;
}

/** "15, 30 o 60 min" para listas y el perfil público: las opciones unidas con el formateador del locale. */
export function durationListLabel(options: number[], locale: string): string {
  if (options.length <= 1) return String(options[0] ?? '');
  try {
    return new Intl.ListFormat(locale, { style: 'short', type: 'disjunction' }).format(options.map(String));
  } catch {
    return options.join(' / ');
  }
}

/** Minutos que dura una reserva (su propio largo, no el del evento: el invitado pudo elegir otro). */
export function bookingMinutes(booking: { starts_at: string; ends_at: string }): number {
  return Math.max(0, Math.round((Date.parse(booking.ends_at) - Date.parse(booking.starts_at)) / 60_000));
}
