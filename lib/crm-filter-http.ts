/**
 * CRM: el filtro avanzado de un pedido HTTP (query param `filters`), para las
 * rutas de sesión, la API v1 y el export. Valida contra las propiedades que
 * ve quien pide: las de fábrica del objeto más las propias que no tiene ocultas.
 */
import { CRM_FILTER_FIELDS } from './crm';
import { filterTypeFor } from './crm-custom-fields';
import { FIELD_ENTITY, fieldAccessFor, scoreSqlRules, type FieldViewer, type VisibleScoreRules } from './crm-field-perms';
import { compileRule, FilterError, parseStrictFilter, type FilterEnv, type FilterFieldType, type FilterModel } from './crm-filters';
import { ASSOC_KINDS_OF, MAX_FILTER_GROUPS, MAX_GROUP_RULES, parseFilterModel, RECORD_ASSOC_KINDS, sanitizeFilterModel, type AssocFilterKind, type FilterFieldShape } from './crm-filter-model';
import { listObjects, objectEntity, recordFilterFields } from './crm-objects';
import type { OwnerScope } from './crm-visibility';
import { isValidTimeZone } from './user-tz';

export type FilterEntity = keyof typeof CRM_FILTER_FIELDS;

export interface RequestFilter {
  /** undefined = el pedido no trae filtro. */
  filters?: FilterModel;
  customTypes?: Record<string, FilterFieldType>;
  filterEnv?: FilterEnv & { strictCustom: true };
  /**
   * Contactos, para quien tiene campos ocultos: las reglas de score que ve. El
   * orden y los filtros por score usan su total (ContactFilter.scoreRules),
   * también sin `filters` en el pedido.
   */
  scoreRules?: VisibleScoreRules;
}

/**
 * Tipos de las propiedades propias que quien pide ve en cada objeto asociado
 * del listado (FilterEnv.assocCustomTypes).
 */
export async function assocCustomTypesFor(viewer: FieldViewer, entity: FilterEntity | 'records'): Promise<Record<string, Record<string, FilterFieldType>>> {
  const out: Record<string, Record<string, FilterFieldType>> = {};
  const kinds: readonly AssocFilterKind[] = entity === 'records' ? RECORD_ASSOC_KINDS : ASSOC_KINDS_OF[entity];
  // Los objetos propios del workspace van como `obj:<id>` (la entidad de sus propiedades).
  const objectKinds = (await listObjects(viewer.workspaceId)).map((o) => objectEntity(o.id));
  await Promise.all(
    [...kinds.map((kind) => [kind, FIELD_ENTITY[kind]] as const), ...objectKinds.map((k) => [k, k] as const)].map(
      async ([kind, fieldEntity]) => {
        const access = await fieldAccessFor(viewer, fieldEntity);
        out[kind] = Object.fromEntries(access.visible.map((d) => [d.name, filterTypeFor(d.type)]));
      },
    ),
  );
  return out;
}

/** Lo mismo, solo si el filtro (JSON) nombra alguna (`assoc.<objeto>.custom:`): si no, no hace falta leerlas. */
export async function assocCustomTypesIfNamed(
  viewer: FieldViewer,
  entity: FilterEntity | 'records',
  raw: string | null | undefined,
): Promise<Record<string, Record<string, FilterFieldType>> | undefined> {
  return raw && /assoc\.([a-z]+|obj:[A-Za-z0-9-]{1,64})\.custom:/.test(raw) ? assocCustomTypesFor(viewer, entity) : undefined;
}

/** Largo máximo del JSON del filtro en la URL. */
const MAX_FILTER_PARAM = 16_000;

/**
 * Lee y valida `filters`. `{ error: true }` si el JSON está roto, pasa los
 * límites o nombra una propiedad u operador que no existe (o que quien pide no
 * ve): la ruta responde 400 en vez de devolver una lista sin filtrar.
 */
