/**
 * Cerrar un deal como en HubSpot: qué pasa con la fecha de cierre (close date)
 * cuando el deal entra a una etapa de ganado o perdido, y con qué fecha queda
 * cerrado un deal que se crea directamente en una de esas etapas.
 *
 * HubSpot: "When a deal moves into a closed-won or a closed-lost deal stage,
 * the close date is set to today's date". Pasar de ganado a perdido (o al
 * revés) también la actualiza; moverse entre dos etapas del mismo tipo, no;
 * reabrir el deal no la borra. Se puede apagar por pipeline.
 *
 * Sin base de datos: lo usan lib/crm.ts (createDeal y moveDeal) y sus tests.
 */

export type StageKind = 'open' | 'won' | 'lost';

export function stageKind(stage: { is_won?: number | boolean | null; is_lost?: number | boolean | null } | null | undefined): StageKind {
  if (stage?.is_won) return 'won';
  if (stage?.is_lost) return 'lost';
  return 'open';
}

/** Hoy (YYYY-MM-DD) en una zona horaria; con una zona que no existe, en UTC. */
export function todayIn(timeZone: string, at: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    const ymd = `${get('year')}-${get('month')}-${get('day')}`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  } catch {
    /* zona inválida: UTC */
  }
  return at.toISOString().slice(0, 10);
}

/**
 * La fecha de cierre que le queda a un deal al cambiar de etapa, o undefined
 * si no cambia.
 *
 * - `auto` apagado (ajuste del pipeline) o `explicit` (quien mueve escribió la
 *   fecha en ese mismo movimiento): no se toca.
 * - A ganado o perdido desde una etapa abierta, o de ganado a perdido y al
 *   revés: hoy.
 * - Entre dos etapas del mismo tipo, o al reabrir: no se toca.
 */
export function closeDateAfterMove(input: { from: StageKind; to: StageKind; today: string; auto: boolean; explicit?: boolean }): string | undefined {
  if (!input.auto || input.explicit) return undefined;
  if (input.to === 'open' || input.from === input.to) return undefined;
  return input.today;
}

/**
 * Un deal que nace en una etapa de ganado o perdido nace cerrado. Devuelve
 * cuándo (formato de la base, UTC) y con qué fecha de cierre.
 *
 * - Con una fecha de cierre escrita que no está en el futuro, cuenta como
 *   cerrado ese día (un deal ganado el mes pasado y cargado hoy va en los
 *   números del mes pasado, igual que en el import).
 * - Sin fecha (o con una futura), cuenta como cerrado ahora; si no había
 *   fecha y el pipeline la pone sola, queda la de hoy.
 */
export function closedOnCreate(input: { kind: StageKind; closeDate: string | null | undefined; today: string; now: string; auto: boolean }): {
  closedAt: string | null;
  closeDate: string | null;
} {
  const given = input.closeDate && /^\d{4}-\d{2}-\d{2}/.test(input.closeDate) ? input.closeDate.slice(0, 10) : null;
  if (input.kind === 'open') return { closedAt: null, closeDate: input.closeDate ?? null };
  if (given && given <= input.today) return { closedAt: `${given} 00:00:00`, closeDate: input.closeDate ?? null };
  return { closedAt: input.now, closeDate: input.closeDate ?? (input.auto ? input.today : null) };
}

/** El ajuste del pipeline: prendido salvo que se haya apagado (0). Una columna que todavía no existe cuenta como prendido. */
export function closeDateAutoOf(pipeline: { close_date_auto?: number | null } | null | undefined): boolean {
  return pipeline?.close_date_auto !== 0;
}

/**
 * Fecha de cierre que propone el alta de un deal, como HubSpot: el último día
 * del mes de `today` (YYYY-MM-DD) para un deal abierto, y hoy para uno que se
 * crea ganado o perdido (así cuenta como cerrado hoy, no en el futuro). Puro.
 */
export function defaultCloseDate(kind: StageKind, today: string): string {
  if (kind !== 'open' || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return today;
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  // Día 0 del mes siguiente = último día de este mes (en UTC, sin corrimientos por zona).
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${today.slice(0, 7)}-${String(last).padStart(2, '0')}`;
}

/** Hoy (YYYY-MM-DD) en el reloj y la zona de quien mira (el navegador). */
export function localToday(at: Date = new Date()): string {
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
}
