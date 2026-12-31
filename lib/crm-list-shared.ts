/**
 * CRM — lo de las listas que también usa el cliente (sin base de datos).
 *
 * Una lista es de contactos, empresas, deals, tickets o leads, como los
 * segmentos de HubSpot. El objeto se elige al crearla y no cambia después.
 */

export const LIST_ENTITIES = ['contacts', 'companies', 'deals', 'tickets', 'leads'] as const;
export type ListEntity = (typeof LIST_ENTITIES)[number];

/** Los objetos cuyas listas también miran los workflows (criterios y esperas). */
export type CoreListEntity = Extract<ListEntity, 'contacts' | 'companies' | 'deals'>;

/** El objeto de una fila de crm_lists (cualquier valor raro cuenta como contactos, como antes). */
export function listEntityOf(list: { entity: string }): ListEntity {
  return (LIST_ENTITIES as readonly string[]).includes(list.entity) ? (list.entity as ListEntity) : 'contacts';
}

/** ¿Es una lista de contactos, empresas o deals (las que miran los workflows)? */
export function isCoreListEntity(entity: ListEntity): entity is CoreListEntity {
  return entity === 'contacts' || entity === 'companies' || entity === 'deals';
}
