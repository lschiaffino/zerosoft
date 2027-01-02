/**
 * Propiedades archivadas y uso de cada propiedad (Ajustes › Datos), como en
 * HubSpot: archivar saca la propiedad de fichas, tablas, filtros y formularios
 * pero no borra sus valores; restaurarla los vuelve a mostrar. Borrar del
 * archivo es definitivo (la definición; los valores quedan sin propiedad que
 * los lea, igual que al borrar una).
 *
 * La propiedad archivada sale de crm_custom_fields (así ninguna consulta de
 * las fichas, el import o la API tiene que acordarse de filtrarla) y queda en
 * crm_custom_fields_archived con su definición, sus permisos por campo y sus
 * reglas de lógica condicional.
 *
 * Como en HubSpot, el archivo guarda una propiedad 90 días: pasado ese plazo
 * el tick por hora la borra para siempre (purgeExpiredArchivedProperties).
 */
import { getDb, type Db } from './db';
import type { CrmCustomFieldRow } from './schema/types';
import { deleteCustomField } from './crm';
import { syncCalcState } from './crm-calc';
import { getObject } from './crm-objects';
import { hasDuplicateValues, isUniqueEntity } from './crm-unique';
import { ARCHIVE_RETENTION_DAYS } from './crm-property-list';

export interface ArchivedProperty {
  id: string;
  entity: string;
  name: string;
  label: string;
  type: string;
  group: string;
  archivedAt: string;
  /** Cuándo la borra para siempre la purga automática (ISO). */
  purgeAt: string;
}

/** archived_at (SQLite 'YYYY-MM-DD HH:MM:SS' en UTC, o ISO) → fecha de la purga en ISO; '' si no se entiende. */
export function archivePurgeAt(archivedAt: string): string {
  const t = new Date(archivedAt.includes('T') ? archivedAt : `${archivedAt.replace(' ', 'T')}Z`).getTime();
  return Number.isNaN(t) ? '' : new Date(t + ARCHIVE_RETENTION_DAYS * 86_400_000).toISOString();
}

