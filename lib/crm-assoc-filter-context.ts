/**
 * CRM: lo que necesitan los listados de contactos, empresas y deals para
 * filtrar por sus asociados más allá de las propiedades de fábrica: las
 * propiedades propias que quien mira ve en cada objeto asociado (el panel las
 * ofrece y el compilador las acepta, FilterEnv.assocCustomTypes), las etapas
 * de leads y los pipelines de tickets con sus etapas. Server-only.
 */
import { filterTypeFor } from './crm-custom-fields';
import { FIELD_ENTITY, fieldAccessFor, type FieldViewer } from './crm-field-perms';
import { ASSOC_KINDS_OF, type AssocFilterKind, type FilterFieldType } from './crm-filter-model';
import { listLeadStages } from './crm-leads';
import { listTicketPipelines } from './crm-tickets';
import type { CrmCustomFieldRow } from './db';

export interface AssocFilterContext {
  customDefs: Partial<Record<AssocFilterKind, CrmCustomFieldRow[]>>;
  customTypes: Record<string, Record<string, FilterFieldType>>;
  leadStages: Array<{ value: string; label: string }>;
  /** Pipelines de tickets con sus etapas (vacío si el workspace nunca abrió Tickets). */
  ticketPipelines: Array<{ id: string; name: string; stages: Array<{ id: string; name: string }> }>;
}

export async function assocFilterContext(
  viewer: FieldViewer,
  workspaceId: string,
  entity: 'contacts' | 'companies' | 'deals',
): Promise<AssocFilterContext> {
  const kinds = ASSOC_KINDS_OF[entity];
  const [access, stages, ticketPipelines] = await Promise.all([
    Promise.all(kinds.map((kind) => fieldAccessFor(viewer, FIELD_ENTITY[kind]))),
    kinds.includes('lead') ? listLeadStages(workspaceId) : Promise.resolve([]),
    kinds.includes('ticket') ? listTicketPipelines(workspaceId) : Promise.resolve([]),
  ]);
  const customDefs: AssocFilterContext['customDefs'] = {};
  const customTypes: AssocFilterContext['customTypes'] = {};
  kinds.forEach((kind, i) => {
    customDefs[kind] = access[i].visible;
    customTypes[kind] = Object.fromEntries(access[i].visible.map((d) => [d.name, filterTypeFor(d.type)]));
  });
  return {
    customDefs,
    customTypes,
    leadStages: stages.map((s) => ({ value: s.id, label: s.name })),
    ticketPipelines: ticketPipelines.map((p) => ({ id: p.id, name: p.name, stages: p.stages.map((s) => ({ id: s.id, name: s.name })) })),
  };
}
