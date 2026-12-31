/**
 * CRM — vista previa y tarjetas del board configurables (HubSpot "Customize
 * the preview sidebar" y "Edit cards"). Puro, sin server: lo usan Ajustes, la
 * vista previa, el board y lib/crm-layouts.ts.
 *
 * Vista previa, por objeto (contactos, empresas, deals, leads):
 * - `properties`: qué propiedades muestra "Acerca de" a la vista, en orden
 *   (propias del objeto o `custom.<name>`); el resto queda en "Ver todas".
 * - `sections`: qué tarjetas muestra debajo y en qué orden (etapa, actividad
 *   reciente, asociaciones, propiedades personalizadas).
 *
 * Tarjetas del board de deals, por pipeline, y del board de leads (uno por
 * workspace): hasta MAX_CARD_PROPERTIES propiedades debajo del nombre.
 *
 * Privacidad: una propiedad personalizada configurada que la persona tiene
 * oculta no le llega (lib/crm-layouts.ts la saca antes de responder) y la
 * fila del registro ya viene sin ese valor.
 */

/** Objetos de fábrica con vista previa configurable. Los objetos propios se suman como `obj:<id>`. */
export const LAYOUT_ENTITIES = ['contacts', 'companies', 'deals', 'leads'] as const;
export type StandardLayoutEntity = (typeof LAYOUT_ENTITIES)[number];
/** Un objeto de fábrica o un objeto propio (`obj:<id>`, el mismo entity que sus propiedades). */
export type LayoutEntity = StandardLayoutEntity | `obj:${string}`;
/** Catálogo de propiedades y tarjetas: el del objeto de fábrica, o uno solo para todos los objetos propios. */
export type PreviewKind = StandardLayoutEntity | 'objects';

const OBJECT_ENTITY_RE = /^obj:[A-Za-z0-9-]{1,64}$/;

export function isStandardLayoutEntity(v: unknown): v is StandardLayoutEntity {
  return typeof v === 'string' && (LAYOUT_ENTITIES as readonly string[]).includes(v);
}

/** Objeto de fábrica u objeto propio (solo la forma: que el objeto exista en el workspace lo mira quien llama). */
export function isLayoutEntity(v: unknown): v is LayoutEntity {
  return isStandardLayoutEntity(v) || (typeof v === 'string' && OBJECT_ENTITY_RE.test(v));
}

export function previewKind(entity: LayoutEntity): PreviewKind {
  return isStandardLayoutEntity(entity) ? entity : 'objects';
}

export const CUSTOM_PREFIX = 'custom.';

export function customLayoutName(key: string): string | null {
  return key.startsWith(CUSTOM_PREFIX) && key.length > CUSTOM_PREFIX.length ? key.slice(CUSTOM_PREFIX.length) : null;
}

/** Propiedades propias que puede mostrar "Acerca de" (las que edita la vista previa). */
export const PREVIEW_PROPERTIES: Record<PreviewKind, readonly string[]> = {
  contacts: [
    'firstName', 'lastName', 'email', 'phone', 'jobTitle', 'lifecycleStage', 'leadStatus', 'ownerId', 'source', 'website', 'city', 'country',
    'mobilePhone', 'linkedinUrl', 'timeZone', 'streetAddress', 'state', 'postalCode',
  ],
  companies: [
    'name', 'domain', 'industry', 'phone', 'lifecycleStage', 'ownerId', 'city', 'country', 'employees', 'website', 'description',
    'companyType', 'annualRevenue', 'timeZone', 'streetAddress', 'state', 'postalCode',
  ],
  deals: ['name', 'amount', 'closeDate', 'ownerId', 'priority', 'dealType', 'nextStep', 'source', 'currency', 'description'],
  leads: ['name', 'stageId', 'ownerId', 'source', 'disqualifyReason'],
  // Un objeto propio tiene nombre y propietario; el resto son sus propiedades (`custom.<name>`).
  objects: ['name', 'ownerId'],
};