interface ArchivedRow {
  id: string;
  user_id: string;
  entity: string;
  name: string;
  label: string;
  type: string;
  row: string;
  perms: string;
  conditions: string;
  archived_by: string;
  archived_at: string;
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function listArchivedProperties(workspaceId: string, db: Db = getDb()): Promise<ArchivedProperty[]> {
  const rows = (await db
    .prepare('SELECT * FROM crm_custom_fields_archived WHERE user_id = ? ORDER BY archived_at DESC, label ASC')
    .all(workspaceId)) as ArchivedRow[];
  return rows.map((r) => {
    const def = parseJson<Partial<CrmCustomFieldRow>>(r.row, {});
    return { id: r.id, entity: r.entity, name: r.name, label: r.label, type: r.type, group: def.group_name ?? '', archivedAt: r.archived_at, purgeAt: archivePurgeAt(r.archived_at) };
  });
}

/**
 * Archiva una propiedad del workspace. Devuelve la definición archivada o null
 * si no existe. Los valores quedan en los registros (salvo los de una
 * propiedad calculada, que se recalculan al restaurarla).
 */
export async function archiveCustomField(workspaceId: string, id: string, archivedBy: string, db: Db = getDb()): Promise<CrmCustomFieldRow | null> {
  const def = (await db.prepare('SELECT * FROM crm_custom_fields WHERE id = ? AND user_id = ?').get(id, workspaceId)) as CrmCustomFieldRow | undefined;
  if (!def) return null;
  const perms = await db.prepare('SELECT id, subject, access FROM crm_field_permissions WHERE user_id = ? AND field_id = ?').all(workspaceId, id);
  // Las reglas van por nombre: solo se guardan (y se van) si no queda otra definición con el mismo nombre.
  const twin = await db
    .prepare('SELECT 1 FROM crm_custom_fields WHERE user_id = ? AND entity = ? AND name = ? AND id != ? LIMIT 1')
    .get(workspaceId, def.entity, def.name, id);
  const conditions = twin
    ? []
    : await db
        .prepare('SELECT * FROM crm_property_conditions WHERE user_id = ? AND entity = ? AND (controller = ? OR dependent = ?)')
        .all(workspaceId, def.entity, def.name, def.name);
  await db
    .prepare(
      `INSERT OR REPLACE INTO crm_custom_fields_archived (id, user_id, entity, name, label, type, row, perms, conditions, archived_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, workspaceId, def.entity, def.name, def.label, def.type, JSON.stringify(def), JSON.stringify(perms), JSON.stringify(conditions), archivedBy);
  if (!(await deleteCustomField(workspaceId, id))) {
    // Otro admin la borró en el medio: no queda nada que restaurar.
    await db.prepare('DELETE FROM crm_custom_fields_archived WHERE id = ? AND user_id = ?').run(id, workspaceId);
    return null;
  }
  return def;
}

export type RestoreResult = { ok: true; field: CrmCustomFieldRow } | { ok: false; code: 'not_found' | 'name_taken' };

/**
 * Restaura una propiedad archivada con su id, permisos y reglas. Si ya hay
 * otra propiedad del objeto con ese nombre interno, no se restaura
 * ('name_taken'): las dos leerían el mismo valor. Si era de valor único y
 * mientras tanto quedaron valores repetidos, vuelve sin la regla.
 */
export async function restoreArchivedField(workspaceId: string, id: string, db: Db = getDb()): Promise<RestoreResult> {
  const archived = (await db.prepare('SELECT * FROM crm_custom_fields_archived WHERE id = ? AND user_id = ?').get(id, workspaceId)) as
    | ArchivedRow
    | undefined;
  if (!archived) return { ok: false, code: 'not_found' };
  // El objeto propio se borró: sus propiedades ya no tienen dónde vivir.
  const obj = /^obj:(.+)$/.exec(archived.entity);
  if (obj && !(await getObject(workspaceId, obj[1], db))) return { ok: false, code: 'not_found' };
  const taken = await db
    .prepare('SELECT 1 FROM crm_custom_fields WHERE user_id = ? AND entity = ? AND name = ? LIMIT 1')
    .get(workspaceId, archived.entity, archived.name);
  if (taken) return { ok: false, code: 'name_taken' };

  const def = parseJson<Record<string, unknown>>(archived.row, {});
  // Solo las columnas que la tabla tiene hoy (una propiedad archivada antes de una migración nueva toma el default).
  const cols = ((await db.prepare("SELECT name FROM pragma_table_info('crm_custom_fields')").all()) as Array<{ name: string }>).map((c) => c.name);
  const values: Record<string, unknown> = { ...def, id, user_id: workspaceId, entity: archived.entity, name: archived.name };
  if (values.is_unique && isUniqueEntity(archived.entity) && (await hasDuplicateValues(workspaceId, archived.entity, { name: archived.name, type: String(values.type ?? 'text') }, db))) {
    values.is_unique = 0;
  }
  const keys = cols.filter((c) => values[c] !== undefined && values[c] !== null);
  await db
    .prepare(`INSERT INTO crm_custom_fields (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`)
    .run(...keys.map((k) => values[k] as string | number));

  for (const p of parseJson<Array<{ id: string; subject: string; access: string }>>(archived.perms, [])) {
    await db
      .prepare('INSERT OR IGNORE INTO crm_field_permissions (id, user_id, field_id, subject, access) VALUES (?, ?, ?, ?, ?)')
      .run(p.id, workspaceId, id, p.subject, p.access);
  }
  for (const r of parseJson<Array<Record<string, string | null>>>(archived.conditions, [])) {
    await db
      .prepare(
        `INSERT OR IGNORE INTO crm_property_conditions (id, user_id, entity, controller, controller_values, dependent, dependent_options)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(r.id, workspaceId, archived.entity, r.controller, r.controller_values ?? '[]', r.dependent, r.dependent_options ?? null);
  }
  await db.prepare('DELETE FROM crm_custom_fields_archived WHERE id = ? AND user_id = ?').run(id, workspaceId);
  // Una calculada se vuelve a llenar; una fórmula que la leía vuelve a tener su dato.
  await syncCalcState(workspaceId, db);
  const field = (await db.prepare('SELECT * FROM crm_custom_fields WHERE id = ?').get(id)) as CrmCustomFieldRow;
  return { ok: true, field };
}

/** Borra para siempre una propiedad archivada. */
export async function purgeArchivedField(workspaceId: string, id: string, db: Db = getDb()): Promise<{ label: string; entity: string } | null> {
  const row = (await db.prepare('SELECT label, entity FROM crm_custom_fields_archived WHERE id = ? AND user_id = ?').get(id, workspaceId)) as
    | { label: string; entity: string }
    | undefined;
  if (!row) return null;
  await db.prepare('DELETE FROM crm_custom_fields_archived WHERE id = ? AND user_id = ?').run(id, workspaceId);
  return row;
}

/**
 * Borra para siempre las propiedades archivadas hace más de ARCHIVE_RETENTION_DAYS,
 * de todos los workspaces (lo corre el tick por hora). Igual que borrar del archivo
 * a mano: se va la definición con sus permisos y reglas guardados. Un DELETE por
 * fecha: dos ticks a la vez no borran nada dos veces. Devuelve cuántas borró.
 */
export async function purgeExpiredArchivedProperties(now: Date = new Date(), db: Db = getDb()): Promise<number> {
  const cutoff = new Date(now.getTime() - ARCHIVE_RETENTION_DAYS * 86_400_000).toISOString().slice(0, 19).replace('T', ' ');
  return (await db.prepare('DELETE FROM crm_custom_fields_archived WHERE archived_at < ?').run(cutoff)).changes;
}

const USAGE_TABLES: Record<string, string> = {
  contacts: 'crm_contacts',
  companies: 'crm_companies',
  deals: 'crm_deals',
  leads: 'crm_leads',
  tickets: 'crm_tickets',
};

const SAFE_NAME = /^[A-Za-z0-9_-]{1,100}$/;

/**
 * Cuántos registros tienen un valor en cada propiedad (id de la propiedad →
 * cantidad). Cuenta todo el workspace: es para owners y admins. Las
 * calculadas cuentan lo que guardó el último recálculo.
 */
export async function customFieldUsage(
  workspaceId: string,
  fields: Array<Pick<CrmCustomFieldRow, 'id' | 'entity' | 'name'>>,
  db: Db = getDb(),
): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  const byEntity = new Map<string, typeof fields>();
  for (const f of fields) {
    if (!SAFE_NAME.test(f.name)) continue;
    byEntity.set(f.entity, [...(byEntity.get(f.entity) ?? []), f]);
  }
  for (const [entity, list] of byEntity) {
    const obj = /^obj:([A-Za-z0-9-]{1,64})$/.exec(entity);
    const table = obj ? 'crm_object_records' : USAGE_TABLES[entity];
    if (!table) continue;
    const names = [...new Set(list.map((f) => f.name))];
    // Un valor cuenta si no es vacío: ni null, ni '', ni una lista vacía.
    const sums = names.map((n, i) => {
      const path = `'$."${n}"'`;
      return `SUM(CASE WHEN json_type(custom, ${path}) IS NOT NULL AND json_type(custom, ${path}) != 'null' AND json_extract(custom, ${path}) NOT IN ('', '[]') THEN 1 ELSE 0 END) AS c${i}`;
    });
    const where = obj ? 'user_id = ? AND object_id = ? AND json_valid(custom)' : 'user_id = ? AND json_valid(custom)';
    const args = obj ? [workspaceId, obj[1]] : [workspaceId];
    const row = (await db.prepare(`SELECT ${sums.join(', ')} FROM ${table} WHERE ${where}`).get(...args)) as Record<string, number | null> | undefined;
    for (const f of list) out[f.id] = Number(row?.[`c${names.indexOf(f.name)}`] ?? 0);
  }
  return out;
}
