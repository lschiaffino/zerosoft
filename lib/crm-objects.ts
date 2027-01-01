/**
 * CRM — objetos propios (custom objects, como en HubSpot). Server-only.
 *
 * El admin define un objeto (nombre singular y plural, label de la propiedad
 * primaria) y sus propiedades son custom fields de entidad `obj:<id>` (mismos
 * tipos que los campos propios de contactos). Cada registro tiene nombre
 * (la propiedad primaria), owner y `custom`; se asocia a contactos, empresas,
 * deals, leads, tickets y otros registros (crm_object_links) y tiene notas y tareas en su timeline
 * (crm_activities.object_record_id).
 */
import { getDb, type CrmContactRow, type CrmCustomFieldRow, type CrmObjectRecordRow, type CrmObjectRow, type Db } from './db';
import { appendAdvancedFilters, parseCustom, recordAssocFilterFields, type AdvancedFieldDef, type FilterFieldType, type FilterRule } from './crm';
import type { FilterEnv, FilterModel } from './crm-filters';
import { assertRefs, CrmRefError } from './crm-refs';
import { canSeeEntity, canSeeOwnedRow, filterByScope, ownerScopeSql, type OwnerScope } from './crm-visibility';
import { deleteFieldPermissions } from './crm-field-perms';
import { coerceCustomFieldValue } from './crm-custom-fields';
import { purgeObjectTrash, trashRecords } from './crm-trash';
import { forgetObjectLinks } from './crm-object-link-cleanup';
import { customLabelIds, customLabelValue, MAX_LABELS_PER_ASSOC, objectLabelPair, parseLinkLabels } from './crm-assoc-labels';
import { assertAssocLimit, forgetObjectLimits } from './crm-assoc-limits';

/** Con qué se asocia un registro: contactos, empresas, deals, leads, tickets y otros registros de objetos propios. */
export const OBJECT_LINK_ENTITIES = ['contact', 'company', 'deal', 'lead', 'ticket', 'record'] as const;
export type ObjectLinkEntity = (typeof OBJECT_LINK_ENTITIES)[number];

/** Tope de objetos por workspace (HubSpot Enterprise permite 10). */
export const MAX_OBJECTS = 20;

/** Entidad de custom fields de un objeto. */
export function objectEntity(objectId: string): `obj:${string}` {
  return `obj:${objectId}`;
}

export function isObjectEntity(entity: string): boolean {
  return /^obj:[A-Za-z0-9-]{1,64}$/.test(entity);
}

/** Slug para la URL a partir del plural ("Vehículos" → "vehiculos"). Puro. */
export function objectSlug(label: string): string {
  const slug = label
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || 'object';
}

/** Slugs que chocan con rutas del CRM. */
const RESERVED = new Set(['new', 'settings']);

function now(): string {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (m) => `\\${m}`);
}

// ---------- Definición ----------

export async function listObjects(workspaceId: string, db: Db = getDb()): Promise<CrmObjectRow[]> {
  return (await db
    .prepare('SELECT * FROM crm_objects WHERE user_id = ? ORDER BY position ASC, created_at ASC')
    .all(workspaceId)) as CrmObjectRow[];
}

export async function getObject(workspaceId: string, id: string, db: Db = getDb()): Promise<CrmObjectRow | null> {
  return ((await db.prepare('SELECT * FROM crm_objects WHERE id = ? AND user_id = ?').get(id, workspaceId)) as
    | CrmObjectRow
    | undefined) ?? null;
}

export async function getObjectBySlug(workspaceId: string, slug: string, db: Db = getDb()): Promise<CrmObjectRow | null> {
  return ((await db.prepare('SELECT * FROM crm_objects WHERE slug = ? AND user_id = ?').get(slug, workspaceId)) as
    | CrmObjectRow
    | undefined) ?? null;
}

export interface ObjectInput {
  singular?: string;
  plural?: string;
  primaryLabel?: string;
  description?: string;
}

