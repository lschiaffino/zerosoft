import type { DrillObject, DrillRow } from '@/lib/crm-dashboard-library';
import type { LabelEntity } from '@/lib/crm-property-labels-shared';

const ENTITY: Partial<Record<DrillObject, LabelEntity>> = { deal: 'deals', contact: 'contacts', company: 'companies' };

/**
 * La propiedad renombrable que muestra la columna "estado" del detalle de un
 * dashboard: la del objeto que se ve y lo que traen sus filas (una etapa, un
 * lifecycle o un origen). null si no es una propiedad renombrable (tipo de
 * actividad), así la columna sigue con su texto de siempre.
 */
export function drillStatusProperty(object: DrillObject | undefined, statusKind: DrillRow['statusKind'] | undefined): [LabelEntity, string] | null {
  const entity = object ? ENTITY[object] : undefined;
  if (!entity) return null;
  if (statusKind === 'stage') return entity === 'deals' ? ['deals', 'stageId'] : null;
  if (statusKind === 'lifecycle') return entity === 'deals' ? null : [entity, 'lifecycleStage'];
  if (statusKind === 'source') return entity === 'companies' ? null : [entity, 'source'];
  return null;
}

/** El objeto del detalle como entidad de los nombres propios (null para actividades). */
export function drillEntity(object: DrillObject | undefined): LabelEntity | null {
  return (object && ENTITY[object]) || null;
}
