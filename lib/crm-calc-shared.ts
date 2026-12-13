/**
 * CRM — propiedades de cálculo y de rollup (HubSpot "calculation properties"
 * y "rollup properties"). Puro: lo usan server (lib/crm-calc.ts) y client
 * (Ajustes › Datos).
 *
 * Una propiedad calculada es un custom field (crm_custom_fields) con `calc`,
 * un JSON con la fórmula. Su valor se guarda en el `custom` del registro como
 * cualquier otro (así la ficha, la tabla, la vista previa, los filtros, el
 * orden y el export lo leen sin cambios), pero nadie lo escribe a mano:
 * lib/crm-calc.ts lo recalcula con SQL cuando cambia algo del workspace.
 *
 * - Cálculo: dos operandos del mismo registro (propiedad numérica o de fecha,
 *   o un número fijo) y una operación: suma, resta, multiplicación, división,
 *   mínimo, máximo o días entre dos fechas. Si falta un operando, queda vacío.
 * - Rollup: sobre los registros asociados de otro objeto (empresas ↔
 *   contactos ↔ deals): cantidad, suma, promedio, mínimo o máximo de una
 *   propiedad; en deals, solo los ganados, perdidos o abiertos si se pide.
 *   El monto de un deal entra convertido a la moneda base del workspace.
 *
 * Un operando nunca es otra propiedad calculada, y un rollup solo lee
 * propiedades comunes o de cálculo (no otro rollup): así no hay ciclos y un
 * solo recálculo (primero los cálculos, después los rollups) alcanza.
 */
import type { CrmCustomFieldType } from './schema/types';

export const CALC_ENTITIES = ['contacts', 'companies', 'deals'] as const;
export type CalcEntity = (typeof CALC_ENTITIES)[number];

export const CALC_OPS = ['add', 'sub', 'mul', 'div', 'min', 'max', 'days'] as const;
export type CalcOp = (typeof CALC_OPS)[number];

export const ROLLUP_AGGS = ['count', 'sum', 'avg', 'min', 'max'] as const;
export type RollupAgg = (typeof ROLLUP_AGGS)[number];

/** Qué deals entran en un rollup sobre deals. */
export const DEAL_FILTERS = ['all', 'open', 'won', 'lost'] as const;
export type DealFilter = (typeof DEAL_FILTERS)[number];

/** Operando: una propiedad (`amount`, `custom:<name>`) o un número fijo. */
export type CalcOperand = { prop: string } | { value: number };

export type CalcSpec =
  | { kind: 'calc'; op: CalcOp; a: CalcOperand; b: CalcOperand }
  | { kind: 'rollup'; target: CalcEntity; agg: RollupAgg; prop?: string; deals?: DealFilter };

export type ValueKind = 'number' | 'date';

/** Propiedades de fábrica que pueden entrar en una fórmula, por objeto. */
export const BUILTIN_CALC_PROPS: Record<CalcEntity, Record<string, { kind: ValueKind; column: string; money?: boolean }>> = {
  contacts: {
    createdAt: { kind: 'date', column: 'created_at' },
  },
  companies: {
    employees: { kind: 'number', column: 'employees' },
    foundedYear: { kind: 'number', column: 'founded_year' },
    annualRevenue: { kind: 'number', column: 'annual_revenue' },
    createdAt: { kind: 'date', column: 'created_at' },
  },
  deals: {
    amount: { kind: 'number', column: 'amount', money: true },
    closeDate: { kind: 'date', column: 'close_date' },
    createdAt: { kind: 'date', column: 'created_at' },
  },
};

/** Objetos asociados que puede leer un rollup de cada objeto. */
export const ROLLUP_TARGETS: Record<CalcEntity, CalcEntity[]> = {
  contacts: ['companies', 'deals'],
  companies: ['contacts', 'deals'],
  deals: ['contacts', 'companies'],
};

const CUSTOM_RE = /^custom:([A-Za-z0-9_-]{1,100})$/;
const MAX_CONST = 1e12;

export function isCalcEntity(v: unknown): v is CalcEntity {
  return typeof v === 'string' && (CALC_ENTITIES as readonly string[]).includes(v);
}

