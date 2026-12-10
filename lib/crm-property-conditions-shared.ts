/**
 * CRM — lógica condicional de propiedades (HubSpot "conditional property
 * logic"). Puro, sin DB: lo usan el servidor (validar, alta obligatoria) y el
 * cliente (ficha, vista previa, formularios de alta).
 *
 * Una regla dice: la propiedad propia `dependent` se muestra solo cuando la
 * propiedad `controller` (desplegable, casillas múltiples o sí/no) tiene
 * alguno de `values`. Con `options` (solo si la dependiente tiene opciones),
 * cuando esa regla se cumple la dependiente ofrece solo esas opciones.
 *
 * - Una dependiente puede tener varias reglas, todas con la misma
 *   controladora (como HubSpot): se muestra si se cumple alguna, y ofrece la
 *   unión de las opciones de las que se cumplen (una sin `options`: todas).
 * - Encadenadas: si la controladora está oculta por su propia regla, la
 *   dependiente también.
 * - Ocultar no borra: el valor guardado queda como estaba.
 */
import type { CrmCustomFieldType } from './schema/types';

/** Objetos con lógica condicional (los que tienen ficha, vista previa y alta configurable). */
export const CONDITION_ENTITIES = ['contacts', 'companies', 'deals'] as const;
export type ConditionEntity = (typeof CONDITION_ENTITIES)[number];

export function isConditionEntity(v: unknown): v is ConditionEntity {
  return typeof v === 'string' && (CONDITION_ENTITIES as readonly string[]).includes(v);
}

/** Tipos que pueden controlar a otra propiedad: los de una lista de valores. */
export const CONTROLLER_TYPES: ReadonlySet<string> = new Set(['select', 'multiselect', 'boolean']);
/** Tipos de dependiente cuyas opciones se pueden limitar. */
export const LIMITABLE_TYPES: ReadonlySet<string> = new Set(['select', 'multiselect']);

/** Valores de un sí/no como los guarda una regla. */
export const BOOLEAN_VALUES = ['true', 'false'] as const;

/** Lo que el cliente necesita de una regla. */
export interface ClientCondition {
  controller: string;
  values: string[];
  dependent: string;
  /** null = todas las opciones de la dependiente. */
  options: string[] | null;
}

export interface PropertyCondition extends ClientCondition {
  id: string;
  entity: string;
}

/** Valor guardado → los valores que compara una regla (string, lista o sí/no). */
export function valueTokens(raw: unknown): string[] {
  if (raw === null || raw === undefined || raw === '') return [];
  if (raw === true) return ['true'];
  if (raw === false) return ['false'];
  if (Array.isArray(raw)) return raw.filter((v): v is string => typeof v === 'string' && v !== '');
  if (typeof raw === 'string') return [raw];
  if (typeof raw === 'number' && Number.isFinite(raw)) return [String(raw)];
  return [];
}

export interface DependentState {
  visible: boolean;
  /** null = todas las opciones. */
  options: string[] | null;
}

/**
 * Estado de cada dependiente según los valores del registro (o del
 * formulario). Solo trae las que tienen reglas: el resto se muestra siempre.
 */
export function conditionState(
  rules: ReadonlyArray<ClientCondition>,
  values: Readonly<Record<string, unknown>>,
): Map<string, DependentState> {
  const byDependent = new Map<string, ClientCondition[]>();
  for (const r of rules) byDependent.set(r.dependent, [...(byDependent.get(r.dependent) ?? []), r]);
  const out = new Map<string, DependentState>();
  const visiting = new Set<string>();

  const visible = (name: string): boolean => {
    const own = byDependent.get(name);
    if (!own) return true;
    return resolve(name).visible;
  };

  function resolve(name: string): DependentState {
    const done = out.get(name);
    if (done) return done;
    // Un ciclo (no debería guardarse) deja oculto lo que participa.
    if (visiting.has(name)) return { visible: false, options: null };
    visiting.add(name);
    const own = byDependent.get(name) ?? [];
    let shown = false;
    let all = false;
    const allowed = new Set<string>();
    for (const r of own) {
      if (!visible(r.controller)) continue;
      const tokens = valueTokens(values[r.controller]);
      if (!tokens.some((tk) => r.values.includes(tk))) continue;
      shown = true;
      if (r.options === null) all = true;
      else for (const o of r.options) allowed.add(o);
    }
    visiting.delete(name);
    const state: DependentState = { visible: shown, options: shown && !all ? [...allowed] : null };
    out.set(name, state);
    return state;
  }

  for (const name of byDependent.keys()) resolve(name);
  return out;
}

