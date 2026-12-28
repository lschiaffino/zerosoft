import type { PropField } from './PropertiesPanel';
import { CRM_TICKET_PRIORITIES, CRM_TICKET_SOURCES } from '@/lib/crm-tickets-shared';

/** Lo que las propiedades de un ticket necesitan de la fila. */
export interface TicketForProps {
  id: string;
  name: string;
  description: string;
  stage_id: string;
  pipeline_id?: string | null;
  priority: string;
  source: string;
  owner_id: string | null;
  user_id?: string;
  created_at: string;
  closed_at: string | null;
}

type T = (key: string) => string;

/** Instante UTC de la base ('YYYY-MM-DD HH:MM:SS') en fecha y hora legibles. */
export function formatInstant(value: string | null, locale: string, timeZone?: string): string {
  if (!value) return '';
  const d = new Date(`${value.replace(' ', 'T')}${/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? '' : 'Z'}`);
  if (Number.isNaN(d.getTime())) return value;
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(d);
  } catch {
    return d.toISOString();
  }
}

/**
 * Propiedades de fábrica de un ticket, editables en línea (PATCH
 * /api/crm/tickets/<id>): las mismas en la ficha y en la vista previa.
 * Sin propietario es el dueño del workspace (como en el resto del CRM).
 */
export function ticketPropFields(
  ticket: TicketForProps,
  {
    t,
    pipelines = [],
    stages,
    owners,
    workspaceId,
    locale,
    timeZone,
  }: {
    t: T;
    /** Con más de uno, el pipeline es una propiedad más (cambiarlo lleva el ticket a la primera etapa abierta del otro). */
    pipelines?: Array<{ value: string; label: string }>;
    /** Las etapas del pipeline del ticket. */
    stages: Array<{ value: string; label: string }>;
    owners: Array<{ value: string; label: string }>; workspaceId?: string; locale: string; timeZone?: string },
): PropField[] {
  return [
    { key: 'name', label: t('tickets.form.name'), type: 'text', value: ticket.name },
    { key: 'description', label: t('tickets.form.description'), type: 'textarea', value: ticket.description },
    ...(pipelines.length > 1 && ticket.pipeline_id
      ? [{ key: 'pipelineId', label: t('tickets.form.pipeline'), type: 'select' as const, value: ticket.pipeline_id, options: pipelines }]
      : []),
    ...(stages.length ? [{ key: 'stageId', label: t('tickets.form.stage'), type: 'select' as const, value: ticket.stage_id, options: stages }] : []),
    {
      key: 'priority',
      label: t('tickets.form.priority'),
      type: 'select',
      value: ticket.priority,
      options: [{ value: '', label: '—' }, ...CRM_TICKET_PRIORITIES.map((p) => ({ value: p, label: t(`tickets.priority.${p}`) }))],
    },
    {
      key: 'source',
      label: t('tickets.form.source'),
      type: 'select',
      value: ticket.source,
      options: [{ value: '', label: '—' }, ...CRM_TICKET_SOURCES.map((s) => ({ value: s, label: t(`tickets.source.${s}`) }))],
    },
    ...(owners.length
      ? [{ key: 'ownerId', label: t('tickets.form.owner'), type: 'select' as const, value: ticket.owner_id ?? workspaceId ?? ticket.user_id ?? '', options: owners }]
      : []),
    { key: 'createdAt', label: t('tickets.columns.created'), type: 'datetime', value: ticket.created_at, display: formatInstant(ticket.created_at, locale, timeZone), readOnly: true },
    {
      key: 'closedAt',
      label: t('tickets.columns.closed'),
      type: 'datetime',
      value: ticket.closed_at ?? '',
      display: formatInstant(ticket.closed_at, locale, timeZone) || '—',
      readOnly: true,
    },
    // Record ID (como HubSpot): solo lectura.
    { key: 'recordId', label: t('recordId.label'), type: 'text', value: ticket.id, readOnly: true },
  ];
}