export async function requestFilter(
  sp: URLSearchParams,
  entity: FilterEntity,
  who: { viewer: FieldViewer; viewerId: string; timeZone?: string | null },
): Promise<RequestFilter | { error: true }> {
  const raw = sp.get('filters');
  if (raw && raw.length > MAX_FILTER_PARAM) return { error: true };
  const access = raw || entity === 'contacts' ? await fieldAccessFor(who.viewer, entity) : null;
  const scoreRules = entity === 'contacts' && access ? scoreSqlRules(access.hidden) : undefined;
  const score = scoreRules ? { scoreRules } : {};
  if (!raw || !access) return score;
  const tz = who.timeZone && who.timeZone.length <= 64 && isValidTimeZone(who.timeZone) ? who.timeZone : 'UTC';
  const visible = access.visible;
  const customTypes: Record<string, FilterFieldType> = Object.fromEntries(visible.map((d) => [d.name, filterTypeFor(d.type)]));
  const assocCustomTypes = await assocCustomTypesIfNamed(who.viewer, entity, raw);
  const filterEnv = { viewerId: who.viewerId, timeZone: tz, strictCustom: true as const, ...(assocCustomTypes ? { assocCustomTypes } : {}) };
  const { alias, fields } = CRM_FILTER_FIELDS[entity];
  try {
    const filters = parseStrictFilter({ alias, fields, customTypes, ...filterEnv }, raw);
    return { filters, customTypes, filterEnv, ...score };
  } catch (err) {
    if (err instanceof FilterError) return { error: true };
    throw err;
  }
}

/**
 * El filtro avanzado de un listado (el de la URL o el de la vista guardada),
 * leído igual por la página y por "Seleccionar todos los que coinciden" y
 * "Exportar la vista" (lib/crm-list-matching.ts), así los tres aplican las
 * mismas reglas. A diferencia de `requestFilter` (la API, que responde 400),
 * acá una regla que no se puede aplicar (una propiedad borrada, un campo que
 * quien mira tiene oculto, un valor incompleto) se descarta en silencio, como
 * siempre hizo la página: un link viejo sigue abriendo.
 *
 * `shapes`: las propiedades que ofrece el panel de filtros de la página (los
 * chips muestran solo lo que se aplica). Sin `shapes`, cuenta lo que el
 * server sabe compilar para quien mira.
 */
export function listFilterModel(
  raw: string | null | undefined,
  entity: FilterEntity,
  opts: { customTypes: Record<string, FilterFieldType>; env: FilterEnv & { strictCustom?: boolean }; shapes?: Record<string, FilterFieldShape> },
): FilterModel {
  const parsed = parseFilterModel(raw);
  const model = opts.shapes ? sanitizeFilterModel(parsed, opts.shapes) : parsed;
  const { alias, fields } = CRM_FILTER_FIELDS[entity];
  const ctx = { alias, fields, customTypes: opts.customTypes, ...opts.env };
  const groups = model.groups
    .slice(0, MAX_FILTER_GROUPS)
    .map((g) => ({ rules: g.rules.slice(0, MAX_GROUP_RULES).filter((rule) => compileRule(ctx, rule) !== null) }))
    .filter((g) => g.rules.length > 0);
  return { v: 1, groups };
}

/**
 * El filtro avanzado ya listo para un listado (`filters`, `customTypes` y
 * `filterEnv` de su filtro de lib/crm-*.ts), leído como listFilterModel: lo
 * usan "Exportar la vista" de tickets y leads, así el archivo trae lo mismo
 * que la tabla. Sin reglas aplicables, `filters` queda vacío.
 */
export async function listFilterFor(
  viewer: FieldViewer,
  entity: FilterEntity,
  raw: string | null | undefined,
  who: { viewerId: string; timeZone: string },
): Promise<{ filters?: FilterModel; customTypes: Record<string, FilterFieldType>; filterEnv: FilterEnv & { strictCustom: true } }> {
  const access = await fieldAccessFor(viewer, entity);
  const customTypes: Record<string, FilterFieldType> = Object.fromEntries(access.visible.map((d) => [d.name, filterTypeFor(d.type)]));
  const assocCustomTypes = await assocCustomTypesIfNamed(viewer, entity, raw);
  const filterEnv = { viewerId: who.viewerId, timeZone: who.timeZone, strictCustom: true as const, ...(assocCustomTypes ? { assocCustomTypes } : {}) };
  const model = listFilterModel(raw, entity, { customTypes, env: filterEnv });
  return { filters: model.groups.length ? model : undefined, customTypes, filterEnv };
}

