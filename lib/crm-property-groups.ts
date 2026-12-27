/**
 * CRM: grupos de propiedades administrados en un solo lugar (como "Property
 * groups" en Ajustes › Propiedades de HubSpot). Server-only.
 *
 * Un grupo no es una tabla: es el `group_name` de las propiedades propias de
 * un objeto (crm_custom_fields), comparado sin mayúsculas ni espacios de más.
 * Desde Ajustes › Datos un admin:
 *   - renombra un grupo (todas sus propiedades pasan al nombre nuevo; si ya
 *     existe un grupo con ese nombre, se juntan);
 *   - lo borra, pasando sus propiedades a otro grupo o a ninguno;
 *   - lo sube o lo baja: la ficha muestra una tarjeta por grupo en el orden de
 *     su primera propiedad (lib/crm-custom-fields.ts → groupCustomFields), así
 *     que mover un grupo reordena las posiciones de las propiedades del objeto
 *     (grupo por grupo, sin cambiar el orden dentro de cada uno).
 */
import { getDb, type Db } from './db';
import { groupCustomFields } from './crm-custom-fields';

export const PROPERTY_GROUP_ENTITIES = ['contacts', 'companies', 'deals', 'leads', 'tickets'] as const;
export type PropertyGroupEntity = (typeof PROPERTY_GROUP_ENTITIES)[number];

export interface PropertyGroup {
  /** Nombre tal como lo tiene su primera propiedad. */
  name: string;
  /** Propiedades del grupo. */
  count: number;
}

export class PropertyGroupError extends Error {
  constructor(public code: 'group_not_found' | 'invalid_group') {
    super(code);
  }
}

const norm = (name: string | null | undefined) => (name ?? '').trim().toLowerCase();

interface FieldRow {
  id: string;
  name: string;
  group_name: string | null;
  position: number;
}

async function fieldsOf(workspaceId: string, entity: PropertyGroupEntity, db: Db): Promise<FieldRow[]> {
  return (await db
    .prepare('SELECT id, name, group_name, position FROM crm_custom_fields WHERE user_id = ? AND entity = ? ORDER BY position ASC, label ASC')
    .all(workspaceId, entity)) as FieldRow[];
}

/** Grupos del objeto, en el orden en que la ficha muestra sus tarjetas (sin el "sin grupo"). */
export async function listPropertyGroups(workspaceId: string, entity: PropertyGroupEntity, db: Db = getDb()): Promise<PropertyGroup[]> {
  return groupCustomFields(await fieldsOf(workspaceId, entity, db))
    .filter((g) => g.group)
    .map((g) => ({ name: g.group, count: g.defs.length }));
}

/** Todos los grupos de los objetos de la lista (para Ajustes › Datos). */
export async function listAllPropertyGroups(workspaceId: string, db: Db = getDb()): Promise<Record<PropertyGroupEntity, PropertyGroup[]>> {
  const out = {} as Record<PropertyGroupEntity, PropertyGroup[]>;
  for (const entity of PROPERTY_GROUP_ENTITIES) out[entity] = await listPropertyGroups(workspaceId, entity, db);
  return out;
}

async function assertGroup(workspaceId: string, entity: PropertyGroupEntity, name: string, db: Db): Promise<void> {
  if (!norm(name)) throw new PropertyGroupError('group_not_found');
  const groups = await listPropertyGroups(workspaceId, entity, db);
  if (!groups.some((g) => norm(g.name) === norm(name))) throw new PropertyGroupError('group_not_found');
}

/** Cambia el grupo de todas las propiedades de `from` a `to` ('' = sin grupo). Devuelve cuántas cambió. */
async function regroup(workspaceId: string, entity: PropertyGroupEntity, from: string, to: string, db: Db): Promise<number> {
  // La comparación va en JS: lower() de SQLite solo pasa a minúsculas el ASCII ("Ñ", "É").
  const ids = (await fieldsOf(workspaceId, entity, db)).filter((f) => norm(f.group_name) === norm(from)).map((f) => f.id);
  if (!ids.length) return 0;
  const res = await db
    .prepare(`UPDATE crm_custom_fields SET group_name = ? WHERE user_id = ? AND id IN (${ids.map(() => '?').join(',')})`)
    .run(to, workspaceId, ...ids);
  return res.changes;
}

/**
 * Renombra un grupo. Si el nombre nuevo es el de otro grupo del objeto, se
 * juntan (las propiedades toman el nombre como lo escribió quien lo cambió).
 */
export async function renamePropertyGroup(
  workspaceId: string,
  entity: PropertyGroupEntity,
  from: string,
  to: string,
  db: Db = getDb(),
): Promise<PropertyGroup[]> {
  const next = to.trim();
  if (!next || next.length > 80) throw new PropertyGroupError('invalid_group');
  await assertGroup(workspaceId, entity, from, db);
  await regroup(workspaceId, entity, from, next, db);
  // Si se juntó con otro grupo, ese también toma el nombre nuevo tal como se escribió.
  if (norm(from) !== norm(next)) await regroup(workspaceId, entity, next, next, db);
  return listPropertyGroups(workspaceId, entity, db);
}

/** Borra un grupo: sus propiedades pasan a `moveTo` (otro grupo del objeto) o quedan sin grupo (''). */
export async function deletePropertyGroup(
  workspaceId: string,
  entity: PropertyGroupEntity,
  name: string,
  moveTo: string,
  db: Db = getDb(),
): Promise<PropertyGroup[]> {
  await assertGroup(workspaceId, entity, name, db);
  const target = moveTo.trim();
  if (target) {
    if (norm(target) === norm(name)) throw new PropertyGroupError('invalid_group');
    await assertGroup(workspaceId, entity, target, db);
    // Con el nombre que ya tiene ese grupo.
    const groups = await listPropertyGroups(workspaceId, entity, db);
    const canonical = groups.find((g) => norm(g.name) === norm(target))!.name;
    await regroup(workspaceId, entity, name, canonical, db);
  } else {
    await regroup(workspaceId, entity, name, '', db);
  }
  return listPropertyGroups(workspaceId, entity, db);
}

/**
 * Sube o baja un grupo un lugar. Reescribe las posiciones del objeto: primero
 * las propiedades sin grupo, después cada grupo en el orden nuevo, cada uno
 * con sus propiedades en el orden que tenían.
 */
export async function movePropertyGroup(
  workspaceId: string,
  entity: PropertyGroupEntity,
  name: string,
  direction: 'up' | 'down',
  db: Db = getDb(),
): Promise<PropertyGroup[]> {
  await assertGroup(workspaceId, entity, name, db);
  const buckets = groupCustomFields(await fieldsOf(workspaceId, entity, db));
  const ungrouped = buckets.filter((b) => !b.group);
  const groups = buckets.filter((b) => b.group);
  const i = groups.findIndex((g) => norm(g.group) === norm(name));
  const j = direction === 'up' ? i - 1 : i + 1;
  if (j < 0 || j >= groups.length) return listPropertyGroups(workspaceId, entity, db);
  [groups[i], groups[j]] = [groups[j], groups[i]];
  const ordered = [...ungrouped, ...groups].flatMap((b) => b.defs);
  for (const [position, field] of ordered.entries()) {
    if (field.position !== position) {
      await db.prepare('UPDATE crm_custom_fields SET position = ? WHERE id = ? AND user_id = ?').run(position, field.id, workspaceId);
    }
  }
  return listPropertyGroups(workspaceId, entity, db);
}
