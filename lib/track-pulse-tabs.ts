/**
 * Pestañas de Track › Updates (Pulse de Linear). Aparte de lib/track-pulse,
 * que lee la base: esto lo usa también el cliente.
 */
export type PulseTab = 'for_me' | 'popular' | 'all';

export const PULSE_TABS: readonly PulseTab[] = ['for_me', 'popular', 'all'];

/** La pestaña de la URL; cualquier otra cosa es "Para mí". */
export function parsePulseTab(raw: string | null | undefined): PulseTab {
  return raw === 'all' || raw === 'popular' ? raw : 'for_me';
}
