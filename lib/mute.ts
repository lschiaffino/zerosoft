/**
 * Silenciar un chat por un rato, como WhatsApp: 8 horas, 1 semana o siempre.
 * Lo usan Lines (`groups_chats.muted_until`) e Inbox (`inbox_threads.muted_until`):
 * "siempre" es la misma fecha lejana en las dos, así ninguna muestra "hasta 2029".
 */

export type MuteChoice = '8h' | 'week' | 'always';

export const MUTE_CHOICES: readonly MuteChoice[] = ['8h', 'week', 'always'];

/** "Siempre": la fecha que ya usaba Lines para el silencio sin fin. */
export const MUTE_ALWAYS = '9999-12-31T00:00:00.000Z';

const HOUR = 3_600_000;

/** Hasta cuándo queda silenciado si se elige `choice` ahora. */
export function muteUntil(choice: MuteChoice, now: number = Date.now()): string {
  if (choice === 'always') return MUTE_ALWAYS;
  return new Date(now + (choice === '8h' ? 8 : 7 * 24) * HOUR).toISOString();
}

/** Silenciado sin fecha de vuelta (más de 50 años adelante cuenta como "siempre"). */
export function isMutedForever(until: string | null | undefined): boolean {
  if (!until) return false;
  const t = Date.parse(until);
  return Number.isFinite(t) && t > Date.now() + 50 * 365 * 24 * HOUR;
}

/**
 * Un `mutedUntil` que llega de la API: "siempre", o una fecha en el futuro de
 * hasta un año (lo más largo que ofrece WhatsApp, fuera de siempre, es 1 semana).
 * null si no sirve.
 */
export function parseMuteUntil(raw: unknown, now: number = Date.now()): string | null {
  if (raw === MUTE_ALWAYS) return MUTE_ALWAYS;
  if (typeof raw !== 'string') return null;
  const t = Date.parse(raw);
  if (!Number.isFinite(t) || t <= now + 30_000 || t > now + 366 * 24 * HOUR) return null;
  return new Date(t).toISOString();
}
