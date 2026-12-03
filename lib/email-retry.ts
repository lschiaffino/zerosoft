/**
 * Emails de avisos (recordatorios, alertas, vencimientos) que no salieron: cuándo se reintentan.
 *
 * Quien manda reclama la fila con compare-and-set y manda con una idempotencyKey que sale del aviso y de su
 * contenido (emailContentKey en lib/email.ts). Después:
 * - si el envío falló y se puede reintentar (Resend no contestó, sin red, 429, 5xx: `retryable`), el email queda
 *   pendiente y se intenta otra vez más tarde, cada vez más espaciado (1, 5, 15 y 60 minutos, después cada 2 horas),
 *   con la misma clave si el contenido no cambió: si el primer intento salió igual (un corte por tiempo), Resend no lo
 *   repite;
 * - si Resend lo rechazó (o la clave chocó), no se reintenta: reintentar igual no sirve;
 * - se reintenta hasta un día después del primer intento (EMAIL_RETRY_MS): Resend guarda la clave 24 h, después un
 *   reintento de uno que salió igual llegaría dos veces.
 * En un cron, con Resend sin contestar, sin red o con su límite (429), el resto de la tanda espera al próximo tick:
 * cada intento esperaría el corte, y esperar en cada email trabaría el cron.
 */
import type { SendEmailResult } from './email';

/** Cuánto se sigue reintentando un email desde su primer intento. */
export const EMAIL_RETRY_MS = 24 * 3_600_000;

/** Espera antes de cada reintento, en minutos (después del último, cada 2 horas). */
const RETRY_DELAYS_MIN = [1, 5, 15, 60];

/** Un sendEmail que tiró (no debería: nunca tira): se trata como un error de Resend, que se puede reintentar. */
export const EMAIL_THREW: SendEmailResult = { ok: false, error: 'exception', code: 'provider', retryable: true };

/**
 * Un email pendiente, guardado en la fila del aviso (JSON): desde cuándo (el primer intento), de qué vencimiento (si
 * el aviso se movió, el pendiente ya no vale), si el aviso va a varias personas, a quiénes falta mandarlo, y cuántas
 * veces falló y cuándo toca el próximo intento.
 */
export interface EmailRetry {
  since: string;
  for?: string;
  kind?: string;
  to?: string[];
  n?: number;
  next?: string;
}

export function emailRetryValue(r: EmailRetry): string {
  return JSON.stringify(r);
}

export function parseEmailRetry(raw: string | null | undefined): EmailRetry | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as EmailRetry;
    return v && typeof v === 'object' && typeof v.since === 'string' ? v : null;
  } catch {
    return null;
  }
}

/** Cuánto esperar después de `n` fallas seguidas. */
export function emailRetryDelayMs(n: number): number {
  return (RETRY_DELAYS_MIN[Math.max(n, 1) - 1] ?? 120) * 60_000;
}

/** El pendiente después de una falla más: suma la falla y dice cuándo toca el próximo intento. */
export function emailRetryAfterFailure<T extends Pick<EmailRetry, 'since' | 'n' | 'next'>>(r: T, now: Date = new Date()): T {
  const n = (r.n ?? 0) + 1;
  return { ...r, n, next: new Date(now.getTime() + emailRetryDelayMs(n)).toISOString() };
}

/** Para un WHERE: el pendiente (en la columna `col`) ya toca. Va con un argumento, el ahora en ISO. */
export function emailRetryDueSql(col: string): string {
  return `COALESCE(json_extract(${col}, '$.next'), '') <= ?`;
}

/** ¿Se sigue reintentando lo que falló por primera vez en `since`? */
export function withinEmailRetry(since: string | number | null | undefined, now: Date = new Date()): boolean {
  const t = typeof since === 'number' ? since : Date.parse(String(since ?? ''));
  return Number.isFinite(t) && now.getTime() - t < EMAIL_RETRY_MS;
}

/**
 * Después de un envío que falló: true si el resto de la tanda tiene que esperar al próximo tick (Resend sin contestar,
 * sin red o con su límite). Nunca espera: ni en un cron ni en el pedido de una persona.
 */
export function emailBatchStops(res: SendEmailResult): boolean {
  return res.code === 'timeout' || res.code === 'network' || res.code === 'rate_limited';
}

/** Lo mismo, para los crons (asíncrono por compatibilidad con quienes lo esperan). */
export async function pauseAfterEmailFailure(res: SendEmailResult): Promise<boolean> {
  return emailBatchStops(res);
}

/** Un email que no se reintenta (rechazado): al log solo dónde y el nombre del error, sin direcciones ni contenido. */
export function logEmailGivenUp(where: string, res: SendEmailResult): void {
  // eslint-disable-next-line no-console
  console.warn(`[${where}] email not sent, not retried: ${res.code ?? 'error'}`);
}
