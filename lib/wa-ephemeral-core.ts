/**
 * Mensajes temporales de WhatsApp: las cuentas puras (sin base), para el servidor y la pantalla. El resto está en
 * lib/wa-ephemeral.ts.
 */

/** Las duraciones de WhatsApp: apagado, 24 horas, 7 días y 90 días (en segundos). */
export const EPHEMERAL_CHOICES = [0, 86_400, 604_800, 7_776_000] as const;

/** La más cercana de las de WhatsApp (una duración puesta con otra app se muestra como la más parecida). */
export function nearestEphemeral(seconds: number): number {
  const s = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  return EPHEMERAL_CHOICES.reduce<number>((a, b) => (Math.abs(b - s) < Math.abs(a - s) ? b : a), 0);
}

/** Una duración que manda WhatsApp (segundos, hasta un año); 0 si no es válida. */
export function cleanExpiration(raw: unknown): number {
  const n = Math.round(Number(raw));
  return Number.isFinite(n) && n > 0 && n <= 366 * 86_400 ? n : 0;
}

/** Cuándo desaparece un mensaje mandado `at` con `seconds` de temporizador; undefined si no desaparece. */
export function expiryAt(at: string | undefined, seconds: number | null | undefined): string | undefined {
  const s = cleanExpiration(seconds);
  if (!s) return undefined;
  const t = at ? Date.parse(at) : Date.now();
  return new Date((Number.isFinite(t) ? t : Date.now()) + s * 1000).toISOString();
}

/** ¿Ya venció? (un mensaje viejo del historial que no hay que guardar). */
export function isExpired(expiresAt: string | undefined, now = Date.now()): boolean {
  return !!expiresAt && Date.parse(expiresAt) <= now;
}

/** El temporizador guardado en la info de un chat de Inbox (JSON de inbox_threads.info). */
export function inboxThreadEphemeral(info: string | null | undefined): number {
  if (!info) return 0;
  try {
    return cleanExpiration((JSON.parse(info) as { ephemeral?: unknown }).ephemeral);
  } catch {
    return 0;
  }
}
