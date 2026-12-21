/**
 * CRM: "Enviar más tarde" del composer de email, como el de HubSpot. Lo que comparten el composer (cliente) y el
 * servidor: las opciones rápidas (calculadas en la hora de quien escribe) y los límites de la hora elegida.
 */

export const SEND_LATER_OPTIONS = ['now', 'tomorrowMorning', 'tomorrowAfternoon', 'mondayMorning', 'custom'] as const;
export type SendLaterOption = (typeof SEND_LATER_OPTIONS)[number];

export function isSendLaterOption(v: unknown): v is SendLaterOption {
  return typeof v === 'string' && (SEND_LATER_OPTIONS as readonly string[]).includes(v);
}

/** Hora de la mañana y de la tarde de las opciones rápidas (hora local de quien escribe). */
export const MORNING_HOUR = 8;
export const AFTERNOON_HOUR = 13;

/** Lo programado sale al menos un minuto después de ahora y como mucho dentro de un año. */
export const SEND_LATER_MIN_MS = 60_000;
export const SEND_LATER_MAX_MS = 366 * 24 * 60 * 60_000;

/**
 * El instante de una opción rápida, en la hora local de `now`: mañana a las 8 o a las 13, y el próximo lunes a las
 * 8 (si hoy es lunes, el de la semana que viene). 'now' y 'custom' no tienen hora propia: null.
 */
export function sendLaterAt(option: SendLaterOption, now: Date = new Date()): Date | null {
  if (option === 'now' || option === 'custom') return null;
  const d = new Date(now.getTime());
  d.setSeconds(0, 0);
  if (option === 'mondayMorning') {
    const days = ((1 - d.getDay() + 7) % 7) || 7;
    d.setDate(d.getDate() + days);
    d.setHours(MORNING_HOUR, 0, 0, 0);
    return d;
  }
  d.setDate(d.getDate() + 1);
  d.setHours(option === 'tomorrowMorning' ? MORNING_HOUR : AFTERNOON_HOUR, 0, 0, 0);
  return d;
}

export type SendAtCheck = { ok: true; at: Date } | { ok: false; error: 'send_at_invalid' | 'send_at_past' | 'send_at_too_far' };

/** Si una hora pedida para programar sirve: válida, al menos un minuto en el futuro y dentro de un año. */
export function checkSendAt(value: string | Date | null | undefined, now: Date = new Date()): SendAtCheck {
  const at = value instanceof Date ? value : typeof value === 'string' && value ? new Date(value) : null;
  if (!at || Number.isNaN(at.getTime())) return { ok: false, error: 'send_at_invalid' };
  const ahead = at.getTime() - now.getTime();
  if (ahead < SEND_LATER_MIN_MS) return { ok: false, error: 'send_at_past' };
  if (ahead > SEND_LATER_MAX_MS) return { ok: false, error: 'send_at_too_far' };
  return { ok: true, at };
}
