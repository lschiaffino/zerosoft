/** Recordatorios automáticos (lib/inbox/auto-remind.ts): las opciones de Ajustes, en días. 0 = apagado. Puro: lo usa el cliente. */
export const AUTO_REMIND_DAYS = [0, 1, 2, 3, 7] as const;

/** Lo que llega del cliente → días válidos, o null si no es una de las opciones. */
export function cleanAutoRemindDays(raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() ? Number(raw) : NaN;
  return (AUTO_REMIND_DAYS as readonly number[]).includes(n) ? n : null;
}
