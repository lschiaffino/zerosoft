/**
 * Emails de avisos (recordatorios, alertas, vencimientos) que no salieron: cuándo se reintentan.
 *
 * Quien manda reclama la fila con compare-and-set y manda con una idempotencyKey que sale del aviso y de su
 * contenido (emailContentKey en lib/email.ts). Después:
 * - si el envío falló y se puede reintentar (Resend no contestó, sin red, 429, 5xx: `retryable`), el email queda
 *   pendiente y el próximo tick lo intenta otra vez, con la misma clave si el contenido no cambió: si el primer
 *   intento salió igual (un corte por tiempo), Resend no lo repite;
 * - si Resend lo rechazó (o la clave chocó), no se reintenta: reintentar igual no sirve;
 * - se reintenta hasta un día después del primer intento (EMAIL_RETRY_MS): Resend guarda la clave 24 h, después un
 *   reintento de uno que salió igual llegaría dos veces.
 * Con Resend sin contestar (o sin red), el resto de la tanda espera al próximo tick: cada intento esperaría el corte.
 * Con 429, espera lo que pide Resend (hasta 3 s) y sigue.
 */
import type { SendEmailResult } from './email';

/** Cuánto se sigue reintentando un email desde su primer intento. */
export const EMAIL_RETRY_MS = 24 * 3_600_000;

/** Un sendEmail que tiró (no debería: nunca tira): se trata como un error de Resend, que se puede reintentar. */
export const EMAIL_THREW: SendEmailResult = { ok: false, error: 'exception', code: 'provider', retryable: true };

/**
 * Un email pendiente, guardado en la fila del aviso (JSON): desde cuándo (el primer intento), de qué vencimiento (si
 * el aviso se movió, el pendiente ya no vale) y, si el aviso va a varias personas, a quiénes falta mandarlo.
 */
export interface EmailRetry {
  since: string;
  for?: string;
  kind?: string;
  to?: string[];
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

/** ¿Se sigue reintentando lo que falló por primera vez en `since`? */
export function withinEmailRetry(since: string | number | null | undefined, now: Date = new Date()): boolean {
  const t = typeof since === 'number' ? since : Date.parse(String(since ?? ''));
  return Number.isFinite(t) && now.getTime() - t < EMAIL_RETRY_MS;
}

/**
 * Después de un envío que falló: true si el resto de la tanda tiene que esperar al próximo tick (Resend sin contestar
 * o sin red); con el límite de Resend (429), espera lo que pide (hasta 3 s) y sigue.
 */
export async function pauseAfterEmailFailure(res: SendEmailResult): Promise<boolean> {
  if (res.code === 'timeout' || res.code === 'network') return true;
  if (res.code === 'rate_limited') await new Promise((r) => setTimeout(r, Math.min(Math.max(res.retryAfter ?? 1, 0.5), 3) * 1000));
  return false;
}

/** Un email que no se reintenta (rechazado): al log solo dónde y el nombre del error, sin direcciones ni contenido. */
export function logEmailGivenUp(where: string, res: SendEmailResult): void {
  // eslint-disable-next-line no-console
  console.warn(`[${where}] email not sent, not retried: ${res.code ?? 'error'}`);
}
