/**
 * CRM: nombres propios de las propiedades de fábrica (como "Edit property" de
 * HubSpot), la parte pura que usan el servidor y el cliente.
 *
 * Cada propiedad renombrable de contactos, empresas y deals tiene las claves de
 * traducción (namespace `crm`) que la nombran en la UI: el formulario, la ficha,
 * la columna de la tabla, el filtro, la tarjeta del board y el historial usan
 * esas claves, así que un nombre propio se aplica cambiando lo que devuelven.
 * La primera clave es la del nombre de siempre.
 */
export const LABEL_ENTITIES = ['contacts', 'companies', 'deals'] as const;
export type LabelEntity = (typeof LABEL_ENTITIES)[number];

export const MAX_PROPERTY_LABEL = 60;

/** Propiedad (clave de la API) → claves de traducción que la nombran. */
export const LABEL_PROPERTIES: Record<LabelEntity, Record<string, readonly string[]>> = {
  contacts: {
    firstName: ['contacts.form.firstName'],
    lastName: ['contacts.form.lastName'],
    email: ['contacts.form.email', 'contacts.table.email'],
    phone: ['contacts.form.phone', 'contacts.table.phone'],
    jobTitle: ['contacts.form.jobTitle'],
    website: ['contacts.form.website'],
    city: ['contacts.form.city'],
    country: ['contacts.form.country'],
    lifecycleStage: ['contacts.form.lifecycle', 'contacts.table.lifecycle'],
    leadStatus: ['contacts.form.leadStatus', 'contacts.table.leadStatus'],
    source: ['contacts.form.source', 'contacts.table.source'],
    companyId: ['contacts.form.company', 'contacts.table.company'],
    ownerId: ['contacts.form.owner'],
  },
  companies: {
    name: ['companies.form.name', 'companies.table.name'],
    domain: ['companies.form.domain', 'companies.table.domain'],
    industry: ['companies.form.industry', 'companies.table.industry'],
    employees: ['companies.form.employees', 'companies.table.employees'],
    phone: ['companies.form.phone', 'companies.table.phone'],
    website: ['companies.form.website'],
    city: ['companies.form.city'],
    country: ['companies.form.country'],
    lifecycleStage: ['companies.form.lifecycle', 'companies.table.lifecycle'],
    ownerId: ['companies.form.owner'],
  },
  deals: {
    name: ['deals.form.name', 'deals.table.name'],
    amount: ['deals.form.amount', 'deals.table.amount'],
    currency: ['deals.form.currency'],
    closeDate: ['deals.form.closeDate', 'deals.table.closeDate'],
    stageId: ['deals.form.stage', 'deals.table.stage'],
    priority: ['deals.form.priority', 'deals.table.priority'],
    source: ['deals.form.source', 'deals.table.source'],
    dealType: ['deals.form.dealType'],
    nextStep: ['deals.form.nextStep'],
    description: ['deals.form.description'],
    wonReason: ['deals.form.wonReason'],
    ownerId: ['deals.form.owner'],
  },
};

export function isLabelEntity(v: unknown): v is LabelEntity {
  return v === 'contacts' || v === 'companies' || v === 'deals';
}

export function isLabelProperty(entity: LabelEntity, property: string): boolean {
  return Object.hasOwn(LABEL_PROPERTIES[entity], property);
}

export interface PropertyLabel {
  entity: LabelEntity;
  property: string;
  label: string;
}

/** Clave de traducción → nombre propio, para cambiar lo que devuelve `t`. */
export function labelOverrides(labels: readonly PropertyLabel[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of labels) {
    if (!isLabelEntity(l.entity) || !isLabelProperty(l.entity, l.property) || !l.label) continue;
    for (const key of LABEL_PROPERTIES[l.entity][l.property]) out[key] = l.label;
  }
  return out;
}

/** Un nombre propio limpio: sin caracteres invisibles ni espacios de más, hasta MAX_PROPERTY_LABEL. */
export function cleanPropertyLabel(label: string): string {
  return label
    .replace(/\p{Cf}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_PROPERTY_LABEL);
}

/**
 * Un `t` de next-intl con los nombres propios encima. `t.has` y el resto de
 * los métodos siguen siendo los del original.
 */
export function withLabelOverrides<T extends (key: never, ...rest: never[]) => string>(t: T, overrides: Record<string, string>): T {
  if (!Object.keys(overrides).length) return t;
  const call = (key: string, ...rest: unknown[]) =>
    Object.hasOwn(overrides, key) ? overrides[key] : (t as unknown as (k: string, ...r: unknown[]) => string)(key, ...rest);
  // Los métodos del original (has, rich, markup, raw), con el mismo `this`.
  const methods: Record<string, unknown> = {};
  for (const name of ['has', 'rich', 'markup', 'raw'] as const) {
    const m = (t as unknown as Record<string, unknown>)[name];
    if (typeof m === 'function') methods[name] = (m as (...a: unknown[]) => unknown).bind(t);
  }
  return Object.assign(call, methods) as unknown as T;
}

/** Los mensajes `crm` (o un subárbol que los contiene) con los nombres propios encima, sin tocar el original. */
export function applyMessageOverrides<M extends Record<string, unknown>>(messages: M, overrides: Record<string, string>, prefix = ''): M {
  if (!Object.keys(overrides).length) return messages;
  const set = (tree: Record<string, unknown>, path: string[], value: string): Record<string, unknown> => {
    const [head, ...rest] = path;
    const node = tree[head];
    if (!rest.length) return typeof node === 'string' ? { ...tree, [head]: value } : tree;
    if (!node || typeof node !== 'object') return tree;
    return { ...tree, [head]: set(node as Record<string, unknown>, rest, value) };
  };
  let out: Record<string, unknown> = messages;
  for (const [key, value] of Object.entries(overrides)) out = set(out, (prefix ? `${prefix}.${key}` : key).split('.'), value);
  return out as M;
}
