/**
 * CRM: modelo de los filtros avanzados (puro, sin DB: lo usan server y client).
 *
 * Un filtro es una lista de grupos. Dentro de un grupo las reglas se cruzan
 * (Y); entre grupos se suman (O), como los "Advanced filters" de HubSpot.
 *
 *   { "v": 1, "groups": [
 *       { "rules": [ { "f": "lifecycle", "o": "is", "v": ["lead", "customer"] },
 *                    { "f": "created", "o": "last_days", "v": "30" } ] },
 *       { "rules": [ { "f": "owner", "o": "is", "v": ["me"] } ] } ] }
 *
 * Cada regla: `f` = propiedad (las propias van como `custom:<name>`), `o` =
 * operador, `v` = un valor o una lista de valores, `v2` = el segundo extremo
 * de un "entre". Es la misma regla que ya guardaban las listas dinámicas y los
 * links viejos (`?filters=[{f,o,v}]`): una lista plana de reglas se lee como un
 * solo grupo. El SQL lo arma lib/crm-filters.ts.
 */

export type FilterFieldType = 'text' | 'number' | 'select' | 'date' | 'boolean' | 'multiselect';

/** Regla de una lista plana (listas dinámicas, objetos propios, links viejos): un solo valor. */
export interface FilterRule {
  f: string;
  o: string;
  v?: string;
  v2?: string;
}

/** Regla de un grupo: como FilterRule, con uno o varios valores. */
export interface FilterCond {
  f: string;
  o: string;
  v?: string | string[];
  v2?: string;
  /**
   * Regla sobre una propiedad de asociados (`assoc.<objeto>.<propiedad>`):
   * `all` = la cumplen todos los asociados que quien mira ve (y hay al menos
   * uno); sin valor, alcanza con uno.
   */
  q?: 'all';
}

export interface FilterGroup {
  rules: FilterCond[];
}

export interface FilterModel {
  v: 1;
  groups: FilterGroup[];
}

/**
 * Filtro de una lista dinámica con grupos anidados (como los grupos de
 * filtros de los segmentos de HubSpot): reglas sueltas y grupos, unidos con
 * Y u O (`match`); cada grupo une sus reglas con su propio Y u O. Un grupo es
 * un ítem más del nivel de arriba: "A y (B o C)".
 */
export interface NestedFilter {
  nested: true;
  rules: FilterRule[];
  match: 'all' | 'any';
  groups: Array<{ rules: FilterRule[]; match: 'all' | 'any' }>;
}

/** Grupos anidados de una lista dinámica como máximo. */
export const MAX_LIST_GROUPS = 10;

export const MAX_FILTER_GROUPS = 5;
export const MAX_GROUP_RULES = 20;
export const MAX_RULE_VALUES = 50;
/** Alcanza para `assoc.obj:<uuid>.custom:<name>` (lib/crm-filters.ts CUSTOM_NAME admite hasta 100). */
const MAX_FIELD_LENGTH = 200;
const MAX_OP_LENGTH = 20;
const MAX_VALUE_LENGTH = 500;

export const EMPTY_FILTER: FilterModel = { v: 1, groups: [] };

export type AssocFilterKind = 'company' | 'contact' | 'deal' | 'lead' | 'ticket';

/** Objetos asociados de cada listado, en el orden del panel de filtros. */
export const ASSOC_KINDS_OF: Record<'contacts' | 'companies' | 'deals' | 'tickets' | 'leads', readonly AssocFilterKind[]> = {
  contacts: ['company', 'deal', 'lead', 'ticket'],
  companies: ['contact', 'deal', 'lead', 'ticket'],
  deals: ['company', 'contact', 'lead', 'ticket'],
  tickets: ['contact', 'company', 'deal'],
  leads: ['contact', 'company', 'deal'],
};

/** Objetos de fábrica asociados a un registro de objeto propio (su listado filtra por todos). */
export const RECORD_ASSOC_KINDS: readonly AssocFilterKind[] = ['contact', 'company', 'deal', 'lead', 'ticket'];

/** Propiedad de asociado que admite "todos los asociados" (no las etiquetas ni los recuentos). */
export function assocAllowsAll(field: string): boolean {
  return /^assoc\.([a-z]+|obj:[A-Za-z0-9-]{1,64})\./.test(field) && !/\.(label|count)$/.test(field);
}

/**
 * Registros de un objeto propio asociados (`assoc.obj:<objectId>.<propiedad>`):
 * el objeto va en la clave porque cada workspace define los suyos. Admiten
 * estas propiedades de fábrica, las propias (`custom:<name>`, con
 * FilterEnv.assocCustomTypes['obj:<id>']) y la cantidad (`count`). El SQL lo
 * arma lib/crm.ts (OBJECT_ASSOC_LINKS) con el id en lugar de OBJECT_ASSOC_ID.
 */
