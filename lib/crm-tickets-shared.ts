/**
 * CRM tickets: constantes que usan el servidor (lib/crm-tickets.ts), los
 * esquemas y la UI. Sin imports de servidor.
 */

/** Tipo de etapa del pipeline de tickets: abierta o cerrada (como el estado de HubSpot). */
export const TICKET_STAGE_KINDS = ['open', 'closed'] as const;
export type TicketStageKind = (typeof TICKET_STAGE_KINDS)[number];

/** Prioridades de HubSpot (fijas). '' = sin prioridad. */
export const CRM_TICKET_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export type CrmTicketPriority = (typeof CRM_TICKET_PRIORITIES)[number];

/** Fuentes de HubSpot (por dónde llegó el pedido). '' = sin fuente. */
export const CRM_TICKET_SOURCES = ['email', 'chat', 'phone', 'form', 'other'] as const;
export type CrmTicketSource = (typeof CRM_TICKET_SOURCES)[number];

/** Órdenes del listado de tickets (el primero es el de siempre). */
export const TICKET_SORTS = ['newest', 'oldest', 'name', 'last_activity', 'priority'] as const;

/** Etapas con las que arranca un workspace (las de HubSpot). */
export const DEFAULT_TICKET_STAGES: ReadonlyArray<{ key: string; kind: TicketStageKind }> = [
  { key: 'new', kind: 'open' },
  { key: 'waiting_contact', kind: 'open' },
  { key: 'waiting_us', kind: 'open' },
  { key: 'closed', kind: 'closed' },
];
