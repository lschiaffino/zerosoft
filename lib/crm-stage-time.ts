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
 * Días enteros en la etapa desde `enteredAt` ('YYYY-MM-DD HH:MM:SS' UTC o ISO).
 * null sin fecha o si el deal está cerrado (ganado o perdido: no está "parado").
 */
export function stageDays(enteredAt: string | null | undefined, opts: { closed?: boolean; nowMs?: number } = {}): number | null {
  if (opts.closed) return null;
  const at = dbTimestamp(enteredAt);
  if (!at) return null;
  return Math.max(0, Math.floor(((opts.nowMs ?? Date.now()) - at) / DAY_MS));
}
