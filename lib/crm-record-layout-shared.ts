/**
 * CRM — ficha de registro configurable por los admins (HubSpot "Record
 * customization"). Puro, sin server: lo usan Ajustes, las fichas y
 * lib/crm-record-layout.ts.
 *
 * Por objeto (contactos, empresas, deals, leads y cada objeto propio) hay una vista por defecto y, si el
 * admin las crea, vistas asignadas a equipos de ventas. Cada vista dice:
 * - `left` / `right`: qué tarjetas van en la columna izquierda y en la
 *   derecha de la ficha, en orden;
 * - `tabs`: el orden de las pestañas de la columna del medio (Resumen,
 *   Actividad y las propias); la primera es la que abre la ficha;
 * - `customTabs`: pestañas propias, con nombre y las tarjetas que muestran
 *   (del Resumen o de la columna derecha), como las tabs custom de HubSpot;
 * - `overview`: qué tarjetas muestra el Resumen y en qué orden (no pasan a
 *   las columnas de los costados ni al revés);
 * - `hidden`: las tarjetas que no se muestran, de cualquier columna ("Acerca
 *   de" no se oculta);
 * - `about`: qué propiedades muestra la tarjeta "Acerca de", en orden. Las de
 *   fábrica que salen de ella quedan en "Otras propiedades", así nada deja de
 *   poder editarse;
 * - `customCards`: tarjetas armadas por el admin (las custom cards de HubSpot):
 *   de propiedades elegidas o de un reporte propio filtrado al registro. Su id
 *   (`card_<id>`) se ubica como cualquier otra tarjeta: en `left`, `right`,
 *   `hidden` o en las tarjetas de una pestaña propia.
 *
 * Una persona ve la primera vista de equipo (en el orden de Ajustes) que
 * incluye a uno de sus equipos; si ninguna, la de por defecto. Una tarjeta
 * nueva del catálogo que una vista guardada no conoce aparece en su columna de
 * siempre, al final. Las propiedades personalizadas que la persona tiene
 * ocultas por permisos no le llegan (lib/crm-record-layout.ts las saca).
 */
import { customLayoutName, sanitizeKeys } from './crm-layouts-shared';

/** Objetos de fábrica con ficha configurable. Los objetos propios se suman como `obj:<id>`. */
export const RECORD_LAYOUT_ENTITIES = ['contacts', 'companies', 'deals', 'leads'] as const;
export type StandardRecordEntity = (typeof RECORD_LAYOUT_ENTITIES)[number];
/** Un objeto de fábrica o un objeto propio (`obj:<id>`, el mismo entity que sus propiedades). */
export type RecordLayoutEntity = StandardRecordEntity | `obj:${string}`;
/** Catálogo de tarjetas y propiedades: el del objeto de fábrica, o uno solo para todos los objetos propios. */
export type RecordLayoutKind = StandardRecordEntity | 'objects';

const OBJECT_ENTITY_RE = /^obj:[A-Za-z0-9-]{1,64}$/;

export function isObjectRecordEntity(v: unknown): v is `obj:${string}` {
  return typeof v === 'string' && OBJECT_ENTITY_RE.test(v);
}

export function isRecordLayoutEntity(v: unknown): v is RecordLayoutEntity {
  return typeof v === 'string' && ((RECORD_LAYOUT_ENTITIES as readonly string[]).includes(v) || OBJECT_ENTITY_RE.test(v));
}

export function recordLayoutKind(entity: RecordLayoutEntity): RecordLayoutKind {
  return isObjectRecordEntity(entity) ? 'objects' : entity;
}

export type RecordColumn = 'left' | 'right';

/** Pestañas de fábrica de la columna del medio. La primera de la vista es la que abre la ficha sin `?tab=`. */
export const MIDDLE_TABS = ['overview', 'activity'] as const;
export type BuiltinMiddleTab = (typeof MIDDLE_TABS)[number];

/**
 * Pestaña propia del medio (las tabs custom de HubSpot): el admin le pone un
 * nombre y elige qué tarjetas muestra, en orden. Su id va en `?tab=`.
 */
