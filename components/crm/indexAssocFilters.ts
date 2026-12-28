/**
 * Las propiedades de los registros asociados para el panel de filtros
 * avanzados de los listados de tickets y leads (server): su contacto, su
 * empresa y su deal (con las propiedades propias que quien mira ve en cada
 * uno) y los registros de cada objeto propio. Las mismas piezas que usan
 * contactos, empresas y deals (associatedFilterSets, objectAssocFilterFields).
 */
import { listIndustries, listPipelinesWithStages } from '@/lib/crm';
import { assocFilterContext } from '@/lib/crm-assoc-filter-context';
import { sessionFieldViewer } from '@/lib/crm-field-perms';
import { ASSOC_KINDS_OF, type FilterFieldType } from '@/lib/crm-filter-model';
import type { OptionHelpers } from '@/lib/crm-property-options-shared';
import type { OwnerScope } from '@/lib/crm-visibility';
import type { TeamRole } from '@/lib/teams';
import { associatedFilterSets, objectAssocFilterFields, objectAssocSources, type AdvFilterField, type AdvFilterOption } from './advancedFilterFields';

export async function indexAssocFilters(opts: {
  user: { id: string; role: TeamRole; actingUser?: { id: string } | null };
  entity: 'tickets' | 'leads';
  t: (key: string, values?: Record<string, string>) => string;
  owners: AdvFilterOption[];
  options: OptionHelpers;
  scope: OwnerScope | undefined;
}): Promise<{ fields: AdvFilterField[]; assocCustomTypes: Record<string, Record<string, FilterFieldType>> }> {
  const { user, entity, t, owners, options, scope } = opts;
  const [ctx, industries, pipelines] = await Promise.all([
    assocFilterContext(sessionFieldViewer(user), user.id, entity),
    listIndustries(user.id, scope),
    listPipelinesWithStages(user.id, scope),
  ]);
  const fields = [
    ...associatedFilterSets((k) => t(k), [...ASSOC_KINDS_OF[entity]], {
      owners,
      lifecycles: options.all('lifecycle'),
      leadStatuses: options.all('leadStatus'),
      sources: options.all('source'),
      priorities: options.all('priority'),
      industries: industries.map((ind) => ({ value: ind, label: ind })),
      pipelines: pipelines.map((p) => ({ id: p.id, name: p.name, stages: p.stages.map((s) => ({ id: s.id, name: s.name })) })),
      customDefs: ctx.customDefs,
    }),
    ...objectAssocFilterFields((k) => t(k), objectAssocSources(ctx.objects, (k, v) => t(k, v)), owners),
  ];
  return { fields, assocCustomTypes: ctx.customTypes };
}