/** Lo que muestra "Acerca de" si nadie lo configuró (como "Información clave" de HubSpot). */
export const DEFAULT_PREVIEW_PROPERTIES: Record<PreviewKind, readonly string[]> = {
  contacts: ['email', 'phone', 'jobTitle', 'lifecycleStage', 'leadStatus', 'ownerId'],
  companies: ['domain', 'industry', 'phone', 'lifecycleStage', 'ownerId', 'city'],
  deals: ['amount', 'closeDate', 'ownerId', 'priority', 'dealType', 'nextStep'],
  leads: ['stageId', 'ownerId', 'source'],
  objects: ['name', 'ownerId'],
};

/** Tarjetas de la vista previa debajo de "Acerca de". */
export const PREVIEW_SECTIONS: Record<PreviewKind, readonly string[]> = {
  contacts: ['activity', 'companies', 'deals', 'custom'],
  companies: ['activity', 'contacts', 'deals', 'custom'],
  deals: ['stage', 'activity', 'contacts', 'companies', 'custom'],
  // El lead tiene un contacto, una empresa y (convertido) un deal: una tarjeta para cada uno.
  leads: ['activity', 'contacts', 'companies', 'deals', 'custom'],
  // Un registro de objeto propio se asocia con contactos, empresas y deals, como en su ficha.
  objects: ['activity', 'contacts', 'companies', 'deals', 'custom'],
};

/** Por defecto, todas en el orden del catálogo. */
export const DEFAULT_PREVIEW_SECTIONS: Record<PreviewKind, readonly string[]> = PREVIEW_SECTIONS;

export const MAX_PREVIEW_PROPERTIES = 20;

export interface PreviewLayout {
  properties: string[];
  sections: string[];
}

/** Propiedades que puede mostrar una tarjeta de deal. */
export const CARD_PROPERTIES = [
  'amount',
  'company',
  'contact',
  'closeDate',
  'ownerId',
  'priority',
  'dealType',
  'source',
  'nextStep',
  'createdAt',
  'lastActivity',
  'timeInStage',
] as const;

/** Lo que ya mostraba la tarjeta. */
export const DEFAULT_CARD_PROPERTIES: readonly string[] = ['amount', 'company', 'closeDate', 'priority', 'ownerId'];

/** Propiedades que puede mostrar una tarjeta del board de leads (debajo del nombre). */
export const LEAD_CARD_PROPERTIES = ['contact', 'company', 'ownerId', 'source', 'createdAt', 'lastActivity'] as const;

/** Lo que ya mostraba la tarjeta de lead. */
export const DEFAULT_LEAD_CARD_PROPERTIES: readonly string[] = ['contact', 'company', 'ownerId'];

/** HubSpot deja pocas propiedades por tarjeta: con más, el board deja de leerse de un vistazo. */
export const MAX_CARD_PROPERTIES = 6;

export interface CardLayout {
  properties: string[];
}

/**
 * Limpia una lista de claves: solo conocidas (propias del catálogo o
 * personalizadas que existen), sin repetir, como mucho `max`.
 */
export function sanitizeKeys(
  keys: ReadonlyArray<unknown>,
  builtins: readonly string[],
  customNames: ReadonlySet<string>,
  max: number,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const k of keys) {
    if (typeof k !== 'string' || seen.has(k)) continue;
    const name = customLayoutName(k);
    if (!builtins.includes(k) && !(name && customNames.has(name))) continue;
    seen.add(k);
    out.push(k);
    if (out.length >= max) break;
  }
  return out;
}

/** Secciones conocidas del objeto, sin repetir y en el orden pedido. */
export function sanitizeSections(entity: LayoutEntity, sections: ReadonlyArray<unknown>): string[] {
  const out: string[] = [];
  const allowed = PREVIEW_SECTIONS[previewKind(entity)];
  for (const s of sections) {
    if (typeof s === 'string' && allowed.includes(s) && !out.includes(s)) out.push(s);
  }
  return out;
}

export function sanitizePreviewLayout(
  entity: LayoutEntity,
  raw: { properties?: unknown; sections?: unknown },
  customNames: ReadonlySet<string>,
): PreviewLayout {
  return {
    properties: sanitizeKeys(Array.isArray(raw.properties) ? raw.properties : [], PREVIEW_PROPERTIES[previewKind(entity)], customNames, MAX_PREVIEW_PROPERTIES),
    sections: sanitizeSections(entity, Array.isArray(raw.sections) ? raw.sections : []),
  };
}