/**
 * El filtro avanzado del listado de un objeto propio (alias r, lib/crm-objects.ts
 * recordFilterFields), leído como listFilterModel: lo usan la página, la ruta
 * de sesión y "Exportar la vista", así los tres aplican las mismas reglas. Un
 * link viejo con la lista plana de reglas sigue abriendo (cleanFilterModel la
 * toma como un grupo). Sin reglas aplicables, `filters` queda vacío.
 */
export async function objectListFilterFor(
  viewer: FieldViewer,
  objectId: string,
  raw: string | null | undefined,
  who: { viewerId: string; timeZone: string; scope: OwnerScope | undefined; shapes?: Record<string, FilterFieldShape> },
): Promise<{ filters?: FilterModel; model: FilterModel; customTypes: Record<string, FilterFieldType>; filterEnv: FilterEnv & { strictCustom: true } }> {
  const access = await fieldAccessFor(viewer, objectEntity(objectId));
  const customTypes: Record<string, FilterFieldType> = Object.fromEntries(access.visible.map((d) => [d.name, filterTypeFor(d.type)]));
  const assocCustomTypes = await assocCustomTypesIfNamed(viewer, 'records', raw);
  const filterEnv = { viewerId: who.viewerId, timeZone: who.timeZone, strictCustom: true as const, ...(assocCustomTypes ? { assocCustomTypes } : {}) };
  const parsed = parseFilterModel(raw);
  const clean = who.shapes ? sanitizeFilterModel(parsed, who.shapes) : parsed;
  const ctx = { alias: 'r', fields: recordFilterFields(who.scope), customTypes, ...filterEnv };
  const groups = clean.groups
    .slice(0, MAX_FILTER_GROUPS)
    .map((g) => ({ rules: g.rules.slice(0, MAX_GROUP_RULES).filter((rule) => compileRule(ctx, rule) !== null) }))
    .filter((g) => g.rules.length > 0);
  const model: FilterModel = { v: 1, groups };
  return { filters: groups.length ? model : undefined, model, customTypes, filterEnv };
}

/**
 * Lo mismo que requestFilter para el listado de un objeto propio en la API v1
 * (`filters`, alias r): `{ error: true }` si el JSON está roto, pasa los
 * límites o nombra una propiedad u operador que no existe o que quien pide no ve.
 */
export async function requestObjectFilter(
  sp: URLSearchParams,
  objectId: string,
  who: { viewer: FieldViewer; viewerId: string; timeZone?: string | null; scope: OwnerScope | undefined },
): Promise<Pick<RequestFilter, 'filters' | 'customTypes' | 'filterEnv'> | { error: true }> {
  const raw = sp.get('filters');
  if (!raw) return {};
  if (raw.length > MAX_FILTER_PARAM) return { error: true };
  const tz = who.timeZone && who.timeZone.length <= 64 && isValidTimeZone(who.timeZone) ? who.timeZone : 'UTC';
  const access = await fieldAccessFor(who.viewer, objectEntity(objectId));
  const customTypes: Record<string, FilterFieldType> = Object.fromEntries(access.visible.map((d) => [d.name, filterTypeFor(d.type)]));
  const assocCustomTypes = await assocCustomTypesIfNamed(who.viewer, 'records', raw);
  const filterEnv = { viewerId: who.viewerId, timeZone: tz, strictCustom: true as const, ...(assocCustomTypes ? { assocCustomTypes } : {}) };
  try {
    const filters = parseStrictFilter({ alias: 'r', fields: recordFilterFields(who.scope), customTypes, ...filterEnv }, raw);
    return { filters, customTypes, filterEnv };
  } catch (err) {
    if (err instanceof FilterError) return { error: true };
    throw err;
  }
}
