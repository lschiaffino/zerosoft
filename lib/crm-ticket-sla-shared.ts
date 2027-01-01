/**
 * CRM tickets: SLAs como los de HubSpot (Ajustes › SLAs del help desk).
 * Por prioridad, dos metas: tiempo hasta la primera respuesta y tiempo hasta
 * el cierre, contadas desde que se creó el ticket. Cada meta tiene su fecha
 * límite y un estado: en curso, vence pronto, vencida, cumplida o incumplida.
 *
 * Sin imports de servidor: la usan lib/crm-ticket-sla.ts, la ficha, la tabla
 * y el panel de Ajustes. El horario es corrido (24 h, todos los días): no hay
 * horario laboral todavía.
 */
import { CRM_TICKET_PRIORITIES, type CrmTicketPriority } from './crm-tickets-shared';

export const SLA_GOALS = ['response', 'close'] as const;
export type SlaGoal = (typeof SLA_GOALS)[number];

export const SLA_STATUSES = ['on_track', 'due_soon', 'overdue', 'met', 'missed'] as const;
export type SlaStatus = (typeof SLA_STATUSES)[number];

/** Lo que filtra el listado ("Necesitan atención"): vencidas o por vencer. */
export const SLA_FILTERS = ['overdue', 'due_soon'] as const;
export type SlaFilter = (typeof SLA_FILTERS)[number];

/** Minutos de cada meta por prioridad; null = sin esa meta. */
export type SlaTargets = { response: number | null; close: number | null };
export type SlaPolicy = Partial<Record<CrmTicketPriority, SlaTargets>>;

/** Unidades del panel de Ajustes, en minutos. */
export const SLA_UNITS = { minutes: 1, hours: 60, days: 1440 } as const;
export type SlaUnit = keyof typeof SLA_UNITS;

/** Una meta de hasta un año. */
export const SLA_MAX_MINUTES = 365 * 1440;

/** "Vence pronto": queda una cuarta parte del plazo o menos. */
export const SLA_DUE_SOON_SHARE = 0.25;

/** Fecha de la base ('YYYY-MM-DD HH:MM:SS' en UTC, o ISO) a milisegundos; NaN si no se entiende. */
export function dbTimeMs(s: string): number {
  const v = s.includes('T') ? s : s.replace(' ', 'T');
  return Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v : `${v}Z`);
}

/** Milisegundos a la forma de la base ('YYYY-MM-DD HH:MM:SS', UTC). */
export function toDbTime(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
}

export interface SlaGoalState {
  minutes: number;
  /** Fecha límite, en la forma de la base (UTC). */
  dueAt: string;
  status: SlaStatus;
}

/** El estado de una meta: desde `start`, `minutes` de plazo, hecha en `doneAt` (o no). */
export function slaGoalState(start: string, minutes: number, doneAt: string | null, nowMs: number): SlaGoalState | null {
  const startMs = dbTimeMs(start);
  if (!Number.isFinite(startMs) || !(minutes > 0)) return null;
  const dueMs = startMs + minutes * 60_000;
  const dueAt = toDbTime(dueMs);
  if (doneAt) {
    const doneMs = dbTimeMs(doneAt);
    return { minutes, dueAt, status: Number.isFinite(doneMs) && doneMs <= dueMs ? 'met' : 'missed' };
  }
  if (nowMs > dueMs) return { minutes, dueAt, status: 'overdue' };
  if (dueMs - nowMs <= minutes * 60_000 * SLA_DUE_SOON_SHARE) return { minutes, dueAt, status: 'due_soon' };
  return { minutes, dueAt, status: 'on_track' };
}

export interface TicketSlaInput {
  priority: string;
  created_at: string;
  closed_at: string | null;
  /** La primera respuesta al ticket (email o llamada saliente), si hubo. */
  first_response_at?: string | null;
}

export type TicketSla = Partial<Record<SlaGoal, SlaGoalState>>;

/**
 * Las metas de un ticket según su prioridad. Un ticket cerrado sin primera
 * respuesta la cuenta como hecha al cerrarse (como HubSpot, que la cierra con
 * el ticket).
 */
export function ticketSla(ticket: TicketSlaInput, policy: SlaPolicy, nowMs: number): TicketSla {
  const targets = policy[ticket.priority as CrmTicketPriority];
  if (!targets) return {};
  const out: TicketSla = {};
  if (targets.response) {
    const s = slaGoalState(ticket.created_at, targets.response, ticket.first_response_at ?? ticket.closed_at ?? null, nowMs);
    if (s) out.response = s;
  }
  if (targets.close) {
    const s = slaGoalState(ticket.created_at, targets.close, ticket.closed_at, nowMs);
    if (s) out.close = s;
  }
  return out;
}

/** El estado que resume el ticket (el peor de los que siguen abiertos, o el de la meta de cierre). */
export function worstSlaStatus(sla: TicketSla): SlaStatus | null {
  const order: SlaStatus[] = ['overdue', 'due_soon', 'missed', 'on_track', 'met'];
  const all = SLA_GOALS.map((g) => sla[g]?.status).filter((s): s is SlaStatus => !!s);
  return order.find((s) => all.includes(s)) ?? null;
}

function cleanMinutes(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(Math.round(n), SLA_MAX_MINUTES);
}

/** La política que llega del panel: solo prioridades conocidas y minutos enteros entre 1 y un año. */
export function sanitizeSlaPolicy(input: unknown): SlaPolicy {
  const out: SlaPolicy = {};
  if (!input || typeof input !== 'object') return out;
  for (const p of CRM_TICKET_PRIORITIES) {
    const raw = (input as Record<string, unknown>)[p];
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const targets = { response: cleanMinutes(r.response), close: cleanMinutes(r.close) };
    if (targets.response || targets.close) out[p] = targets;
  }
  return out;
}

/** Minutos a la unidad más grande que los divide justo (para mostrar 2 días en vez de 2880 minutos). */
export function splitMinutes(minutes: number): { value: number; unit: SlaUnit } {
  if (minutes % SLA_UNITS.days === 0) return { value: minutes / SLA_UNITS.days, unit: 'days' };
  if (minutes % SLA_UNITS.hours === 0) return { value: minutes / SLA_UNITS.hours, unit: 'hours' };
  return { value: minutes, unit: 'minutes' };
}

export function hasSlaPolicy(policy: SlaPolicy): boolean {
  return CRM_TICKET_PRIORITIES.some((p) => policy[p]?.response || policy[p]?.close);
}
