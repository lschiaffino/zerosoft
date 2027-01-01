/**
 * CRM — lo de las listas que también usa el cliente (sin base de datos).
 *
 * Una lista es de contactos, empresas, deals, tickets, leads o de un objeto
 * propio, como los segmentos de HubSpot. El objeto se elige al crearla y no
 * cambia después. Una lista de un objeto propio guarda `obj:<id del objeto>`
 * en crm_lists.entity (la misma clave que los campos propios del objeto) y
 * cuenta como objeto `records`.
 */

export const LIST_ENTITIES = ['contacts', 'companies', 'deals', 'tickets', 'leads', 'records'] as const;
export type ListEntity = (typeof LIST_ENTITIES)[number];

/** Los objetos de fábrica: el valor de crm_lists.entity es el mismo nombre. */
export type BuiltinListEntity = Exclude<ListEntity, 'records'>;
export const BUILTIN_LIST_ENTITIES = LIST_ENTITIES.filter((e): e is BuiltinListEntity => e !== 'records');

/** Lo que guarda crm_lists.entity para un objeto propio. */
export type ObjectListKey = `obj:${string}`;

/** Lo que guarda crm_lists.entity: un objeto de fábrica o `obj:<id>`. */
export type ListKey = BuiltinListEntity | ObjectListKey;

/** Un objeto propio que se puede elegir al crear una lista: su clave (`obj:<id>`) y su nombre en plural. */
export interface ListObjectChoice {
  key: ObjectListKey;
  label: string;
}

const OBJECT_KEY = /^obj:[A-Za-z0-9-]{1,64}$/;

/** ¿Es la clave de un objeto propio (`obj:<id>`)? Puro. */
export function isObjectListKey(key: string): key is ObjectListKey {
  return OBJECT_KEY.test(key);
}

/** Los objetos cuyas listas también miran los workflows (criterios y esperas). */
export type CoreListEntity = Extract<ListEntity, 'contacts' | 'companies' | 'deals'>;

/** El objeto de una fila de crm_lists (cualquier valor raro cuenta como contactos, como antes). */
export function listEntityOf(list: { entity: string }): ListEntity {
  if (isObjectListKey(list.entity)) return 'records';
  return (BUILTIN_LIST_ENTITIES as readonly string[]).includes(list.entity) ? (list.entity as ListEntity) : 'contacts';
}

/** La clave del objeto de una lista: `obj:<id>` en las de objetos propios, el objeto de fábrica en las demás. Puro. */
export function listKeyOf(list: { entity: string }): ListKey {
  return isObjectListKey(list.entity) ? list.entity : (listEntityOf(list) as BuiltinListEntity);
}

/** El objeto propio de una lista (null en las de contactos, empresas, deals, tickets o leads). Puro. */
export function listObjectIdOf(list: { entity: string }): string | null {
  return isObjectListKey(list.entity) ? list.entity.slice(4) : null;
}

/** ¿Es una lista de contactos, empresas o deals (las que miran los workflows)? */
export function isCoreListEntity(entity: ListEntity): entity is CoreListEntity {
  return entity === 'contacts' || entity === 'companies' || entity === 'deals';
}
