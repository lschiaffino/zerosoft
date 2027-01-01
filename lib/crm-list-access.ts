/**
 * CRM — listas (de contactos, empresas, deals, tickets, leads u objetos propios) según quién mira. Server-only
 * salvo las funciones puras de arriba.
 *
 * Una lista dinámica cuyo filtro usa un campo propio de su objeto que la
 * persona tiene oculto no se le muestra: ni en el índice, ni su detalle, ni
 * su nombre en los selects, ni se puede editar, borrar o usar en un agente.
 * Si la viera, saber qué contactos entran y cuáles salen (o cuántos son)
 * delataría el valor del campo. Owner y admins ven todas. El resto de las
 * listas se muestran con los registros que la persona ve (crm-visibility) y
 * sin campos ocultos.
 */
import { getDb, type Db } from './db';
import { getList, listEntityOf, listFilterRules, listKeyOf, listLists, parseListFilter, type ListDetail, type ListEntity, type ListFilterJson, type ListKey, type ListWithCount } from './crm';
import { hiddenFieldsFor, isUnrestricted, scoreSqlRules, type FieldViewer, type HiddenFieldSet } from './crm-field-perms';
import type { OwnerScope } from './crm-visibility';

const CUSTOM_PREFIX = 'custom:';

/** ¿El filtro usa alguno de estos campos propios (por nombre)? Puro. */
export function filterUsesHiddenField(filter: ListFilterJson | undefined, hidden: ReadonlySet<string>): boolean {
  if (!hidden.size) return false;
  return listFilterRules(filter).some((r) => r.f.startsWith(CUSTOM_PREFIX) && hidden.has(r.f.slice(CUSTOM_PREFIX.length)));
}

/** El filtro sin las reglas sobre campos ocultos (lo que una persona puede guardar), también dentro de los grupos. Puro. */
export function withoutHiddenRules(filter: ListFilterJson | undefined, hidden: ReadonlySet<string>): ListFilterJson | undefined {
  if (!filter || !hidden.size || !listFilterRules(filter).length) return filter;
  const keep = (rules: ListFilterJson['filters'] = []) => rules.filter((r) => !r.f.startsWith(CUSTOM_PREFIX) || !hidden.has(r.f.slice(CUSTOM_PREFIX.length)));
  const out: ListFilterJson = { ...filter };
  if (filter.filters) out.filters = keep(filter.filters);
  if (filter.groups) {
    // Un grupo que queda sin reglas se va entero.
    const groups = filter.groups.map((g) => ({ ...g, filters: keep(g.filters) })).filter((g) => g.filters.length);
    if (groups.length) out.groups = groups;
    else delete out.groups;
  }
  return out;
}

/** ¿La lista (fila de crm_lists) queda fuera para quien tiene estos campos ocultos? Puro. */
export function isListRestricted(list: { kind: string; filter: string }, hidden: ReadonlySet<string>): boolean {
  return list.kind === 'dynamic' && filterUsesHiddenField(parseListFilter(list.filter), hidden);
}

/** Campos propios del objeto de una lista (`obj:<id>` en un objeto propio) que la persona tiene ocultos (vacío para owner y admins). */
export async function hiddenListFields(viewer: FieldViewer, key: ListKey, db: Db = getDb()): Promise<HiddenFieldSet> {
  if (isUnrestricted(viewer)) return new Set();
  return hiddenFieldsFor(viewer, key, db);
}

/** Campos propios de contactos que la persona tiene ocultos (vacío para owner y admins). */
export async function hiddenContactFields(viewer: FieldViewer, db: Db = getDb()): Promise<HiddenFieldSet> {
  return hiddenListFields(viewer, 'contacts', db);
}

/** Campos ocultos de cada objeto de lista, pedidos una sola vez. */
function hiddenByEntity(viewer: FieldViewer, db: Db = getDb()): (entity: ListKey) => Promise<HiddenFieldSet> {
  const cache = new Map<ListKey, Promise<HiddenFieldSet>>();
  return (entity) => {
    let p = cache.get(entity);
    if (!p) cache.set(entity, (p = hiddenListFields(viewer, entity, db)));
    return p;
  };
}

/**
 * Índice de listas de la persona: sin las que no puede ver y con los conteos
 * de lo que ve. Con `entity`, solo las de ese objeto (los selects de "agregar
 * a lista" de contactos, por ejemplo).
 */
export async function listsForViewer(viewer: FieldViewer, scope: OwnerScope | undefined, entity?: ListEntity): Promise<ListWithCount[]> {
  // Los conteos de las dinámicas de contactos con reglas por score, con el total que la persona ve.
  const hidden = hiddenByEntity(viewer);
  const contactHidden = await hidden('contacts');
  const lists = await listLists(viewer.workspaceId, scope, scoreSqlRules(contactHidden), entity);
  if (isUnrestricted(viewer)) return lists;
  const out: ListWithCount[] = [];
  for (const l of lists) if (!isListRestricted(l, await hidden(listKeyOf(l)))) out.push(l);
  return out;
}

/** Detalle de una lista para la persona. null si no existe o no la puede ver. */
export async function listForViewer(viewer: FieldViewer, id: string, scope: OwnerScope | undefined): Promise<ListDetail | null> {
  if (!(await canSeeList(viewer, id))) return null;
  return getList(viewer.workspaceId, id, scope, scoreSqlRules(await hiddenContactFields(viewer)));
}

/** Objeto de una lista que la persona ve; null si no existe en el workspace o le queda fuera. */
export async function visibleListEntity(viewer: FieldViewer, id: string, db: Db = getDb()): Promise<ListEntity | null> {
  const key = await visibleListKey(viewer, id, db);
  return key ? listEntityOf({ entity: key }) : null;
}

/** Clave del objeto de una lista que la persona ve (`obj:<id>` en un objeto propio); null si no existe o le queda fuera. */
export async function visibleListKey(viewer: FieldViewer, id: string, db: Db = getDb()): Promise<ListKey | null> {
  const row = (await db.prepare('SELECT kind, filter, entity FROM crm_lists WHERE id = ? AND user_id = ?').get(id, viewer.workspaceId)) as
    | { kind: string; filter: string; entity: string }
    | undefined;
  if (!row) return null;
  const key = listKeyOf(row);
  return isListRestricted(row, await hiddenListFields(viewer, key, db)) ? null : key;
}

/** ¿La persona puede ver la lista? false si no existe en el workspace o le queda fuera. */
export async function canSeeList(viewer: FieldViewer, id: string, db: Db = getDb()): Promise<boolean> {
  return (await visibleListEntity(viewer, id, db)) !== null;
}

/** De estos ids, los de listas del workspace que la persona ve (para acciones en masa, como mover a carpeta). */
export async function visibleListIds(viewer: FieldViewer, ids: string[], db: Db = getDb()): Promise<string[]> {
  const unique = [...new Set(ids)];
  if (!unique.length) return [];
  const rows = (await db
    .prepare(`SELECT id, kind, filter, entity FROM crm_lists WHERE user_id = ? AND id IN (${unique.map(() => '?').join(', ')})`)
    .all(viewer.workspaceId, ...unique)) as Array<{ id: string; kind: string; filter: string; entity: string }>;
  const hidden = hiddenByEntity(viewer, db);
  const out: string[] = [];
  for (const r of rows) if (!isListRestricted(r, await hidden(listKeyOf(r)))) out.push(r.id);
  return out;
}