export type CardEntity = 'deals' | 'leads';

export function sanitizeCardLayout(raw: { properties?: unknown }, customNames: ReadonlySet<string>, entity: CardEntity = 'deals'): CardLayout {
  const builtins = entity === 'leads' ? LEAD_CARD_PROPERTIES : CARD_PROPERTIES;
  return {
    properties: sanitizeKeys(Array.isArray(raw.properties) ? raw.properties : [], builtins, customNames, MAX_CARD_PROPERTIES),
  };
}

export function defaultPreviewLayout(entity: LayoutEntity): PreviewLayout {
  const kind = previewKind(entity);
  return { properties: [...DEFAULT_PREVIEW_PROPERTIES[kind]], sections: [...DEFAULT_PREVIEW_SECTIONS[kind]] };
}

export function defaultCardLayout(entity: CardEntity = 'deals'): CardLayout {
  return { properties: [...(entity === 'leads' ? DEFAULT_LEAD_CARD_PROPERTIES : DEFAULT_CARD_PROPERTIES)] };
}

/** Saca las personalizadas que la persona no ve. Puro: lo aplica el server antes de responder. */
export function withoutHidden<T extends { properties: string[] }>(layout: T, hidden: ReadonlySet<string>): T {
  if (!hidden.size) return layout;
  return { ...layout, properties: layout.properties.filter((k) => !hidden.has(customLayoutName(k) ?? '')) };
}

/** Clave de traducción (namespace crm) de una propiedad propia de la vista previa. */
export function previewLabelKey(entity: LayoutEntity, key: string): string {
  // El nombre de un objeto propio lleva la etiqueta que eligió el admin: la pone quien llama.
  if (!isStandardLayoutEntity(entity)) return key === 'ownerId' ? 'objects.owner' : 'objects.defaultPrimary';
  if (entity === 'leads') {
    if (key === 'ownerId') return 'leads.form.owner';
    if (key === 'stageId') return 'leads.form.stage';
    if (key === 'disqualifyReason') return 'leads.disqualify.reason';
    return `leads.form.${key}`;
  }
  if (entity === 'deals') {
    if (key === 'ownerId') return 'deals.form.owner';
    return `deals.form.${key}`;
  }
  if (entity === 'companies' && key === 'description') return 'companiesEnrich.description';
  const ns = entity === 'contacts' ? 'contacts.form' : 'companies.form';
  if (key === 'lifecycleStage') return `${ns}.lifecycle`;
  if (key === 'ownerId') return `${ns}.owner`;
  return `${ns}.${key}`;
}

/** Clave de traducción de una propiedad propia de la tarjeta de deal. */
export function cardLabelKey(key: string, entity: CardEntity = 'deals'): string {
  if (entity === 'leads' && key === 'source') return 'leads.form.source';
  switch (key) {
    case 'company':
      return 'layouts.cardProps.company';
    case 'contact':
      return 'layouts.cardProps.contact';
    case 'createdAt':
      return 'layouts.cardProps.createdAt';
    case 'lastActivity':
      return 'layouts.cardProps.lastActivity';
    case 'ownerId':
      return 'deals.form.owner';
    default:
      return `deals.form.${key}`;
  }
}

/** Clave de traducción del nombre de una sección de la vista previa. */
export function sectionLabelKey(entity: LayoutEntity, id: string): string {
  if (!isStandardLayoutEntity(entity)) {
    if (id === 'contacts') return 'objects.assocContacts';
    if (id === 'companies') return 'objects.assocCompanies';
    if (id === 'deals') return 'objects.assocDeals';
  }
  if (entity === 'leads') {
    if (id === 'contacts') return 'leads.summaryContact';
    if (id === 'companies') return 'leads.summaryCompany';
    if (id === 'deals') return 'leads.summaryDeal';
  }
  return `layouts.sections.${entity === 'deals' && id === 'stage' ? 'stage' : id}`;
}