export type CustomTabId = `tab_${string}`;
export interface RecordCustomTab {
  id: CustomTabId;
  name: string;
  cards: string[];
}
/** Una pestaña del medio: Resumen, Actividad o una propia. */
export type MiddleTab = BuiltinMiddleTab | CustomTabId;

export const MAX_CUSTOM_TABS = 5;
export const MAX_TAB_NAME = 40;
export const MAX_TAB_CARDS = 12;
const CUSTOM_TAB_RE = /^tab_[a-z0-9]{4,20}$/;

export function isCustomTabId(v: unknown): v is CustomTabId {
  return typeof v === 'string' && CUSTOM_TAB_RE.test(v);
}

export function newCustomTabId(): CustomTabId {
  return `tab_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

/**
 * Tarjeta armada por el admin, como las custom cards de HubSpot:
 * - `properties`: un título y las propiedades elegidas del objeto, editables
 *   en línea igual que en "Acerca de";
 * - `report`: un reporte propio del CRM (Reportes › Propios) filtrado al
 *   registro abierto (solo contactos, empresas y negocios: los objetos que
 *   conocen los reportes);
 * - `app`: una tarjeta cuyo contenido sirve una app propia (las app cards de
 *   HubSpot): al abrir la ficha, el servidor pide `url` firmada con el
 *   registro y dibuja lo que la app devuelve (lib/crm-app-cards.ts).
 */
export type CustomCardId = `card_${string}`;
export const CUSTOM_CARD_TYPES = ['properties', 'report', 'app'] as const;
export type CustomCardType = (typeof CUSTOM_CARD_TYPES)[number];
export interface RecordCustomCard {
  id: CustomCardId;
  name: string;
  type: CustomCardType;
  /** Propiedades de la tarjeta de propiedades, en orden (las de "Acerca de" y `custom.<name>`). */
  properties: string[];
  /** Reporte propio de la tarjeta de reporte; null si se borró o falta elegirlo. */
  reportId: string | null;
  /** URL que sirve el contenido de la tarjeta de app (http/https); null si falta. Las demás no la llevan. */
  url?: string | null;
}

export const MAX_CARD_URL = 500;

/** URL de una tarjeta de app: http(s), sin usuario ni contraseña, hasta MAX_CARD_URL caracteres. null si no sirve. */
export function cleanAppCardUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim();
  if (!v || v.length > MAX_CARD_URL) return null;
  try {
    const u = new URL(v);
    if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export const MAX_CUSTOM_CARDS = 10;
export const MAX_CARD_NAME = 40;
export const MAX_CARD_PROPERTIES = 20;
const CUSTOM_CARD_RE = /^card_[a-z0-9]{4,20}$/;
const REPORT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function isCustomCardId(v: unknown): v is CustomCardId {
  return typeof v === 'string' && CUSTOM_CARD_RE.test(v);
}

export function newCustomCardId(): CustomCardId {
  return `card_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

/** Objeto de los reportes propios que corresponde a cada ficha: solo estos tres tienen tarjetas de reporte. */
export const RECORD_REPORT_OBJECT: Partial<Record<RecordLayoutKind, 'contact' | 'company' | 'deal'>> = {
  contacts: 'contact',
  companies: 'company',
  deals: 'deal',
};

export function reportCardsAllowed(entity: RecordLayoutEntity): boolean {
  return !!RECORD_REPORT_OBJECT[recordLayoutKind(entity)];
}

/**
 * Tarjetas del Resumen (columna del medio), en su orden de siempre. Los ids no
 * se repiten con los de las columnas de los costados: `hidden` las mezcla.
 */
export const OVERVIEW_CARDS: Record<RecordLayoutKind, readonly string[]> = {
  contacts: ['highlights', 'communications', 'summaryCompanies', 'summaryDeals'],
  companies: ['highlights', 'communications', 'summaryContacts', 'summaryDeals'],
  deals: ['highlights', 'lineItems', 'quotes', 'communications', 'summaryContacts', 'summaryCompanies'],
  leads: ['highlights', 'communications'],
  objects: ['highlights', 'communications', 'summaryContacts', 'summaryCompanies', 'summaryDeals'],
};

/** Tarjetas de cada ficha, en su columna y orden de siempre. */
export const RECORD_CARDS: Record<RecordLayoutKind, Record<RecordColumn, readonly string[]>> = {
  contacts: {
    left: ['about', 'address', 'lifecycle', 'ownership', 'customProps', 'scores'],
    right: ['ai', 'companies', 'deals', 'files', 'sequences', 'lists', 'leads', 'tickets', 'objects', 'groups', 'track', 'workflows'],
  },
  companies: {
    left: ['about', 'address', 'socials', 'lifecycle', 'ownership', 'customProps', 'rollup'],
    right: ['ai', 'contacts', 'deals', 'parent', 'children', 'files', 'leads', 'tickets', 'objects', 'groups', 'track', 'workflows'],
  },
  deals: {
    left: ['about', 'ownership', 'customProps'],
    right: ['ai', 'insight', 'contacts', 'companies', 'splits', 'files', 'tickets', 'objects', 'workflows'],
  },
  leads: {
    left: ['about', 'ownership', 'customProps'],
    right: ['contact', 'company', 'deal', 'objects', 'workflows'],
  },
  objects: {
    left: ['about', 'ownership', 'customProps'],
    right: ['contacts', 'companies', 'deals', 'leads', 'tickets', 'objects'],
  },
};

/**
 * Tarjetas que puede llevar una pestaña propia: las del Resumen y las de la
 * columna derecha (asociaciones, archivos...). Las de propiedades de la
 * izquierda no: se editan en su columna. Una tarjeta puede estar en una
 * pestaña propia y además en su lugar de siempre, como en HubSpot.
 */
export function customTabCards(entity: RecordLayoutEntity, customCards: readonly Pick<RecordCustomCard, 'id'>[] = []): string[] {
  const kind = recordLayoutKind(entity);
  // Las tarjetas armadas también pueden ir en una pestaña propia.
  return [...OVERVIEW_CARDS[kind], ...RECORD_CARDS[kind].right, ...customCards.map((c) => c.id)];
}

/** Tarjetas que no se pueden ocultar: sin "Acerca de" la ficha no tendría dónde editar lo básico. */
export const REQUIRED_CARDS: readonly string[] = ['about'];

/** Propiedades de fábrica que puede mostrar "Acerca de": todas las de la ficha. */
export const ABOUT_PROPERTIES: Record<RecordLayoutKind, readonly string[]> = {
  contacts: [
    'firstName', 'lastName', 'email', 'phone', 'jobTitle', 'website', 'mobilePhone', 'linkedinUrl', 'timeZone',
    'streetAddress', 'city', 'state', 'postalCode', 'country', 'lifecycleStage', 'leadStatus', 'source', 'companyId', 'ownerId', 'recordId',
  ],
  companies: [
    'name', 'domain', 'industry', 'companyType', 'employees', 'annualRevenue', 'phone', 'website', 'timeZone', 'description', 'foundedYear',
    'streetAddress', 'city', 'state', 'postalCode', 'country',
    'linkedinUrl', 'twitterUrl', 'facebookUrl', 'instagramUrl', 'lifecycleStage', 'ownerId', 'recordId',
  ],
  deals: ['name', 'amount', 'currency', 'closeDate', 'priority', 'source', 'description', 'dealType', 'nextStep', 'wonReason', 'ownerId', 'recordId'],
  leads: ['name', 'stageId', 'source', 'disqualifyReason', 'ownerId', 'recordId'],
  objects: ['name', 'ownerId', 'recordId'],
};

/** Lo que mostraba "Acerca de" antes de poder configurarlo (y su orden en pantalla). */
export const DEFAULT_ABOUT: Record<RecordLayoutKind, readonly string[]> = {
  contacts: ['firstName', 'lastName', 'email', 'phone', 'jobTitle', 'website', 'mobilePhone', 'linkedinUrl', 'timeZone'],
  // Ciudad y país pasaron a la tarjeta Dirección con la calle, la provincia y el código postal.
  companies: ['name', 'domain', 'industry', 'companyType', 'employees', 'annualRevenue', 'phone', 'website', 'timeZone', 'description', 'foundedYear'],
  deals: ['name', 'amount', 'currency', 'closeDate', 'priority', 'source', 'description', 'dealType', 'nextStep', 'wonReason'],
  leads: ['name', 'stageId', 'source', 'disqualifyReason'],
  objects: ['name'],
};

export const MAX_ABOUT_PROPERTIES = 40;
export const MAX_TEAM_VIEWS = 20;
export const MAX_VIEW_NAME = 60;

export interface RecordLayout {
  left: string[];
  right: string[];
  /** Tarjetas del Resumen, en orden (las ocultas van en `hidden`). */
  overview: string[];
  /** Pestañas del medio en orden (las de fábrica y las propias); la primera abre la ficha. */
  tabs: MiddleTab[];
  /** Pestañas propias: nombre y tarjetas. Su lugar en la fila es el de `tabs`. */
  customTabs: RecordCustomTab[];
  hidden: string[];
  about: string[];
  /** Tarjetas armadas (de propiedades o de reporte). Su lugar lo dan `left`, `right`, `hidden` y las pestañas propias. */
  customCards: RecordCustomCard[];
}

export interface RecordTeamView {
  id: string;
  name: string;
  teamIds: string[];
  layout: RecordLayout;
}

export interface RecordLayoutConfig {
  default: RecordLayout;
  views: RecordTeamView[];
}

export function defaultRecordLayout(entity: RecordLayoutEntity): RecordLayout {
  const kind = recordLayoutKind(entity);
  return {
    left: [...RECORD_CARDS[kind].left],
    right: [...RECORD_CARDS[kind].right],
    overview: [...OVERVIEW_CARDS[kind]],
    tabs: [...MIDDLE_TABS],
    customTabs: [],
    hidden: [],
    about: [...DEFAULT_ABOUT[kind]],
    customCards: [],
  };
}

export function defaultRecordConfig(entity: RecordLayoutEntity): RecordLayoutConfig {
  return { default: defaultRecordLayout(entity), views: [] };
}

function strings(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

/**
 * Limpia una vista: solo tarjetas del catálogo, cada una en un solo lugar,
 * "Acerca de" siempre visible, las que falten en su columna de siempre y
 * "Acerca de" con propiedades que existen (sin ninguna, la de siempre).
 */
export function sanitizeRecordLayout(
  entity: RecordLayoutEntity,
  raw: unknown,
  customNames: ReadonlySet<string>,
  opts: SanitizeOptions = {},
): RecordLayout {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const kind = recordLayoutKind(entity);
  const catalog = RECORD_CARDS[kind];
  const overviewCatalog = OVERVIEW_CARDS[kind];
  const customCards = sanitizeCustomCards(entity, r.customCards, customNames, opts.reportIds);
  const sides = new Set([...catalog.left, ...catalog.right, ...customCards.map((c) => c.id)]);
  const middle = new Set(overviewCatalog);
  const all = new Set([...sides, ...middle]);
  const seen = new Set<string>();
  const take = (list: unknown[], allowed: ReadonlySet<string>): string[] => {
    const out: string[] = [];
    for (const id of list) {
      if (typeof id !== 'string' || !allowed.has(id) || seen.has(id)) continue;
      seen.add(id);
      out.push(id);
    }
    return out;
  };
  const left = take(strings(r.left), sides);
  const right = take(strings(r.right), sides);
  const overview = take(strings(r.overview), middle);
  let hidden = take(strings(r.hidden), all);
  for (const req of REQUIRED_CARDS) {
    if (!sides.has(req) || !hidden.includes(req)) continue;
    hidden = hidden.filter((x) => x !== req);
    const column = catalog.left.includes(req) ? left : right;
    column.unshift(req);
  }
  // Tarjetas que la vista guardada no conoce (nuevas en el catálogo): en su columna de siempre.
  for (const id of catalog.left) if (!seen.has(id)) left.push(id);
  for (const id of catalog.right) if (!seen.has(id)) right.push(id);
  for (const id of overviewCatalog) if (!seen.has(id)) overview.push(id);
  // Una tarjeta armada sin lugar: las de propiedades a la izquierda, las de reporte a la derecha.
  for (const card of customCards) if (!seen.has(card.id)) (card.type === 'properties' ? left : right).push(card.id);
  const customTabs = sanitizeCustomTabs(entity, r.customTabs, customCards);
  const known = new Set<string>([...MIDDLE_TABS, ...customTabs.map((x) => x.id)]);
  const tabs: MiddleTab[] = [];
  for (const tab of strings(r.tabs)) {
    if (typeof tab === 'string' && known.has(tab) && !tabs.includes(tab as MiddleTab)) tabs.push(tab as MiddleTab);
  }
  // Las que falten en la fila (nuevas o mal guardadas): al final, las de fábrica primero.
  for (const tab of [...MIDDLE_TABS, ...customTabs.map((x) => x.id)]) if (!tabs.includes(tab)) tabs.push(tab);
  const about = sanitizeKeys(strings(r.about), ABOUT_PROPERTIES[kind], customNames, MAX_ABOUT_PROPERTIES);
  return { left, right, overview, tabs, customTabs, hidden, about: about.length ? about : [...DEFAULT_ABOUT[kind]], customCards };
}

export interface SanitizeOptions {
  /**
   * Reportes propios del workspace. Al guardar, una tarjeta de reporte con un
   * reporte que no existe queda sin reporte (null). Al leer no se pasa: un
   * reporte borrado después se muestra como faltante en la ficha.
   */
  reportIds?: ReadonlySet<string>;
}

/**
 * Tarjetas armadas limpias: id válido y sin repetir, nombre de 1 a
 * MAX_CARD_NAME caracteres, tipo conocido (las de reporte solo en contactos,
 * empresas y negocios), propiedades que existen y sin repetir, la URL de las
 * de app (http/https o null), como mucho MAX_CUSTOM_CARDS.
 */
export function sanitizeCustomCards(
  entity: RecordLayoutEntity,
  raw: unknown,
  customNames: ReadonlySet<string>,
  reportIds?: ReadonlySet<string>,
): RecordCustomCard[] {
  const kind = recordLayoutKind(entity);
  const out: RecordCustomCard[] = [];
  for (const item of strings(raw)) {
    if (!item || typeof item !== 'object') continue;
    const card = item as Record<string, unknown>;
    if (!isCustomCardId(card.id) || out.some((x) => x.id === card.id)) continue;
    const name = typeof card.name === 'string' ? card.name.trim().slice(0, MAX_CARD_NAME) : '';
    if (!name) continue;
    const type = (CUSTOM_CARD_TYPES as readonly unknown[]).includes(card.type) ? (card.type as CustomCardType) : null;
    if (!type || (type === 'report' && !reportCardsAllowed(entity))) continue;
    const properties =
      type === 'properties' ? sanitizeKeys(strings(card.properties), ABOUT_PROPERTIES[kind], customNames, MAX_CARD_PROPERTIES) : [];
    let reportId = type === 'report' && typeof card.reportId === 'string' && REPORT_ID_RE.test(card.reportId) ? card.reportId : null;
    if (reportId && reportIds && !reportIds.has(reportId)) reportId = null;
    if (type === 'app') out.push({ id: card.id, name, type, properties, reportId, url: cleanAppCardUrl(card.url) });
    else out.push({ id: card.id, name, type, properties, reportId });
    if (out.length >= MAX_CUSTOM_CARDS) break;
  }
  return out;
}

/** Tarjetas armadas que la vista muestra en algún lado (columnas o pestañas propias). */
export function placedCustomCards(layout: Pick<RecordLayout, 'customCards' | 'left' | 'right' | 'customTabs'>): RecordCustomCard[] {
  const placed = new Set([...layout.left, ...layout.right, ...layout.customTabs.flatMap((x) => x.cards)]);
  return layout.customCards.filter((c) => placed.has(c.id));
}

/**
 * Pestañas propias limpias: id válido y sin repetir, nombre de 1 a
 * MAX_TAB_NAME caracteres (sin nombre se descarta), tarjetas del catálogo de
 * pestañas sin repetir, como mucho MAX_CUSTOM_TABS.
 */
export function sanitizeCustomTabs(
  entity: RecordLayoutEntity,
  raw: unknown,
  customCards: readonly Pick<RecordCustomCard, 'id'>[] = [],
): RecordCustomTab[] {
  const allowed = new Set(customTabCards(entity, customCards));
  const out: RecordCustomTab[] = [];
  for (const item of strings(raw)) {
    if (!item || typeof item !== 'object') continue;
    const tab = item as Record<string, unknown>;
    if (!isCustomTabId(tab.id) || out.some((x) => x.id === tab.id)) continue;
    const name = typeof tab.name === 'string' ? tab.name.trim().slice(0, MAX_TAB_NAME) : '';
    if (!name) continue;
    const cards: string[] = [];
    for (const c of strings(tab.cards)) {
      if (typeof c === 'string' && allowed.has(c) && !cards.includes(c)) cards.push(c);
      if (cards.length >= MAX_TAB_CARDS) break;
    }
    out.push({ id: tab.id, name, cards });
    if (out.length >= MAX_CUSTOM_TABS) break;
  }
  return out;
}

/** Columna de siempre de una tarjeta: la izquierda, la derecha o el Resumen (las armadas: según su tipo). */
export function homeColumn(
  entity: RecordLayoutEntity,
  card: string,
  customCards: readonly Pick<RecordCustomCard, 'id' | 'type'>[] = [],
): RecordColumn | 'overview' {
  const own = customCards.find((c) => c.id === card);
  if (own) return own.type === 'properties' ? 'left' : 'right';
  const kind = recordLayoutKind(entity);
  if (OVERVIEW_CARDS[kind].includes(card)) return 'overview';
  return RECORD_CARDS[kind].left.includes(card) ? 'left' : 'right';
}

const VIEW_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

function newViewId(): string {
  return `v_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

/**
 * Limpia la configuración de un objeto. `teamIds` son los equipos de ventas del
 * workspace: un equipo que no existe se descarta. Ids de vista repetidos o
 * inválidos se reemplazan.
 */
export function sanitizeRecordConfig(
  entity: RecordLayoutEntity,
  raw: unknown,
  customNames: ReadonlySet<string>,
  teamIds: ReadonlySet<string>,
  opts: SanitizeOptions = {},
): RecordLayoutConfig {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const ids = new Set<string>();
  const views: RecordTeamView[] = [];
  for (const v of strings(r.views)) {
    if (!v || typeof v !== 'object') continue;
    const view = v as Record<string, unknown>;
    let id = typeof view.id === 'string' && VIEW_ID_RE.test(view.id) ? view.id : newViewId();
    while (ids.has(id)) id = newViewId();
    ids.add(id);
    const teams: string[] = [];
    for (const t of strings(view.teamIds)) if (typeof t === 'string' && teamIds.has(t) && !teams.includes(t)) teams.push(t);
    views.push({
      id,
      name: typeof view.name === 'string' ? view.name.trim().slice(0, MAX_VIEW_NAME) : '',
      teamIds: teams,
      layout: sanitizeRecordLayout(entity, view.layout, customNames, opts),
    });
    if (views.length >= MAX_TEAM_VIEWS) break;
  }
  return { default: sanitizeRecordLayout(entity, r.default, customNames, opts), views };
}

/** La vista que le toca a quien está en estos equipos: la primera de equipo que lo incluye, o la de por defecto. */
export function pickRecordView(config: RecordLayoutConfig, personTeams: ReadonlySet<string>): { layout: RecordLayout; viewId: string | null } {
  const view = config.views.find((v) => v.teamIds.some((t) => personTeams.has(t)));
  return view ? { layout: view.layout, viewId: view.id } : { layout: config.default, viewId: null };
}

/** Saca de "Acerca de" y de las tarjetas armadas las personalizadas que la persona no ve. */
export function recordLayoutWithoutHidden(layout: RecordLayout, hidden: ReadonlySet<string>): RecordLayout {
  if (!hidden.size) return layout;
  const visible = (k: string) => !hidden.has(customLayoutName(k) ?? '');
  return {
    ...layout,
    about: layout.about.filter(visible),
    customCards: layout.customCards.map((c) => ({ ...c, properties: c.properties.filter(visible) })),
  };
}

export function recordConfigWithoutHidden(config: RecordLayoutConfig, hidden: ReadonlySet<string>): RecordLayoutConfig {
  if (!hidden.size) return config;
  return {
    default: recordLayoutWithoutHidden(config.default, hidden),
    views: config.views.map((v) => ({ ...v, layout: recordLayoutWithoutHidden(v.layout, hidden) })),
  };
}

/** Tarjeta (del catálogo) en la que se dibuja cada sección de propiedades de la ficha. */
export function sectionCard(sectionId: string): string {
  if (sectionId === 'about' || sectionId === 'more') return 'about';
  if (sectionId === 'custom' || sectionId.startsWith('custom.') || sectionId.startsWith('custom-')) return 'customProps';
  return sectionId;
}

/**
 * Secciones de propiedades de la ficha según la vista: "Acerca de" con las
 * suyas en su orden, "Otras propiedades" con las de fábrica que salieron de
 * ella, y el resto de las secciones sin lo que ya está en "Acerca de" (las que
 * quedan vacías no se muestran). `rest` trae las secciones de siempre menos
 * "Acerca de" (dirección, ciclo de vida, grupos de personalizadas...).
 */
export function recordPropertySections<S extends { id: string; title: string; keys: string[] }>(
  entity: RecordLayoutEntity,
  about: readonly string[],
  rest: readonly S[],
  titles: { about: string; more: string },
): Array<{ id: string; title: string; keys: string[] }> {
  const inAbout = new Set(about);
  const more = DEFAULT_ABOUT[recordLayoutKind(entity)].filter((k) => !inAbout.has(k));
  const out: Array<{ id: string; title: string; keys: string[] }> = [{ id: 'about', title: titles.about, keys: [...about] }];
  if (more.length) out.push({ id: 'more', title: titles.more, keys: more });
  for (const s of rest) {
    const keys = s.keys.filter((k) => !inAbout.has(k));
    if (keys.length) out.push({ ...s, keys });
  }
  return out;
}

/** Clave de traducción (namespace crm) del nombre de una tarjeta de la ficha. */
export function recordCardLabelKey(entity: RecordLayoutEntity, card: string): string {
  return `recordLayout.cards.${recordLayoutKind(entity)}.${card}`;
}

/** Clave de traducción de una propiedad de fábrica de la ficha. */
export function recordPropertyLabelKey(entity: RecordLayoutEntity, key: string): string {
  if (key === 'recordId') return 'recordId.label';
  // El nombre de un objeto propio lleva la etiqueta que eligió el admin: la pone quien llama.
  if (isObjectRecordEntity(entity)) return key === 'ownerId' ? 'objects.owner' : 'objects.defaultPrimary';
  if (entity === 'contacts') {
    if (key === 'lifecycleStage') return 'contacts.form.lifecycle';
    if (key === 'ownerId') return 'contacts.form.owner';
    if (key === 'companyId') return 'contacts.form.company';
    return `contacts.form.${key}`;
  }
  if (entity === 'companies') {
    if (key === 'lifecycleStage') return 'companies.form.lifecycle';
    if (key === 'ownerId') return 'companies.form.owner';
    if (key === 'description' || key === 'foundedYear') return `companiesEnrich.${key}`;
    const social = /^(linkedin|twitter|facebook|instagram)Url$/.exec(key);
    if (social) return `companiesEnrich.${social[1]}`;
    return `companies.form.${key}`;
  }
  if (entity === 'leads') {
    if (key === 'stageId') return 'leads.form.stage';
    if (key === 'disqualifyReason') return 'leads.disqualify.reason';
    return `leads.form.${key}`;
  }
  if (key === 'ownerId') return 'deals.form.owner';
  return `deals.form.${key}`;
}