async function freeSlug(workspaceId: string, base: string, db: Db, exceptId?: string): Promise<string> {
  let slug = RESERVED.has(base) ? `${base}-1` : base;
  for (let i = 2; i < 100; i++) {
    const taken = (await db
      .prepare('SELECT id FROM crm_objects WHERE user_id = ? AND slug = ?')
      .get(workspaceId, slug)) as { id: string } | undefined;
    if (!taken || taken.id === exceptId) return slug;
    slug = `${base}-${i}`;
  }
  return `${base}-${crypto.randomUUID().slice(0, 6)}`;
}

export type CreateObjectResult = { ok: true; object: CrmObjectRow } | { ok: false; reason: 'limit' };

export async function createObject(
  workspaceId: string,
  data: Required<Pick<ObjectInput, 'singular' | 'plural'>> & ObjectInput,
  db: Db = getDb(),
): Promise<CreateObjectResult> {
  const count = (await db.prepare('SELECT COUNT(*) AS n FROM crm_objects WHERE user_id = ?').get(workspaceId)) as { n: number };
  if (count.n >= MAX_OBJECTS) return { ok: false, reason: 'limit' };
  const id = crypto.randomUUID();
  const slug = await freeSlug(workspaceId, objectSlug(data.plural), db);
  await db
    .prepare(
      `INSERT INTO crm_objects (id, user_id, slug, singular, plural, primary_label, description, position)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, workspaceId, slug, data.singular, data.plural, data.primaryLabel ?? '', data.description ?? '', count.n);
  return { ok: true, object: (await getObject(workspaceId, id, db))! };
}

export async function updateObject(
  workspaceId: string,
  id: string,
  data: ObjectInput,
  db: Db = getDb(),
): Promise<CrmObjectRow | null> {
  const existing = await getObject(workspaceId, id, db);
  if (!existing) return null;
  const sets: Array<[string, string]> = [];
  if (data.singular !== undefined) sets.push(['singular', data.singular]);
  if (data.plural !== undefined) sets.push(['plural', data.plural]);
  if (data.primaryLabel !== undefined) sets.push(['primary_label', data.primaryLabel]);
  if (data.description !== undefined) sets.push(['description', data.description]);
  if (sets.length) {
    await db
      .prepare(`UPDATE crm_objects SET ${sets.map(([c]) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
      .run(...sets.map(([, v]) => v), now(), id);
  }
  return getObject(workspaceId, id, db);
}

/** Borra el objeto con sus registros, propiedades, reglas y actividades. */
export async function deleteObject(workspaceId: string, id: string, db: Db = getDb()): Promise<boolean> {
  const existing = await getObject(workspaceId, id, db);
  if (!existing) return false;
  const fields = (await db
    .prepare('SELECT id FROM crm_custom_fields WHERE user_id = ? AND entity = ?')
    .all(workspaceId, objectEntity(id))) as Array<{ id: string }>;
  await deleteFieldPermissions(workspaceId, fields.map((f) => f.id), db);
  await db.prepare('DELETE FROM crm_custom_fields WHERE user_id = ? AND entity = ?').run(workspaceId, objectEntity(id));
  // Y sus propiedades archivadas (lib/crm-property-archive.ts): sin objeto no hay dónde restaurarlas.
  await db.prepare('DELETE FROM crm_custom_fields_archived WHERE user_id = ? AND entity = ?').run(workspaceId, objectEntity(id));
  // Sus registros en la papelera se descartan: sin objeto no tienen dónde volver.
  await purgeObjectTrash(workspaceId, id, db);
  // Su juego de etiquetas de asociación y los vínculos de otros registros con los suyos (el borrado es definitivo).
  await forgetObjectLinks(workspaceId, id, db);
  // Y sus límites de asociaciones (Ajustes › Datos), en las dos puntas.
  await forgetObjectLimits(workspaceId, id, db);
  // La ficha configurada para el objeto (Ajustes › Datos › Ficha de registro) se va con él.
  await db.prepare('DELETE FROM crm_record_layouts WHERE user_id = ? AND entity = ?').run(workspaceId, objectEntity(id));
  // Sus listas (crm_lists.entity = 'obj:<id>'): sin objeto no tienen registros (sus miembros caen por la FK).
  await db.prepare('DELETE FROM crm_lists WHERE user_id = ? AND entity = ?').run(workspaceId, objectEntity(id));
  await db
    .prepare(
      `DELETE FROM crm_activities WHERE user_id = ? AND object_record_id IN
         (SELECT id FROM crm_object_records WHERE object_id = ? AND user_id = ?)`,
    )
    .run(workspaceId, id, workspaceId);
  await db.prepare('DELETE FROM crm_objects WHERE id = ? AND user_id = ?').run(id, workspaceId);
  return true;
}

// ---------- Registros ----------

export interface RecordFilter {
  q?: string;
  owner?: string;
  /** El modelo con grupos del panel de filtros (o la lista plana de antes: todas sus reglas con AND). */
  filters?: FilterRule[] | FilterModel;
  customTypes?: Record<string, FilterFieldType>;
  /** Quien mira ("Yo" en los owners), su zona y las propiedades propias que ve de cada asociado. */
  filterEnv?: FilterEnv & { strictCustom?: boolean };
  ownerScope?: OwnerScope;
  sort?: 'newest' | 'oldest' | 'name' | 'name_desc';
  page?: number;
  pageSize?: number;
}

export type RecordListRow = CrmObjectRecordRow & { owner_name: string | null };

const RECORD_FIELDS: Record<string, AdvancedFieldDef> = {
  name: { expr: 'r.name', type: 'text' },
  owner: { expr: 'r.owner_id', type: 'select', owner: true },
  created: { expr: 'r.created_at', type: 'date', date: 'utc' },
  updated: { expr: 'r.updated_at', type: 'date', date: 'utc' },
};

/** Lo que admite el filtro avanzado del listado de un objeto (alias r): sus propiedades y las de sus asociados que ve quien mira. */
export function recordFilterFields(scope: OwnerScope | undefined): Record<string, AdvancedFieldDef> {
  return { ...RECORD_FIELDS, ...recordAssocFilterFields(scope) };
}

const RECORD_ORDER: Record<NonNullable<RecordFilter['sort']>, string> = {
  newest: 'r.created_at DESC, r.rowid DESC',
  oldest: 'r.created_at ASC, r.rowid ASC',
  name: 'r.name COLLATE NOCASE ASC, r.id',
  name_desc: 'r.name COLLATE NOCASE DESC, r.id',
};

function recordWhere(workspaceId: string, objectId: string, f: RecordFilter): { w: string; args: Array<string | number> } {
  const where: string[] = ['r.user_id = ?', 'r.object_id = ?'];
  const args: Array<string | number> = [workspaceId, objectId];
  if (f.q) {
    where.push(`r.name LIKE ? ESCAPE '\\'`);
    args.push(`%${escapeLike(f.q)}%`);
  }
  if (f.owner) {
    where.push('r.owner_id = ?');
    args.push(f.owner);
  }
  // Además de las propias, las de sus asociados (`assoc.<objeto>.*`, `assoc.obj:<id>.*`): solo cuentan los que quien mira ve.
  appendAdvancedFilters(where, args, 'r', recordFilterFields(f.ownerScope), f.filters, f.customTypes, 'all', f.filterEnv);
  const scope = ownerScopeSql('r', f.ownerScope);
  if (scope.sql) {
    where.push(scope.sql);
    args.push(...scope.args);
  }
  return { w: where.join(' AND '), args };
}

export async function listRecords(
  workspaceId: string,
  objectId: string,
  f: RecordFilter = {},
  db: Db = getDb(),
): Promise<{ rows: RecordListRow[]; total: number }> {
  const { w, args } = recordWhere(workspaceId, objectId, f);
  const total = ((await db.prepare(`SELECT COUNT(*) AS n FROM crm_object_records r WHERE ${w}`).get(...args)) as { n: number }).n;
  const pageSize = Math.min(Math.max(f.pageSize ?? 25, 1), 100);
  const pages = Math.max(Math.ceil(total / pageSize), 1);
  const page = Math.min(Math.max(f.page ?? 1, 1), pages);
  const rows = (await db
    .prepare(
      `SELECT r.*, u.name AS owner_name FROM crm_object_records r
       LEFT JOIN users u ON u.id = r.owner_id
       WHERE ${w} ORDER BY ${RECORD_ORDER[f.sort ?? 'newest'] ?? RECORD_ORDER.newest} LIMIT ? OFFSET ?`,
    )
    .all(...args, pageSize, (page - 1) * pageSize)) as RecordListRow[];
  return { rows, total };
}

/**
 * "Exportar la vista" del listado de un objeto: los registros que la persona ve con la búsqueda, el owner, el
 * filtro avanzado y el orden del listado, hasta `cap`, y cuántos son en total (puede pasar el tope).
 */
export async function listRecordsView(
  workspaceId: string,
  objectId: string,
  f: Omit<RecordFilter, 'page' | 'pageSize'>,
  cap: number,
  db: Db = getDb(),
): Promise<{ rows: CrmObjectRecordRow[]; total: number }> {
  const { w, args } = recordWhere(workspaceId, objectId, f);
  const total = ((await db.prepare(`SELECT COUNT(*) AS n FROM crm_object_records r WHERE ${w}`).get(...args)) as { n: number }).n;
  const rows = (await db
    .prepare(`SELECT r.* FROM crm_object_records r WHERE ${w} ORDER BY ${RECORD_ORDER[f.sort ?? 'newest'] ?? RECORD_ORDER.newest} LIMIT ?`)
    .all(...args, cap)) as CrmObjectRecordRow[];
  return { rows, total };
}

/** Todos los registros del objeto que la persona ve, para el export (lib/crm-export-records.ts). */
export async function listRecordsForExport(workspaceId: string, objectId: string, ownerScope: OwnerScope | undefined, db: Db = getDb()): Promise<CrmObjectRecordRow[]> {
  const scope = ownerScopeSql('r', ownerScope);
  return (await db
    .prepare(
      `SELECT r.* FROM crm_object_records r WHERE r.user_id = ? AND r.object_id = ?${scope.sql ? ` AND ${scope.sql}` : ''}
       ORDER BY ${RECORD_ORDER.newest}`,
    )
    .all(workspaceId, objectId, ...scope.args)) as CrmObjectRecordRow[];
}

export async function getRecord(workspaceId: string, id: string, db: Db = getDb()): Promise<CrmObjectRecordRow | null> {
  return ((await db.prepare('SELECT * FROM crm_object_records WHERE id = ? AND user_id = ?').get(id, workspaceId)) as
    | CrmObjectRecordRow
    | undefined) ?? null;
}

export interface RecordInput {
  name?: string;
  ownerId?: string | null;
  custom?: Record<string, unknown>;
}

/**
 * Normaliza el custom contra las propiedades del objeto: descarta claves que
 * no son propiedades y valores que no validan para su tipo. Puro.
 */
export function cleanRecordCustom(
  defs: Array<Pick<CrmCustomFieldRow, 'name' | 'type' | 'options'>>,
  custom: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const def of defs) {
    if (!Object.prototype.hasOwnProperty.call(custom, def.name)) continue;
    const v = coerceCustomFieldValue(def, custom[def.name]);
    if (v !== undefined && v !== null) out[def.name] = v;
  }
  return out;
}

async function objectDefs(workspaceId: string, objectId: string, db: Db): Promise<CrmCustomFieldRow[]> {
  return (await db
    .prepare('SELECT * FROM crm_custom_fields WHERE user_id = ? AND entity = ?')
    .all(workspaceId, objectEntity(objectId))) as CrmCustomFieldRow[];
}

export async function createRecord(
  workspaceId: string,
  objectId: string,
  data: RecordInput & { name: string },
  db: Db = getDb(),
): Promise<CrmObjectRecordRow> {
  await assertRefs(workspaceId, { ownerId: data.ownerId }, db);
  const id = crypto.randomUUID();
  const custom = data.custom ? cleanRecordCustom(await objectDefs(workspaceId, objectId, db), data.custom) : {};
  const ts = now();
  await db
    .prepare(
      `INSERT INTO crm_object_records (id, user_id, object_id, owner_id, name, custom, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, workspaceId, objectId, data.ownerId ?? null, data.name, JSON.stringify(custom), ts, ts);
  return (await getRecord(workspaceId, id, db))!;
}

export async function updateRecord(
  workspaceId: string,
  id: string,
  data: RecordInput,
  db: Db = getDb(),
): Promise<CrmObjectRecordRow | null> {
  const existing = await getRecord(workspaceId, id, db);
  if (!existing) return null;
  await assertRefs(workspaceId, { ownerId: data.ownerId }, db);
  const sets: Array<[string, string | null]> = [];
  if (data.name !== undefined) sets.push(['name', data.name]);
  if (data.ownerId !== undefined) sets.push(['owner_id', data.ownerId]);
  if (data.custom !== undefined) {
    sets.push(['custom', JSON.stringify(cleanRecordCustom(await objectDefs(workspaceId, existing.object_id, db), data.custom))]);
  }
  if (sets.length) {
    await db
      .prepare(`UPDATE crm_object_records SET ${sets.map(([c]) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
      .run(...sets.map(([, v]) => v), now(), id);
  }
  return getRecord(workspaceId, id, db);
}

/** Manda el registro a la papelera (lib/crm-trash.ts) con sus vínculos y actividades. */
export async function deleteRecord(workspaceId: string, id: string, db: Db = getDb(), actorEmail = ''): Promise<boolean> {
  const existing = await getRecord(workspaceId, id, db);
  if (!existing) return false;
  await trashRecords(workspaceId, 'object_record', [id], actorEmail, db);
  return true;
}

// ---------- Asociaciones ----------

const LINK_TABLE: Record<ObjectLinkEntity, string> = {
  contact: 'crm_contacts',
  company: 'crm_companies',
  deal: 'crm_deals',
  lead: 'crm_leads',
  ticket: 'crm_tickets',
  record: 'crm_object_records',
};

/**
 * Asocia el registro con un contacto, empresa, deal, lead, ticket u otro
 * registro de objeto propio. Un par de registros se guarda una sola vez (en la
 * dirección en que se asoció) y se lee desde las dos puntas; un registro no se
 * asocia consigo mismo. Una asociación nueva respeta los límites por par de
 * Ajustes › Datos (CrmRefError `assoc_limit_*`); la que ya existe no se mueve.
 */
export async function linkRecord(
  workspaceId: string,
  recordId: string,
  entity: ObjectLinkEntity,
  entityId: string,
  db: Db = getDb(),
): Promise<boolean> {
  const record = await getRecord(workspaceId, recordId, db);
  if (!record) return false;
  if (entity === 'record' && entityId === recordId) throw new CrmRefError('invalid_record');
  const ref = (await db.prepare(`SELECT * FROM ${LINK_TABLE[entity]} WHERE id = ? AND user_id = ?`).get(entityId, workspaceId)) as
    | { object_id?: string }
    | undefined;
  if (!ref) throw new CrmRefError(`invalid_${entity}`);
  const linked = await db
    .prepare(
      `SELECT 1 FROM crm_object_links WHERE user_id = ? AND (
         (record_id = ? AND entity = ? AND entity_id = ?)${entity === 'record' ? " OR (record_id = ? AND entity = 'record' AND entity_id = ?)" : ''}
       ) LIMIT 1`,
    )
    .get(workspaceId, recordId, entity, entityId, ...(entity === 'record' ? [entityId, recordId] : []));
  if (linked) return true;
  await assertAssocLimit(
    workspaceId,
    { type: objectEntity(record.object_id), id: recordId },
    { type: entity === 'record' ? objectEntity(String(ref.object_id)) : entity, id: entityId },
    db,
  );
  await db
    .prepare('INSERT OR IGNORE INTO crm_object_links (record_id, user_id, entity, entity_id) VALUES (?, ?, ?, ?)')
    .run(recordId, workspaceId, entity, entityId);
  return true;
}

export async function unlinkRecord(
  workspaceId: string,
  recordId: string,
  entity: ObjectLinkEntity,
  entityId: string,
  db: Db = getDb(),
): Promise<boolean> {
  // Un par de registros puede estar guardado en cualquiera de las dos direcciones.
  const reverse =
    entity === 'record'
      ? (await db
          .prepare("DELETE FROM crm_object_links WHERE record_id = ? AND user_id = ? AND entity = 'record' AND entity_id = ?")
          .run(entityId, workspaceId, recordId)).changes
      : 0;
  const direct = (
    await db
      .prepare('DELETE FROM crm_object_links WHERE record_id = ? AND user_id = ? AND entity = ? AND entity_id = ?')
      .run(recordId, workspaceId, entity, entityId)
  ).changes;
  return direct + reverse > 0;
}

/**
 * Cambia las etiquetas de un vínculo (como los labels de HubSpot). Valen las
 * del objeto del registro y, entre dos registros, también las del objeto de la
 * otra punta. Devuelve la lista guardada o null si el vínculo no existe. Lanza
 * CrmRefError('invalid_label' | 'too_many_labels').
 */
export async function setRecordLinkLabels(
  workspaceId: string,
  recordId: string,
  entity: ObjectLinkEntity,
  entityId: string,
  raw: readonly string[],
  db: Db = getDb(),
): Promise<string[] | null> {
  const record = await getRecord(workspaceId, recordId, db);
  if (!record) return null;
  // Un par de registros se guarda en la dirección en que se asoció.
  const link = (await db
    .prepare(
      `SELECT rowid AS rid FROM crm_object_links WHERE user_id = ? AND (
         (record_id = ? AND entity = ? AND entity_id = ?)${entity === 'record' ? " OR (record_id = ? AND entity = 'record' AND entity_id = ?)" : ''}
       ) LIMIT 1`,
    )
    .get(workspaceId, recordId, entity, entityId, ...(entity === 'record' ? [entityId, recordId] : []))) as { rid: number } | undefined;
  if (!link) return null;
  const values = [...new Set(raw.map((v) => v.trim()).filter(Boolean))];
  if (values.length > MAX_LABELS_PER_ASSOC) throw new CrmRefError('too_many_labels');
  const objectIds = new Set([record.object_id]);
  if (entity === 'record') {
    const other = await getRecord(workspaceId, entityId, db);
    if (other) objectIds.add(other.object_id);
  }
  const allowed = new Set<string>();
  for (const o of objectIds) for (const id of await customLabelIds(workspaceId, objectLabelPair(o), db)) allowed.add(customLabelValue(id));
  for (const v of values) if (!allowed.has(v)) throw new CrmRefError('invalid_label');
  await db.prepare('UPDATE crm_object_links SET labels = ? WHERE rowid = ?').run(values.length ? JSON.stringify(values) : '', link.rid);
  return values;
}

/** ¿La persona ve la otra punta de una asociación? false si no existe en el workspace. */
export async function canSeeLinkTarget(
  workspaceId: string,
  entity: ObjectLinkEntity,
  entityId: string,
  scope: OwnerScope | undefined,
  db: Db = getDb(),
): Promise<boolean> {
  if (entity === 'contact' || entity === 'company' || entity === 'deal') return canSeeEntity(workspaceId, entity, entityId, scope);
  if (!scope) return !!(await db.prepare(`SELECT 1 FROM ${LINK_TABLE[entity]} WHERE id = ? AND user_id = ?`).get(entityId, workspaceId));
  return canSeeOwnedRow(workspaceId, LINK_TABLE[entity] as 'crm_leads' | 'crm_tickets' | 'crm_object_records', entityId, scope, db);
}

/** Las etiquetas del vínculo (valores `custom:<id>`). */
type WithLabels = { labels: string[] };
type LinkedOwnedRow = { id: string; name: string; owner_id: string | null; user_id: string } & WithLabels;

export interface RecordLinks {
  contacts: Array<Pick<CrmContactRow, 'id' | 'first_name' | 'last_name' | 'email' | 'owner_id' | 'user_id'> & WithLabels>;
  companies: Array<{ id: string; name: string; domain: string; owner_id: string | null; user_id: string } & WithLabels>;
  deals: Array<{ id: string; name: string; amount: number; currency: string; owner_id: string | null; user_id: string } & WithLabels>;
  leads: LinkedOwnedRow[];
  tickets: LinkedOwnedRow[];
  /** Otros registros de objetos propios, de cualquier objeto (con el slug para armar el link). */
  records: Array<LinkedOwnedRow & { object_id: string; slug: string; singular: string }>;
}

/**
 * Contactos, empresas, deals, leads, tickets y registros vinculados al
 * registro. Con `scope`, solo los que la persona ve (los demás no salen ni por
 * id ni por nombre).
 */
export async function recordLinks(workspaceId: string, recordId: string, scope?: OwnerScope, db: Db = getDb()): Promise<RecordLinks> {
  // Las filas traen `labels` como la lista JSON guardada: sale como lista.
  const labeled = async <T,>(p: Promise<unknown>): Promise<T[]> =>
    ((await p) as Array<{ labels: string }>).map((r) => ({ ...r, labels: parseLinkLabels(r.labels) })) as unknown as T[];
  const owned = (table: 'crm_leads' | 'crm_tickets', entity: 'lead' | 'ticket') =>
    labeled<LinkedOwnedRow>(db
      .prepare(
        `SELECT x.id, x.name, x.owner_id, x.user_id, l.labels FROM crm_object_links l
         JOIN ${table} x ON x.id = l.entity_id AND x.user_id = l.user_id
         WHERE l.record_id = ? AND l.user_id = ? AND l.entity = '${entity}' ORDER BY l.created_at, l.rowid`,
      )
      .all(recordId, workspaceId));
  const [leads, tickets, records] = await Promise.all([
    owned('crm_leads', 'lead'),
    owned('crm_tickets', 'ticket'),
    labeled<RecordLinks['records'][number]>(db
      .prepare(
        `SELECT r.id, r.name, r.owner_id, r.user_id, r.object_id, o.slug, o.singular, ${PAIR_LABELS} AS labels FROM crm_object_records r
         JOIN crm_objects o ON o.id = r.object_id
         WHERE r.user_id = ? AND r.id != ? AND r.id IN (${LINKED_RECORD_IDS})
         ORDER BY r.name COLLATE NOCASE`,
      )
      .all(recordId, recordId, workspaceId, recordId, workspaceId, recordId, workspaceId, recordId)),
  ]);
  const [contacts, companies, deals] = await Promise.all([
    labeled<RecordLinks['contacts'][number]>(db
      .prepare(
        `SELECT c.id, c.first_name, c.last_name, c.email, c.owner_id, c.user_id, l.labels FROM crm_object_links l
         JOIN crm_contacts c ON c.id = l.entity_id
         WHERE l.record_id = ? AND l.user_id = ? AND l.entity = 'contact' ORDER BY l.created_at`,
      )
      .all(recordId, workspaceId)),
    labeled<RecordLinks['companies'][number]>(db
      .prepare(
        `SELECT co.id, co.name, co.domain, co.owner_id, co.user_id, l.labels FROM crm_object_links l
         JOIN crm_companies co ON co.id = l.entity_id
         WHERE l.record_id = ? AND l.user_id = ? AND l.entity = 'company' ORDER BY l.created_at`,
      )
      .all(recordId, workspaceId)),
    labeled<RecordLinks['deals'][number]>(db
      .prepare(
        `SELECT d.id, d.name, d.amount, d.currency, d.owner_id, d.user_id, l.labels FROM crm_object_links l
         JOIN crm_deals d ON d.id = l.entity_id
         WHERE l.record_id = ? AND l.user_id = ? AND l.entity = 'deal' ORDER BY l.created_at`,
      )
      .all(recordId, workspaceId)),
  ]);
  if (!scope) return { contacts, companies, deals, leads, tickets, records };
  return {
    contacts: filterByScope(contacts, scope),
    companies: filterByScope(companies, scope),
    deals: filterByScope(deals, scope),
    leads: filterByScope(leads, scope),
    tickets: filterByScope(tickets, scope),
    records: filterByScope(records, scope),
  };
}

/** Ids de los registros asociados a uno (las dos direcciones de un par). Argumentos: workspace, registro, workspace, registro. */
const LINKED_RECORD_IDS = `SELECT entity_id FROM crm_object_links WHERE user_id = ? AND record_id = ? AND entity = 'record'
  UNION SELECT record_id FROM crm_object_links WHERE user_id = ? AND entity = 'record' AND entity_id = ?`;

/**
 * Las etiquetas del vínculo entre el registro `r` y otro (dos argumentos: el
 * otro registro, dos veces), en la dirección en que esté guardado.
 */
const PAIR_LABELS = `COALESCE((SELECT pl.labels FROM crm_object_links pl WHERE pl.user_id = r.user_id AND pl.entity = 'record'
  AND ((pl.record_id = ? AND pl.entity_id = r.id) OR (pl.record_id = r.id AND pl.entity_id = ?)) LIMIT 1), '')`;

export interface LinkedRecord {
  id: string;
  name: string;
  object_id: string;
  owner_id: string | null;
  user_id: string;
  /** Las etiquetas del vínculo (valores `custom:<id>`). */
  labels: string[];
  /**
   * Entre dos registros: el vínculo sale del registro de la ficha (lo guardó
   * él). Decide qué nombre de una etiqueta pareada ve cada punta cuando los
   * dos son del mismo objeto (objectLabelSide).
   */
  outgoing?: boolean;
}

/** Registros de objetos propios asociados a un contacto, empresa, deal, lead, ticket u otro registro. */
export async function recordsLinkedTo(
  workspaceId: string,
  entity: ObjectLinkEntity,
  entityId: string,
  db: Db = getDb(),
): Promise<LinkedRecord[]> {
  const parse = (rows: unknown) => (rows as Array<Omit<LinkedRecord, 'labels'> & { labels: string }>).map((r) => ({ ...r, labels: parseLinkLabels(r.labels) }));
  if (entity === 'record') {
    return (
      parse(
        await db
          .prepare(
            `SELECT r.id, r.name, r.object_id, r.owner_id, r.user_id, ${PAIR_LABELS} AS labels,
               EXISTS (SELECT 1 FROM crm_object_links ol WHERE ol.user_id = r.user_id AND ol.record_id = ? AND ol.entity = 'record' AND ol.entity_id = r.id) AS outgoing
             FROM crm_object_records r
             WHERE r.user_id = ? AND r.id != ? AND r.id IN (${LINKED_RECORD_IDS})
             ORDER BY r.name COLLATE NOCASE`,
          )
          .all(entityId, entityId, entityId, workspaceId, entityId, workspaceId, entityId, workspaceId, entityId),
      ) as Array<LinkedRecord & { outgoing: unknown }>
    ).map((r) => ({ ...r, outgoing: Number(r.outgoing) === 1 }));
  }
  return parse(
    await db
      .prepare(
        `SELECT r.id, r.name, r.object_id, r.owner_id, r.user_id, l.labels FROM crm_object_links l
         JOIN crm_object_records r ON r.id = l.record_id
         WHERE l.user_id = ? AND l.entity = ? AND l.entity_id = ?
         ORDER BY r.name COLLATE NOCASE`,
      )
      .all(workspaceId, entity, entityId),
  );
}

/** Búsqueda de Cmd+K: registros de todos los objetos por nombre. */
export async function searchRecords(
  workspaceId: string,
  q: string,
  ownerScope?: OwnerScope,
  limit = 8,
  db: Db = getDb(),
): Promise<Array<CrmObjectRecordRow & { slug: string; singular: string }>> {
  const scope = ownerScopeSql('r', ownerScope);
  return (await db
    .prepare(
      `SELECT r.*, o.slug, o.singular FROM crm_object_records r JOIN crm_objects o ON o.id = r.object_id
       WHERE r.user_id = ? AND r.name LIKE ? ESCAPE '\\'${scope.sql ? ` AND ${scope.sql}` : ''}
       ORDER BY r.updated_at DESC LIMIT ?`,
    )
    .all(workspaceId, `%${escapeLike(q)}%`, ...scope.args, limit)) as Array<
    CrmObjectRecordRow & { slug: string; singular: string }
  >;
}

/** Valor de una propiedad para mostrar en la tabla. */
export function recordCustom(row: Pick<CrmObjectRecordRow, 'custom'>): Record<string, unknown> {
  return parseCustom(row.custom);
}