export const OBJECT_ASSOC_KEYS = ['name', 'owner', 'created', 'updated'] as const;

/** Lo que va en lugar del id del objeto en las definiciones de plantilla (`assoc.obj:*.<propiedad>`). */
export const OBJECT_ASSOC_ID = '__OBJ__';

/** Clave de una propiedad de los registros asociados de un objeto propio. */
export function objectAssocKey(objectId: string, prop: string): string {
  return `assoc.obj:${objectId}.${prop}`;
}

/** El objeto y la propiedad de `assoc.obj:<id>.<prop>`, o null si la clave no es de un objeto propio. */
export function parseObjectAssocKey(field: string): { objectId: string; prop: string } | null {
  const m = /^assoc\.obj:([A-Za-z0-9-]{1,64})\.(.+)$/.exec(field);
  return m ? { objectId: m[1], prop: m[2] } : null;
}

/**
 * Propiedades de fábrica de un registro asociado que admite el filtro
 * avanzado (`assoc.<objeto>.<propiedad>`), como "Filtrar por propiedades de
 * registros asociados" de HubSpot: la industria de la empresa de un contacto,
 * la etapa de los deals de una empresa, el cargo de los contactos de un deal.
 * Además: las propiedades propias del asociado (`assoc.<objeto>.custom:<name>`),
 * cuántos asociados tiene (`assoc.<objeto>.count`) y la etiqueta del vínculo
 * (`assoc.<objeto>.label`). Los leads asociados son los del contacto, la
 * empresa o el deal (el que salió de convertir el lead). Los tickets
 * asociados son los del contacto o la empresa (el principal y los demás
 * vínculos) y los del deal. El SQL lo arma lib/crm.ts (ASSOC_LINKS).
 */
export const ASSOC_FILTER_KEYS: Record<AssocFilterKind, readonly string[]> = {
  company: ['name', 'domain', 'industry', 'lifecycle', 'companyType', 'city', 'country', 'employees', 'annualRevenue', 'owner', 'created'],
  contact: ['name', 'email', 'jobTitle', 'lifecycle', 'leadStatus', 'source', 'city', 'country', 'owner', 'created'],
  deal: ['name', 'amount', 'pipeline', 'stage', 'status', 'priority', 'closeDate', 'owner', 'created'],
  lead: ['name', 'stage', 'status', 'source', 'owner', 'created'],
  ticket: ['name', 'pipeline', 'stage', 'status', 'priority', 'source', 'owner', 'created', 'closedAt'],
};

/** Valores especiales de una propiedad de owner: quien mira y los registros sin owner. */
export const OWNER_ME = 'me';
export const OWNER_UNASSIGNED = 'unassigned';

/** Períodos relativos de una fecha (sin valor): se calculan en la zona horaria de quien mira. */
export const DATE_PERIOD_OPS = [
  'today',
  'yesterday',
  'this_week',
  'last_week',
  'next_week',
  'this_month',
  'last_month',
  'next_month',
  'this_quarter',
  'last_quarter',
  'this_year',
  'last_year',
] as const;
export type DatePeriodOp = (typeof DATE_PERIOD_OPS)[number];

/** Operadores de fecha que llevan una cantidad de días. */
export const DATE_DAYS_OPS = ['last_days', 'next_days', 'less_days_ago', 'more_days_ago'] as const;

/** Operadores que se ofrecen por tipo de propiedad. */
export const FILTER_OPS: Record<FilterFieldType, readonly string[]> = {
  text: ['equals', 'not_equals', 'contains', 'not_contains', 'starts', 'ends', 'known', 'unknown'],
  number: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between', 'known', 'unknown'],
  date: ['on', 'before', 'after', 'between', ...DATE_DAYS_OPS, ...DATE_PERIOD_OPS, 'known', 'unknown'],
  select: ['is', 'isnot', 'known', 'unknown'],
  multiselect: ['is', 'isnot', 'all', 'known', 'unknown'],
  boolean: ['true', 'false', 'unknown'],
};

export const DEFAULT_FILTER_OP: Record<FilterFieldType, string> = {
  text: 'contains',
  number: 'eq',
  date: 'last_days',
  select: 'is',
  multiselect: 'is',
  boolean: 'true',
};

/**
 * Qué valor lleva un operador: ninguno, uno, dos (entre), varios (cualquiera
 * de / ninguno de) o una cantidad de días.
 */
export type OpArity = 'none' | 'one' | 'two' | 'many' | 'days';

