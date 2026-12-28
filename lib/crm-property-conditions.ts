/**
 * CRM — lógica condicional de propiedades: guardar y leer las reglas.
 * Server-only. Lo puro (evaluar, validar) está en
 * lib/crm-property-conditions-shared.ts.
 *
 * Privacidad: quien no es owner/admin recibe solo las reglas cuya
 * controladora y dependiente puede ver (permisos por campo,
 * lib/crm-field-perms.ts). Una regla sobre una controladora oculta no sale:
 * sus valores y el hecho de que la dependiente aparezca dirían algo del valor
 * que la persona no ve.
 */
import { getDb, type CrmCustomFieldRow, type Db } from './db';
import { fieldAccessFor, isUnrestricted, type FieldViewer } from './crm-field-perms';
import { fieldOptions } from './crm-custom-fields';
import {
  checkCondition,
  rulesForVisible,
  type ClientCondition,
  type ConditionEntity,
  type ConditionError,
  type PropertyCondition,
} from './crm-property-conditions-shared';

interface ConditionRow {
  id: string;
  user_id: string;
  entity: string;
  controller: string;
  controller_values: string;
  dependent: string;
  dependent_options: string | null;
  created_at: string;
}

function parseList(json: string | null): string[] | null {
  if (json === null) return null;
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function toCondition(r: ConditionRow): PropertyCondition {
  const options = parseList(r.dependent_options);
  return {
    id: r.id,
    entity: r.entity,
    controller: r.controller,
    values: parseList(r.controller_values) ?? [],
    dependent: r.dependent,
    options: options && options.length ? options : null,
  };
}

/** Reglas del workspace (de un objeto, o de todos), en el orden en que se crearon. Sin filtrar por persona. */
export async function listConditions(workspaceId: string, entity?: string, db: Db = getDb()): Promise<PropertyCondition[]> {
  const rows = (entity
    ? await db
        .prepare('SELECT * FROM crm_property_conditions WHERE user_id = ? AND entity = ? ORDER BY created_at ASC, rowid ASC')
        .all(workspaceId, entity)
    : await db.prepare('SELECT * FROM crm_property_conditions WHERE user_id = ? ORDER BY created_at ASC, rowid ASC').all(workspaceId)) as ConditionRow[];
  return rows.map(toCondition);
}

async function entityDefs(workspaceId: string, entity: string, db: Db): Promise<CrmCustomFieldRow[]> {
  return (await db
    .prepare('SELECT * FROM crm_custom_fields WHERE user_id = ? AND entity = ? ORDER BY position ASC, label ASC')
    .all(workspaceId, entity)) as CrmCustomFieldRow[];
}

/**
 * Reglas de un objeto para esta persona (ficha, vista previa, alta): solo
 * las de propiedades que existen y que ve. `visibleNames`: si ya se leyeron
 * sus permisos (fieldAccessFor), los nombres que ve; evita releerlos.
 */
export async function conditionsForViewer(
  viewer: FieldViewer,
  entity: string,
  opts: { visibleNames?: ReadonlySet<string> } = {},
  db: Db = getDb(),
): Promise<ClientCondition[]> {
  const rules = await listConditions(viewer.workspaceId, entity, db);
  if (!rules.length) return [];
  let visible = opts.visibleNames;
  if (!visible) {
    visible = isUnrestricted(viewer)
      ? new Set((await entityDefs(viewer.workspaceId, entity, db)).map((d) => d.name))
      : new Set((await fieldAccessFor(viewer, entity, db)).visible.map((d) => d.name));
  }
  return rulesForVisible(rules, visible).map(({ controller, values, dependent, options }) => ({ controller, values, dependent, options }));
}

export interface ConditionInput {
  entity: ConditionEntity;
  controller: string;
  values: string[];
  dependent: string;
  options?: string[] | null;
}

async function validate(
  workspaceId: string,
  input: ConditionInput,
  exceptId: string | null,
  db: Db,
): Promise<{ ok: true; value: ClientCondition } | { ok: false; error: ConditionError }> {
  const defs = (await entityDefs(workspaceId, input.entity, db)).map((d) => ({ name: d.name, type: d.type, options: fieldOptions(d) }));
  const others = (await listConditions(workspaceId, input.entity, db)).filter((r) => r.id !== exceptId);
  return checkCondition(input, defs, others);
}

/** Alta de una regla (la ruta exige owner/admin). */
export async function createCondition(
  workspaceId: string,
  input: ConditionInput,
  db: Db = getDb(),
): Promise<{ ok: true; row: PropertyCondition } | { ok: false; error: ConditionError }> {
  const checked = await validate(workspaceId, input, null, db);
  if (!checked.ok) return checked;
  const id = crypto.randomUUID();
  const v = checked.value;
  await db
    .prepare(
      `INSERT INTO crm_property_conditions (id, user_id, entity, controller, controller_values, dependent, dependent_options, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%d %H:%M:%f', 'now'))`,
    )
    .run(id, workspaceId, input.entity, v.controller, JSON.stringify(v.values), v.dependent, v.options ? JSON.stringify(v.options) : null);
  return { ok: true, row: { id, entity: input.entity, ...v } };
}

/** Cambia una regla. `not_found` si no es del workspace. */
export async function updateCondition(
  workspaceId: string,
  id: string,
  input: ConditionInput,
  db: Db = getDb(),
): Promise<{ ok: true; row: PropertyCondition } | { ok: false; error: ConditionError | 'not_found' }> {
  const existing = (await db.prepare('SELECT entity FROM crm_property_conditions WHERE id = ? AND user_id = ?').get(id, workspaceId)) as
    | { entity: string }
    | undefined;
  if (!existing || existing.entity !== input.entity) return { ok: false, error: 'not_found' };
  const checked = await validate(workspaceId, input, id, db);
  if (!checked.ok) return checked;
  const v = checked.value;
  await db
    .prepare(
      `UPDATE crm_property_conditions SET controller = ?, controller_values = ?, dependent = ?, dependent_options = ?
       WHERE id = ? AND user_id = ?`,
    )
    .run(v.controller, JSON.stringify(v.values), v.dependent, v.options ? JSON.stringify(v.options) : null, id, workspaceId);
  return { ok: true, row: { id, entity: input.entity, ...v } };
}

export async function deleteCondition(workspaceId: string, id: string, db: Db = getDb()): Promise<boolean> {
  return (await db.prepare('DELETE FROM crm_property_conditions WHERE id = ? AND user_id = ?').run(id, workspaceId)).changes > 0;
}

/** Al borrar una propiedad (sin otra con el mismo nombre) se van las reglas que la usan. */
export async function deleteConditionsForField(workspaceId: string, entity: string, name: string, db: Db = getDb()): Promise<void> {
  await db
    .prepare('DELETE FROM crm_property_conditions WHERE user_id = ? AND entity = ? AND (controller = ? OR dependent = ?)')
    .run(workspaceId, entity, name, name);
}
