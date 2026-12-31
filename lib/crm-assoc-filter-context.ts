/**
 * CRM: lo que necesitan los listados de contactos, empresas, deals, tickets y leads para
 * filtrar por sus asociados más allá de las propiedades de fábrica: las
 * propiedades propias que quien mira ve en cada objeto asociado (el panel las
 * ofrece y el compilador las acepta, FilterEnv.assocCustomTypes), las etapas
 * de leads, los pipelines de tickets con sus etapas y los objetos propios del
 * workspace (sus registros asociados, `assoc.obj:<id>.*`). Server-only.
 */
import { filterTypeFor } from './crm-custom-fields';
import { FIELD_ENTITY, fieldAccessFor, type FieldViewer } from './crm-field-perms';
import { ASSOC_KINDS_OF, RECORD_ASSOC_KINDS, type AssocFilterKind, type FilterFieldType } from './crm-filter-model';
import { listLeadStages } from './crm-leads';
import { assocLabelOptions, listAssociationLabels, objectLabelPair } from './crm-assoc-labels';
import { listObjects, objectEntity } from './crm-objects';
import { listTicketPipelines } from './crm-tickets';
import type { CrmCustomFieldRow } from './db';

export interface AssocFilterContext {
  customDefs: Partial<Record<AssocFilterKind, CrmCustomFieldRow[]>>;
  customTypes: Record<string, Record<string, FilterFieldType>>;
  leadStages: Array<{ value: string; label: string }>;
  /** Pipelines de tickets con sus etapas (vacío si el workspace nunca abrió Tickets). */
  ticketPipelines: Array<{ id: string; name: string; stages: Array<{ id: string; name: string }> }>;
  /** Objetos propios del workspace, con las propiedades propias que quien mira ve en cada uno y su juego de etiquetas de asociación. */
  objects: Array<{
    id: string;
    singular: string;
    plural: string;
    primaryLabel: string;
    customDefs: CrmCustomFieldRow[];
    labels: Array<{ value: string; label: string }>;
  }>;
}

export async function assocFilterContext(
  viewer: FieldViewer,
  workspaceId: string,
  /** `records`: el listado de un objeto propio, que filtra por los cinco objetos de fábrica. */
  entity: keyof typeof ASSOC_KINDS_OF | 'records',
): Promise<AssocFilterContext> {
  const kinds = entity === 'records' ? RECORD_ASSOC_KINDS : ASSOC_KINDS_OF[entity];
  const [access, stages, ticketPipelines, objects, labelRows] = await Promise.all([
    Promise.all(kinds.map((kind) => fieldAccessFor(viewer, FIELD_ENTITY[kind]))),
    kinds.includes('lead') ? listLeadStages(workspaceId) : Promise.resolve([]),
    kinds.includes('ticket') ? listTicketPipelines(workspaceId) : Promise.resolve([]),
    listObjects(workspaceId).then((rows) =>
      Promise.all(rows.map(async (o) => ({ o, visible: (await fieldAccessFor(viewer, objectEntity(o.id))).visible }))),
    ),
    listAssociationLabels(workspaceId),
  ]);
  const customDefs: AssocFilterContext['customDefs'] = {};
  const customTypes: AssocFilterContext['customTypes'] = {};
  kinds.forEach((kind, i) => {
    customDefs[kind] = access[i].visible;
    customTypes[kind] = Object.fromEntries(access[i].visible.map((d) => [d.name, filterTypeFor(d.type)]));
  });
  for (const { o, visible } of objects) customTypes[objectEntity(o.id)] = Object.fromEntries(visible.map((d) => [d.name, filterTypeFor(d.type)]));
  return {
    customDefs,
    customTypes,
    leadStages: stages.map((s) => ({ value: s.id, label: s.name })),
    ticketPipelines: ticketPipelines.map((p) => ({ id: p.id, name: p.name, stages: p.stages.map((s) => ({ id: s.id, name: s.name })) })),
    objects: objects.map(({ o, visible }) => ({
      id: o.id,
      singular: o.singular,
      plural: o.plural,
      primaryLabel: o.primary_label,
      customDefs: visible,
      labels: assocLabelOptions(objectLabelPair(o.id), labelRows, () => ''),
    })),
  };
}