export function opArity(type: FilterFieldType, op: string): OpArity {
  if (op === 'known' || op === 'unknown') return 'none';
  if (type === 'boolean') return op === 'is' || op === 'isnot' ? 'one' : 'none';
  if (type === 'date') {
    if ((DATE_PERIOD_OPS as readonly string[]).includes(op)) return 'none';
    if ((DATE_DAYS_OPS as readonly string[]).includes(op)) return 'days';
    return op === 'between' ? 'two' : 'one';
  }
  if (type === 'number') return op === 'between' ? 'two' : 'one';
  return 'many';
}

/** Los valores de una regla como lista, sin vacíos ni repetidos. */
export function ruleValues(rule: Pick<FilterCond, 'v'>): string[] {
  const raw = Array.isArray(rule.v) ? rule.v : rule.v === undefined ? [] : [rule.v];
  const out: string[] = [];
  for (const item of raw) {
    const s = typeof item === 'string' ? item.trim() : '';
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** 'YYYY-MM-DD' que existe en el calendario. */
export function isIsoDay(v: unknown): v is string {
  if (typeof v !== 'string' || !ISO_DAY.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Días de un operador relativo: entero de 1 a 3650. */
export function parseDays(v: unknown): number | null {
  if (typeof v !== 'string' || !/^\d{1,4}$/.test(v.trim())) return null;
  const n = Number(v.trim());
  return n >= 1 && n <= 3650 ? n : null;
}

/** ¿La regla tiene lo que su operador necesita? (el editor la aplica solo si está completa). */
export function isRuleComplete(type: FilterFieldType, rule: FilterCond, ops: readonly string[] = FILTER_OPS[type]): boolean {
  if (!ops.includes(rule.o)) return false;
  const values = ruleValues(rule);
  const first = values[0] ?? '';
  switch (opArity(type, rule.o)) {
    case 'none':
      return true;
    case 'days':
      return parseDays(first) !== null;
    case 'many':
      return values.length > 0;
    case 'one':
      if (type === 'date') return isIsoDay(first);
      if (type === 'number') return first !== '' && Number.isFinite(Number(first));
      return first !== '';
    case 'two': {
      const second = (rule.v2 ?? '').trim();
      if (type === 'date') return isIsoDay(first) && isIsoDay(second);
      return first !== '' && second !== '' && Number.isFinite(Number(first)) && Number.isFinite(Number(second));
    }
  }
}

function cleanCond(raw: unknown): FilterCond | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.f !== 'string' || typeof r.o !== 'string' || !r.f.trim() || !r.o.trim()) return null;
  const out: FilterCond = { f: r.f.trim().slice(0, MAX_FIELD_LENGTH), o: r.o.trim().slice(0, MAX_OP_LENGTH) };
  if (typeof r.v === 'string') out.v = r.v.slice(0, MAX_VALUE_LENGTH);
  else if (Array.isArray(r.v)) {
    out.v = r.v
      .filter((x): x is string => typeof x === 'string')
      .slice(0, MAX_RULE_VALUES)
      .map((x) => x.slice(0, MAX_VALUE_LENGTH));
  }
  if (typeof r.v2 === 'string') out.v2 = r.v2.slice(0, MAX_VALUE_LENGTH);
  if (r.q === 'all' && assocAllowsAll(out.f)) out.q = 'all';
  return out;
}

function cleanRules(raw: unknown): FilterCond[] {
  if (!Array.isArray(raw)) return [];
  const out: FilterCond[] = [];
  for (const item of raw.slice(0, MAX_GROUP_RULES)) {
    const cond = cleanCond(item);
    if (cond) out.push(cond);
  }
  return out;
}

/**
 * Lee un filtro ya parseado de JSON: el modelo con grupos o la lista plana de
 * antes (un solo grupo). Lo que no tiene forma de regla se descarta; los
 * grupos que quedan vacíos también.
 */
export function cleanFilterModel(value: unknown): FilterModel {
  let groups: FilterGroup[] = [];
  if (Array.isArray(value)) {
    groups = [{ rules: cleanRules(value) }];
  } else if (typeof value === 'object' && value !== null) {
    const raw = (value as Record<string, unknown>).groups;
    if (Array.isArray(raw)) {
      groups = raw.slice(0, MAX_FILTER_GROUPS).map((g) => ({
        rules: cleanRules(Array.isArray(g) ? g : typeof g === 'object' && g !== null ? (g as Record<string, unknown>).rules : null),
      }));
    }
  }
  return { v: 1, groups: groups.filter((g) => g.rules.length > 0) };
}

/** Lee el query param `filters` (JSON). Ante cualquier corrupción devuelve el filtro vacío. */
export function parseFilterModel(raw: string | null | undefined): FilterModel {
  if (!raw) return { v: 1, groups: [] };
  try {
    return cleanFilterModel(JSON.parse(raw));
  } catch {
    return { v: 1, groups: [] };
  }
}

/** El filtro como texto para la URL o para guardar; '' si no tiene reglas. */
export function serializeFilterModel(model: FilterModel): string {
  const groups = model.groups.filter((g) => g.rules.length > 0);
  if (!groups.length) return '';
  return JSON.stringify({ v: 1, groups });
}

export function countFilterRules(model: FilterModel): number {
  return model.groups.reduce((n, g) => n + g.rules.length, 0);
}

/** Lo que el editor necesita saber de una propiedad para validar sus reglas. */
export interface FilterFieldShape {
  type: FilterFieldType;
  /** Operadores que admite, si no son todos los de su tipo (tags, listas, tramos de score). */
  ops?: readonly string[];
}

/**
 * Deja solo las reglas de propiedades conocidas, con un operador de esa
 * propiedad y su valor completo. Así los chips y la tabla muestran lo mismo:
 * una regla que el server ignoraría no aparece como activa.
 */
export function sanitizeFilterModel(model: FilterModel, fields: Record<string, FilterFieldShape>): FilterModel {
  const groups: FilterGroup[] = [];
  for (const group of model.groups.slice(0, MAX_FILTER_GROUPS)) {
    const rules = group.rules.filter((rule) => {
      const def = Object.prototype.hasOwnProperty.call(fields, rule.f) ? fields[rule.f] : undefined;
      if (!def) return false;
      return isRuleComplete(def.type, rule, legacyOps(def));
    });
    if (rules.length) groups.push({ rules: rules.slice(0, MAX_GROUP_RULES) });
  }
  return { v: 1, groups };
}

/** Los operadores de la propiedad más los que usaban los links viejos para sí/no (is/isnot con 1 o 0). */
function legacyOps(def: FilterFieldShape): readonly string[] {
  const ops = def.ops ?? FILTER_OPS[def.type];
  return def.type === 'boolean' ? [...ops, 'is', 'isnot'] : ops;
}

// ---------- Filtro de una columna (menú del encabezado, C4) ----------

/**
 * Cómo filtra hoy una propiedad, para el filtro de su columna:
 * - `none`: ninguna regla la nombra;
 * - `simple`: una sola regla, la misma en todos los grupos (lo que deja el
 *   filtro de columna: una condición Y con todo lo demás), y la columna la edita;
 * - `complex`: algo que una columna no puede mostrar sin cambiar el sentido del
 *   filtro (está en algunos grupos y no en otros, distinta entre grupos, o dos
 *   reglas en un grupo, como un mínimo y un máximo): se edita en Filtros avanzados.
 */
export type FieldRuleState = { kind: 'none' } | { kind: 'simple'; rule: FilterCond } | { kind: 'complex' };

export function fieldRuleState(model: FilterModel, field: string): FieldRuleState {
  let rule: FilterCond | undefined;
  let missing = false;
  for (const g of model.groups) {
    const own = g.rules.filter((r) => r.f === field);
    if (own.length > 1) return { kind: 'complex' };
    if (own.length === 0) {
      missing = true;
      continue;
    }
    if (rule && JSON.stringify(rule) !== JSON.stringify(own[0])) return { kind: 'complex' };
    rule = own[0];
  }
  if (!rule) return { kind: 'none' };
  return missing ? { kind: 'complex' } : { kind: 'simple', rule };
}

/** La regla que muestra el filtro de la columna (solo si es `simple`). */
export function fieldRule(model: FilterModel, field: string): FilterCond | undefined {
  const state = fieldRuleState(model, field);
  return state.kind === 'simple' ? state.rule : undefined;
}

/**
 * El filtro con `cond` como la regla de su propiedad, una condición Y con
 * todo lo demás: va en cada grupo ((A O B) Y C = (A Y C) O (B Y C)), en lugar
 * de la que tenía. `null` la quita de todos; si un grupo queda vacío, ese
 * grupo ya aceptaba todo, y el filtro entero también. `null` si el cambio no
 * se puede hacer así: la propiedad filtra de una forma que la columna no
 * muestra (`complex`) o un grupo no tiene lugar para otra regla.
 */
export function setFieldRule(model: FilterModel, field: string, cond: FilterCond | null): FilterModel | null {
  if (fieldRuleState(model, field).kind === 'complex') return null;
  const base = model.groups.length ? model.groups : [{ rules: [] }];
  const groups: FilterGroup[] = [];
  for (const g of base.slice(0, MAX_FILTER_GROUPS)) {
    const rest = g.rules.filter((r) => r.f !== field);
    if (!cond) {
      // Sin esta regla el grupo no pide nada: acepta todo, y con un O, el filtro entero.
      if (!rest.length) return { v: 1, groups: [] };
      groups.push({ rules: rest });
      continue;
    }
    if (rest.length >= MAX_GROUP_RULES) return null;
    groups.push({ rules: [...rest, { ...cond, f: field }] });
  }
  return { v: 1, groups };
}