/** Nombre del custom field de una referencia `custom:<name>`; null si es de fábrica. */
export function customRefName(prop: string): string | null {
  const m = CUSTOM_RE.exec(prop);
  return m ? m[1] : null;
}

/** Definición mínima de un campo para validar fórmulas. */
export interface CalcFieldLike {
  name: string;
  type: CrmCustomFieldType | string;
  calc?: string | null;
}

/** Tipo de valor de un custom field para una fórmula (null si no entra). */
export function customValueKind(type: string): ValueKind | null {
  if (type === 'number' || type === 'currency') return 'number';
  if (type === 'date' || type === 'datetime') return 'date';
  return null;
}

function isOperand(v: unknown): v is CalcOperand {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  if (typeof o.prop === 'string') return Object.keys(o).length === 1 && o.prop.length <= 110;
  return typeof o.value === 'number' && Number.isFinite(o.value) && Math.abs(o.value) <= MAX_CONST && Object.keys(o).length === 1;
}

/** JSON de la fila → fórmula; null si está vacío o roto. No valida contra los campos (validateCalcSpec). */
export function parseCalcSpec(raw: unknown): CalcSpec | null {
  let v: unknown = raw;
  if (typeof v === 'string') {
    if (!v.trim()) return null;
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (o.kind === 'calc') {
    if (!(CALC_OPS as readonly string[]).includes(o.op as string) || !isOperand(o.a) || !isOperand(o.b)) return null;
    return { kind: 'calc', op: o.op as CalcOp, a: o.a, b: o.b };
  }
  if (o.kind === 'rollup') {
    if (!isCalcEntity(o.target) || !(ROLLUP_AGGS as readonly string[]).includes(o.agg as string)) return null;
    if (o.prop !== undefined && (typeof o.prop !== 'string' || o.prop.length > 110)) return null;
    if (o.deals !== undefined && !(DEAL_FILTERS as readonly string[]).includes(o.deals as string)) return null;
    const out: CalcSpec = { kind: 'rollup', target: o.target, agg: o.agg as RollupAgg };
    if (o.agg !== 'count' && typeof o.prop === 'string') out.prop = o.prop;
    if (o.target === 'deals' && o.deals && o.deals !== 'all') out.deals = o.deals as DealFilter;
    return out;
  }
  return null;
}

/** ¿Es una propiedad calculada (cálculo o rollup)? */
export function isComputedField(def: { calc?: string | null }): boolean {
  return !!def.calc && def.calc.trim() !== '';
}

/** Tipo de valor de una propiedad de `entity` (de fábrica o propia); null si no existe o no entra. */
export function propKind(
  entity: CalcEntity,
  prop: string,
  defs: ReadonlyArray<CalcFieldLike>,
  allow: 'plain' | 'plain-or-calc',
): ValueKind | null {
  const name = customRefName(prop);
  if (name === null) return BUILTIN_CALC_PROPS[entity][prop]?.kind ?? null;
  const def = defs.find((d) => d.name === name);
  if (!def) return null;
  if (isComputedField(def)) {
    const spec = parseCalcSpec(def.calc);
    // Un rollup puede leer un cálculo (que solo lee propiedades comunes), nunca otro rollup.
    if (allow !== 'plain-or-calc' || spec?.kind !== 'calc') return null;
    return 'number';
  }
  return customValueKind(def.type);
}

export type CalcError =
  | 'calc_invalid'
  | 'calc_operand'
  | 'calc_target'
  | 'calc_prop'
  | 'calc_entity';

/**
 * Valida la fórmula contra los campos de su objeto (`defs`) y, en un rollup,
 * los del objeto asociado (`targetDefs`). Devuelve el tipo de valor que da.
 */
export function validateCalcSpec(
  entity: string,
  spec: CalcSpec,
  defs: ReadonlyArray<CalcFieldLike>,
  targetDefs: ReadonlyArray<CalcFieldLike> = [],
): { ok: true; kind: ValueKind } | { ok: false; error: CalcError } {
  if (!isCalcEntity(entity)) return { ok: false, error: 'calc_entity' };
  if (spec.kind === 'calc') {
    const kinds: Array<ValueKind | 'const'> = [];
    for (const o of [spec.a, spec.b]) {
      if ('value' in o) kinds.push('const');
      else {
        const k = propKind(entity, o.prop, defs, 'plain');
        if (!k) return { ok: false, error: 'calc_operand' };
        kinds.push(k);
      }
    }
    if (kinds.every((k) => k === 'const')) return { ok: false, error: 'calc_operand' };
    if (spec.op === 'days') return kinds.every((k) => k === 'date') ? { ok: true, kind: 'number' } : { ok: false, error: 'calc_operand' };
    return kinds.every((k) => k === 'number' || k === 'const') ? { ok: true, kind: 'number' } : { ok: false, error: 'calc_operand' };
  }
  if (!ROLLUP_TARGETS[entity].includes(spec.target)) return { ok: false, error: 'calc_target' };
  if (spec.agg === 'count') return { ok: true, kind: 'number' };
  if (!spec.prop) return { ok: false, error: 'calc_prop' };
  const k = propKind(spec.target, spec.prop, targetDefs, 'plain-or-calc');
  if (!k) return { ok: false, error: 'calc_prop' };
  if (k === 'date' && (spec.agg === 'sum' || spec.agg === 'avg')) return { ok: false, error: 'calc_prop' };
  return { ok: true, kind: k };
}

/** Nombres de custom fields de los que depende la fórmula, por objeto (para permisos por campo). */
export function calcDependencies(entity: CalcEntity, spec: CalcSpec): Array<{ entity: CalcEntity; name: string }> {
  const out: Array<{ entity: CalcEntity; name: string }> = [];
  if (spec.kind === 'calc') {
    for (const o of [spec.a, spec.b]) {
      const n = 'prop' in o ? customRefName(o.prop) : null;
      if (n) out.push({ entity, name: n });
    }
  } else if (spec.prop) {
    const n = customRefName(spec.prop);
    if (n) out.push({ entity: spec.target, name: n });
  }
  return out;
}

// ---------- SQL ----------

const TABLE: Record<CalcEntity, string> = { contacts: 'crm_contacts', companies: 'crm_companies', deals: 'crm_deals' };

export function calcTable(entity: CalcEntity): string {
  return TABLE[entity];
}

/** Ruta JSON de un custom field ('$."name"'), con el nombre ya validado. */
export function jsonPath(name: string): string {
  return `'$."${name}"'`;
}

/** Monto de un deal en la moneda base (lib/crm-currency.ts baseAmountSql, sin importarlo: esto es puro). */
function baseAmount(alias: string): string {
  const base = `COALESCE((SELECT zcs.base_currency FROM crm_settings zcs WHERE zcs.user_id = ${alias}.user_id), 'USD')`;
  return `(${alias}.amount * CASE WHEN upper(${alias}.currency) = ${base} THEN 1 ELSE COALESCE(
    (SELECT zxr.rate FROM crm_exchange_rates zxr WHERE zxr.user_id = ${alias}.user_id AND zxr.currency = upper(${alias}.currency)), 1) END)`;
}

/**
 * SQL del valor de una propiedad sobre la fila `alias` de `entity`: número o
 * 'YYYY-MM-DD'; NULL si no tiene. `money`: el monto del deal en moneda base.
 */
function propSql(entity: CalcEntity, prop: string, alias: string, kind: ValueKind, opts: { money?: boolean } = {}): string | null {
  const name = customRefName(prop);
  if (name !== null) {
    const p = jsonPath(name);
    return kind === 'number'
      ? `(CASE WHEN json_type(${alias}.custom, ${p}) IN ('integer', 'real') THEN json_extract(${alias}.custom, ${p}) END)`
      : `(CASE WHEN json_type(${alias}.custom, ${p}) = 'text' THEN date(json_extract(${alias}.custom, ${p})) END)`;
  }
  const b = BUILTIN_CALC_PROPS[entity][prop];
  if (!b || b.kind !== kind) return null;
  if (b.money && opts.money) return baseAmount(alias);
  return kind === 'number' ? `${alias}.${b.column}` : `date(${alias}.${b.column})`;
}

function operandSql(entity: CalcEntity, o: CalcOperand, alias: string, kind: ValueKind): string | null {
  if ('value' in o) return Number.isFinite(o.value) ? `(${String(o.value)})` : null;
  return propSql(entity, o.prop, alias, kind);
}

const ROLLUP_JOIN: Record<CalcEntity, Partial<Record<CalcEntity, { table: string; parent: string; target: string }>>> = {
  companies: {
    contacts: { table: 'crm_contact_companies', parent: 'company_id', target: 'contact_id' },
    deals: { table: 'crm_deal_companies', parent: 'company_id', target: 'deal_id' },
  },
  contacts: {
    companies: { table: 'crm_contact_companies', parent: 'contact_id', target: 'company_id' },
    deals: { table: 'crm_deal_contacts', parent: 'contact_id', target: 'deal_id' },
  },
  deals: {
    contacts: { table: 'crm_deal_contacts', parent: 'deal_id', target: 'contact_id' },
    companies: { table: 'crm_deal_companies', parent: 'deal_id', target: 'company_id' },
  },
};

/**
 * Expresión SQL del valor de la propiedad para la fila `alias` de `entity`
 * (el nombre de la tabla en un UPDATE). `kind`: el que dio validateCalcSpec.
 * null si la fórmula no se puede armar (una propiedad de fábrica que no existe).
 * Los nombres ya pasaron por parseCalcSpec (sin comillas ni nada raro).
 */
export function calcValueSql(entity: CalcEntity, spec: CalcSpec, alias: string, kind: ValueKind): string | null {
  if (spec.kind === 'calc') {
    const k: ValueKind = spec.op === 'days' ? 'date' : 'number';
    const a = operandSql(entity, spec.a, alias, k);
    const b = operandSql(entity, spec.b, alias, k);
    if (!a || !b) return null;
    switch (spec.op) {
      case 'add':
        return `round(${a} + ${b}, 4)`;
      case 'sub':
        return `round(${a} - ${b}, 4)`;
      case 'mul':
        return `round(${a} * ${b}, 4)`;
      case 'div':
        return `(CASE WHEN ${b} = 0 THEN NULL ELSE round((1.0 * ${a}) / ${b}, 4) END)`;
      case 'min':
        return `min(${a}, ${b})`;
      case 'max':
        return `max(${a}, ${b})`;
      case 'days':
        return `CAST(julianday(${b}) - julianday(${a}) AS INTEGER)`;
    }
  }
  const join = ROLLUP_JOIN[entity][spec.target];
  if (!join) return null;
  const stage =
    spec.target === 'deals' && spec.deals && spec.deals !== 'all'
      ? spec.deals === 'won'
        ? ' AND COALESCE(zr_s.is_won, 0) = 1'
        : spec.deals === 'lost'
          ? ' AND COALESCE(zr_s.is_lost, 0) = 1'
          : ' AND COALESCE(zr_s.is_won, 0) = 0 AND COALESCE(zr_s.is_lost, 0) = 0'
      : '';
  const from = `FROM ${join.table} zr_a JOIN ${TABLE[spec.target]} zr_t ON zr_t.id = zr_a.${join.target}${
    stage ? ' LEFT JOIN crm_stages zr_s ON zr_s.id = zr_t.stage_id' : ''
  } WHERE zr_a.${join.parent} = ${alias}.id AND zr_t.user_id = ${alias}.user_id${stage}`;
  if (spec.agg === 'count') return `(SELECT COUNT(*) ${from})`;
  if (!spec.prop) return null;
  const v = propSql(spec.target, spec.prop, 'zr_t', kind, { money: true });
  if (!v) return null;
  switch (spec.agg) {
    case 'sum':
      return `(SELECT round(COALESCE(SUM(${v}), 0), 4) ${from})`;
    case 'avg':
      return `(SELECT round(AVG(${v}), 4) ${from})`;
    case 'min':
      return `(SELECT MIN(${v}) ${from})`;
    case 'max':
      return `(SELECT MAX(${v}) ${from})`;
  }
  return null;
}
