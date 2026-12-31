/** Board: vencimiento del link público de solo lectura. Lógica pura. */

/** Días que se ofrecen. Sin vencimiento es `null`. */
export const SHARE_EXPIRY_DAYS = [1, 7, 30] as const;
export type ShareExpiryDays = (typeof SHARE_EXPIRY_DAYS)[number];

export function isShareExpiryDays(v: unknown): v is ShareExpiryDays {
  return typeof v === 'number' && (SHARE_EXPIRY_DAYS as readonly number[]).includes(v);
}

/** Fecha (ISO) en que vence un link creado ahora; null si no vence. */
export function shareExpiresAt(days: number | null | undefined, now: number = Date.now()): string | null {
  if (days == null || !isShareExpiryDays(days)) return null;
  return new Date(now + days * 86_400_000).toISOString();
}

/** ¿Ya venció? Sin fecha (o una fecha ilegible) el link no vence. */
export function isShareExpired(expiresAt: string | null | undefined, now: number = Date.now()): boolean {
  if (!expiresAt) return false;
  const t = Date.parse(expiresAt);
  return Number.isFinite(t) && t <= now;
}

/**
 * Valor del selector para un vencimiento guardado: el plazo más cercano de los que se ofrecen que cubra lo que
 * falta, o "never" sin fecha. Un link vencido da '' (ninguna opción), para que elegir cualquiera, "never"
 * incluido, sea un cambio real y dispare el onChange.
 */
export function shareExpiryChoice(expiresAt: string | null | undefined, now: number = Date.now()): string {
  if (!expiresAt) return 'never';
  const left = Date.parse(expiresAt) - now;
  if (!Number.isFinite(left) || left <= 0) return '';
  const days = left / 86_400_000;
  return String(SHARE_EXPIRY_DAYS.find((d) => days <= d) ?? SHARE_EXPIRY_DAYS[SHARE_EXPIRY_DAYS.length - 1]);
}
