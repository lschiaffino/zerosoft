/**
 * Evaluación de feature flags (pura). Igual que PostHog: el porcentaje de
 * rollout usa un hash estable de `<key>.<distinct_id>` (la misma persona cae
 * siempre del mismo lado) y las variantes otro hash con sal "variant".
 */
import { createHash } from 'crypto';
import { filterRange, filterValues, type FlagGroup, type FlagVariant, type PropertyFilter } from './types';

const LONG_SCALE = 0xfffffffffffffff;

/** Número estable en [0, 1) para un flag, un distinct_id y una sal. */
export function flagHash(key: string, distinctId: string, salt = ''): number {
  const hex = createHash('sha1').update(`${key}.${distinctId}${salt}`).digest('hex').slice(0, 15);
  return parseInt(hex, 16) / LONG_SCALE;
}

function asText(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  try {
    return JSON.stringify(v);
  } catch {
    return null;
  }
}

/** ¿Las propiedades cumplen el filtro? Misma semántica que el SQL de las consultas. */
export function matchProperty(filter: Pick<PropertyFilter, 'key' | 'op' | 'value'>, props: Record<string, unknown>): boolean {
  const raw = props[filter.key];
  const text = asText(raw);
  const want = filter.value === undefined || filter.value === null ? '' : String(filter.value);
  switch (filter.op) {
    case 'is_set':
      return text !== null;
    case 'is_not_set':
      return text === null;
    case 'eq':
    case 'neq': {
      const values = (Array.isArray(filter.value) ? filterValues(filter.value) : [want]).map((v) => v.toLowerCase());
      const hit = text !== null && values.includes(text.toLowerCase());
      return filter.op === 'eq' ? hit : !hit;
    }
    case 'contains':
      return text !== null && text.toLowerCase().includes(want.toLowerCase());
    case 'not_contains':
      return text === null || !text.toLowerCase().includes(want.toLowerCase());
    case 'starts_with':
      return text !== null && text.toLowerCase().startsWith(want.toLowerCase());
    case 'ends_with':
      return text !== null && text.toLowerCase().endsWith(want.toLowerCase());
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const a = Number(raw);
      const v = filter.value;
      const b = Number(v);
      if (v === null || v === undefined || v === '' || Array.isArray(v) || !Number.isFinite(a) || !Number.isFinite(b) || text === null) return false;
      if (filter.op === 'gt') return a > b;
      if (filter.op === 'gte') return a >= b;
      if (filter.op === 'lt') return a < b;
      return a <= b;
    }
    case 'between':
    case 'not_between': {
      const range = filterRange(filter.value);
      const a = Number(raw);
      if (!range || text === null || !Number.isFinite(a)) return false;
      const inside = a >= range[0] && a <= range[1];
      return filter.op === 'between' ? inside : !inside;
    }
    default:
      return false;
  }
}

export interface EvaluableFlag {
  key: string;
  active: boolean;
  rollout: number;
  variants: FlagVariant[];
  conditions: Array<Pick<PropertyFilter, 'key' | 'op' | 'value'>>;
  groups?: FlagGroup[];
}

/** Variante para el hash (rangos acumulados según el % de cada una). null si no suman. */
export function pickVariant(variants: FlagVariant[], hash: number): string | null {
  let acc = 0;
  for (const v of variants) {
    acc += v.rollout / 100;
    if (hash < acc) return v.key;
  }
  return null;
}

/**
 * Valor del flag para una persona: false si está apagado, no cumple las
 * condiciones o queda fuera del rollout; si es multivariante, la clave de la
 * variante; si no, true.
 */
export function evaluateFlag(flag: EvaluableFlag, distinctId: string, props: Record<string, unknown>, cohorts: ReadonlySet<string> = new Set()): boolean | string {
  if (!flag.active) return false;
  // Grupos de release: el primero cuyas condiciones aplican decide; si la persona cae fuera de su
  // porcentaje se sigue mirando el siguiente, como en PostHog.
  if (flag.groups?.length) {
    for (const g of flag.groups) {
      if (g.cohortId && !cohorts.has(g.cohortId)) continue;
      if (!g.conditions.every((c) => matchProperty(c, props))) continue;
      if (g.rollout < 100 && flagHash(flag.key, distinctId) >= g.rollout / 100) continue;
      if (flag.variants.length) {
        if (g.variant && flag.variants.some((v) => v.key === g.variant)) return g.variant;
        return pickVariant(flag.variants, flagHash(flag.key, distinctId, 'variant')) ?? false;
      }
      return true;
    }
    return false;
  }
  if (!flag.conditions.every((c) => matchProperty(c, props))) return false;
  if (flag.rollout < 100 && flagHash(flag.key, distinctId) >= flag.rollout / 100) return false;
  if (flag.variants.length) return pickVariant(flag.variants, flagHash(flag.key, distinctId, 'variant')) ?? false;
  return true;
}

/** Las variantes de un flag multivariante suman 100 %. */
export function variantsValid(variants: FlagVariant[]): boolean {
  if (!variants.length) return true;
  const keys = new Set(variants.map((v) => v.key));
  return keys.size === variants.length && variants.reduce((a, v) => a + v.rollout, 0) === 100;
}
