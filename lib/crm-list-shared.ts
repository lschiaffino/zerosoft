/**
 * CRM — lo de las listas que también usa el cliente (sin base de datos).
 *
 * Una lista es de contactos, de empresas o de deals, como los segmentos de
 * HubSpot. El objeto se elige al crearla y no cambia después.
 */

export const LIST_ENTITIES = ['contacts', 'companies', 'deals'] as const;
export type ListEntity = (typeof LIST_ENTITIES)[number];

/** El objeto de una fila de crm_lists (cualquier valor raro cuenta como contactos, como antes). */
export function listEntityOf(list: { entity: string }): ListEntity {
  return list.entity === 'companies' || list.entity === 'deals' ? list.entity : 'contacts';
}