/** Nombres de las dependientes que quedan ocultas con estos valores. */
export function hiddenDependents(rules: ReadonlyArray<ClientCondition>, values: Readonly<Record<string, unknown>>): Set<string> {
  const out = new Set<string>();
  for (const [name, st] of conditionState(rules, values)) if (!st.visible) out.add(name);
  return out;
}

/**
 * Opciones a ofrecer: las permitidas (en el orden de la propiedad) más las
 * que el registro ya tiene elegidas, para no esconder un valor guardado.
 */
export function offeredOptions<T extends { value: string }>(all: ReadonlyArray<T>, allowed: ReadonlyArray<string> | null, current: ReadonlyArray<string> = []): T[] {
  if (allowed === null) return [...all];
  return all.filter((o) => allowed.includes(o.value) || current.includes(o.value));
}

/**
 * Reglas que puede usar alguien que ve solo estas propiedades: sin las que
 * tienen la controladora o la dependiente fuera de `visible` (una regla sobre
 * una controladora oculta diría algo de su valor). Una dependiente cuya
 * controladora no ve se le muestra siempre.
 */
export function rulesForVisible<T extends ClientCondition>(rules: ReadonlyArray<T>, visible: ReadonlySet<string>): T[] {
  return rules.filter((r) => visible.has(r.controller) && visible.has(r.dependent));
}

/** Lo que define una propiedad para validar una regla. */
export interface ConditionFieldDef {
  name: string;
  type: CrmCustomFieldType | string;
  options: string[];
}

export type ConditionError =
  | 'invalid_input'
  | 'condition_controller_type'
  | 'condition_same_field'
  | 'condition_other_controller'
  | 'condition_cycle';

/** Valores que puede tomar una controladora. */
export function controllerChoices(def: ConditionFieldDef): string[] {
  return def.type === 'boolean' ? [...BOOLEAN_VALUES] : def.options;
}

/**
 * Valida y limpia una regla nueva o editada contra las propiedades del
 * objeto y las otras reglas (sin la que se edita). Puro.
 */
export function checkCondition(
  input: { controller: string; values: string[]; dependent: string; options?: string[] | null },
  defs: ReadonlyArray<ConditionFieldDef>,
  others: ReadonlyArray<Pick<ClientCondition, 'controller' | 'dependent'>>,
): { ok: true; value: ClientCondition } | { ok: false; error: ConditionError } {
  const controller = defs.find((d) => d.name === input.controller);
  const dependent = defs.find((d) => d.name === input.dependent);
  if (!controller || !dependent) return { ok: false, error: 'invalid_input' };
  if (!CONTROLLER_TYPES.has(controller.type)) return { ok: false, error: 'condition_controller_type' };
  if (controller.name === dependent.name) return { ok: false, error: 'condition_same_field' };
  const choices = controllerChoices(controller);
  const values = choices.filter((c) => input.values.includes(c));
  if (!values.length) return { ok: false, error: 'invalid_input' };
  let options: string[] | null = null;
  if (input.options && input.options.length) {
    if (!LIMITABLE_TYPES.has(dependent.type)) return { ok: false, error: 'invalid_input' };
    options = dependent.options.filter((o) => input.options!.includes(o));
    if (!options.length) return { ok: false, error: 'invalid_input' };
    // Todas elegidas es lo mismo que no limitar.
    if (options.length === dependent.options.length) options = null;
  }
  // Una dependiente responde a una sola controladora (como HubSpot).
  if (others.some((r) => r.dependent === dependent.name && r.controller !== controller.name)) {
    return { ok: false, error: 'condition_other_controller' };
  }
  // Sin ciclos: la controladora no puede depender (directa o indirectamente) de la dependiente.
  const parent = new Map<string, string>();
  for (const r of others) parent.set(r.dependent, r.controller);
  const seen = new Set<string>();
  for (let cur: string | undefined = controller.name; cur !== undefined; cur = parent.get(cur)) {
    if (cur === dependent.name) return { ok: false, error: 'condition_cycle' };
    if (seen.has(cur)) break;
    seen.add(cur);
  }
  return { ok: true, value: { controller: controller.name, values, dependent: dependent.name, options } };
}
