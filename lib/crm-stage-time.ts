/**
 * Tiempo en la etapa actual de un deal ("Time in current stage" de HubSpot),
 * contado mientras el deal sigue ahí: la tarjeta del board y la columna de la
 * tabla. Sale de crm_deal_stage_history (lib/crm-stage-history.ts).
 *
 * Módulo puro: el SQL lo usan las consultas del server y la cuenta de días,
 * la page y el cliente.
 */
import { dbTimestamp } from './crm-rotting';

const DAY_MS = 86_400_000;

/**
 * Cuándo entró el deal (alias `alias`) a la etapa en la que está. Solo la fila
 * abierta de esa misma etapa: si la abierta es de otra (una restauración de la
 * papelera, un camino viejo que no anotó el paso), sale NULL y no se muestra
 * nada antes que un número equivocado. Lo cubre idx_crm_stage_history_deal.
 */
export function stageEnteredSql(alias: string): string {
  return `(SELECT MAX(h.entered_at) FROM crm_deal_stage_history h
     WHERE h.deal_id = ${alias}.id AND h.stage_id = ${alias}.stage_id AND h.exited_at IS NULL)`;
}

/**
 * Órdenes de la tabla de deals por tiempo en la etapa: `time_in_stage` pone
 * primero al que lleva más tiempo parado; `time_in_stage_asc`, al más nuevo.
 * Los cerrados y los que no tienen fecha van al final en los dos.
 */
export const TIME_IN_STAGE_SORTS = ['time_in_stage', 'time_in_stage_asc'] as const;
export type TimeInStageSort = (typeof TIME_IN_STAGE_SORTS)[number];

/** ORDER BY de esos dos órdenes sobre el alias `alias` (los mismos días que stageDays). */
export function timeInStageOrderSql(alias: string, longestFirst: boolean): string {
  const entered = stageEnteredSql(alias);
  return `(${alias}.closed_at IS NOT NULL OR ${entered} IS NULL), ${entered} ${longestFirst ? 'ASC' : 'DESC'}, ${alias}.id`;
}

/**
 * Días enteros en la etapa en SQL, la misma cuenta que stageDays: NULL si el
 * deal está cerrado o no tiene fecha (el filtro "más de N días" no los trae).
 */
export function timeInStageDaysSql(alias: string): string {
  return `(CASE WHEN ${alias}.closed_at IS NULL THEN MAX(0, CAST(julianday('now') - julianday(${stageEnteredSql(alias)}) AS INTEGER)) END)`;
}

/**
 * Días enteros en la etapa desde `enteredAt` ('YYYY-MM-DD HH:MM:SS' UTC o ISO).
 * null sin fecha o si el deal está cerrado (ganado o perdido: no está "parado").
 */
export function stageDays(enteredAt: string | null | undefined, opts: { closed?: boolean; nowMs?: number } = {}): number | null {
  if (opts.closed) return null;
  const at = dbTimestamp(enteredAt);
  if (!at) return null;
  return Math.max(0, Math.floor(((opts.nowMs ?? Date.now()) - at) / DAY_MS));
}
