/**
 * CRM: nombres propios de las propiedades de fábrica (como "Edit property" de
 * HubSpot), la parte pura que usan el servidor y el cliente.
 *
 * Cada propiedad renombrable de contactos, empresas y deals tiene las claves de
 * traducción (namespace `crm`) que la nombran en la UI: el formulario, la ficha,
 * la columna de la tabla, el filtro, la tarjeta del board, el historial y los
 * campos de los reportes usan esas claves, así que un nombre propio se aplica
 * cambiando lo que devuelven. La primera clave es la del nombre de siempre.
 * Donde una sola clave nombra la propiedad de varios objetos (las columnas del
 * detalle de un dashboard), la vista usa `customPropertyLabel`.
 */
export const LABEL_ENTITIES = ['contacts', 'companies', 'deals'] as const;
export type LabelEntity = (typeof LABEL_ENTITIES)[number];

export const MAX_PROPERTY_LABEL = 60;

/** Propiedad (clave de la API) → claves de traducción que la nombran. */
export const LABEL_PROPERTIES: Record<LabelEntity, Record<string, readonly string[]>> = {
  contacts: {
    firstName: ['contacts.form.firstName'],
    lastName: ['contacts.form.lastName'],
    email: ['contacts.form.email', 'contacts.table.email', 'reportBuilder.fields.contact.email'],
    phone: ['contacts.form.phone', 'contacts.table.phone', 'reportBuilder.fields.contact.phone'],
    jobTitle: ['contacts.form.jobTitle', 'reportBuilder.fields.contact.jobTitle'],
    website: ['contacts.form.website'],
    city: ['contacts.form.city', 'reportBuilder.fields.contact.city'],
    country: ['contacts.form.country', 'reportBuilder.fields.contact.country'],
    mobilePhone: ['contacts.form.mobilePhone', 'importP.fields.mobilePhone'],
    streetAddress: ['contacts.form.streetAddress', 'importP.fields.streetAddress'],
    state: ['contacts.form.state', 'importP.fields.state'],
    postalCode: ['contacts.form.postalCode', 'importP.fields.postalCode'],
    timeZone: ['contacts.form.timeZone', 'importP.fields.timeZone'],
    linkedinUrl: ['contacts.form.linkedinUrl', 'importP.fields.linkedinUrl'],
    lifecycleStage: ['contacts.form.lifecycle', 'contacts.table.lifecycle', 'listBar.contactLifecycle', 'reportBuilder.fields.contact.lifecycle'],
    leadStatus: ['contacts.form.leadStatus', 'contacts.table.leadStatus', 'contacts.filterLeadStatus', 'reportBuilder.fields.contact.leadStatus'],
    source: ['contacts.form.source', 'contacts.table.source', 'contacts.filterSource', 'reportBuilder.fields.contact.source'],
    companyId: ['contacts.form.company', 'contacts.table.company'],
    ownerId: ['contacts.form.owner', 'listBar.contactOwner', 'reportBuilder.fields.contact.owner'],
  },
  companies: {
    name: ['companies.form.name', 'companies.table.name', 'reportBuilder.fields.company.name'],
    domain: ['companies.form.domain', 'companies.table.domain', 'reportBuilder.fields.company.domain'],
    industry: ['companies.form.industry', 'companies.table.industry', 'companies.filterIndustry', 'reportBuilder.fields.company.industry'],
    employees: ['companies.form.employees', 'companies.table.employees', 'reportBuilder.fields.company.employees'],
    phone: ['companies.form.phone', 'companies.table.phone'],
    website: ['companies.form.website'],
    city: ['companies.form.city', 'reportBuilder.fields.company.city'],
    country: ['companies.form.country', 'reportBuilder.fields.company.country'],
    annualRevenue: ['companies.form.annualRevenue'],
    companyType: ['companies.form.companyType'],
    streetAddress: ['companies.form.streetAddress'],
    state: ['companies.form.state'],
    postalCode: ['companies.form.postalCode'],
    timeZone: ['companies.form.timeZone'],
    lifecycleStage: ['companies.form.lifecycle', 'companies.table.lifecycle', 'listBar.companyLifecycle', 'reportBuilder.fields.company.lifecycle'],
    ownerId: ['companies.form.owner', 'listBar.companyOwner', 'reportBuilder.fields.company.owner'],
  },
  deals: {
    name: ['deals.form.name', 'deals.table.name', 'reportBuilder.fields.deal.name'],
    amount: ['deals.form.amount', 'deals.table.amount', 'reportBuilder.fields.deal.amount'],
    currency: ['deals.form.currency'],
    closeDate: ['deals.form.closeDate', 'deals.table.closeDate', 'reportBuilder.fields.deal.closeDate'],
    stageId: ['deals.form.stage', 'deals.table.stage', 'reportBuilder.fields.deal.stage'],
    priority: ['deals.form.priority', 'deals.table.priority', 'reportBuilder.fields.deal.priority'],
    source: ['deals.form.source', 'deals.table.source', 'deals.filterSource', 'reportBuilder.fields.deal.source'],
    dealType: ['deals.form.dealType'],
    nextStep: ['deals.form.nextStep'],
    description: ['deals.form.description'],
    wonReason: ['deals.form.wonReason'],
    ownerId: ['deals.form.owner', 'deals.filterOwner', 'reportBuilder.fields.deal.owner'],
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

/**
 * El nombre propio de una propiedad, o null si tiene el de siempre. Para las
 * vistas donde una sola clave de traducción nombra la propiedad de varios
 * objetos (p. ej. "Owner" en el detalle de un dashboard): el nombre propio del
 * objeto que se ve, y si no tiene, el texto de siempre de esa vista.
 */
export function customPropertyLabel(overrides: Record<string, string>, entity: LabelEntity, property: string): string | null {
  if (!isLabelEntity(entity) || !isLabelProperty(entity, property)) return null;
  const key = LABEL_PROPERTIES[entity][property][0];
  return Object.hasOwn(overrides, key) ? overrides[key] : null;
}

/**
 * Un nombre propio limpio: sin caracteres de control ni invisibles, sin llaves
 * ni signos de etiqueta (los textos del cliente pasan por ICU), sin espacios de
 * más y hasta MAX_PROPERTY_LABEL caracteres (sin partir un emoji). '' si no
 * queda ninguna letra ni número.
 */
export function cleanPropertyLabel(label: string): string {
  const clean = label
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .replace(/[{}<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const cut = Array.from(clean).slice(0, MAX_PROPERTY_LABEL).join('').trim();
  return /[\p{L}\p{N}]/u.test(cut) ? cut : '';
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
  // En el cliente el texto pasa por ICU: un apóstrofo va doble para que se lea tal cual.
  for (const [key, value] of Object.entries(overrides)) out = set(out, (prefix ? `${prefix}.${key}` : key).split('.'), value.replace(/'/g, "''"));
  return out as M;
}
