/**
 * CRM — tarjetas de app de la ficha (las app cards / CRM cards de HubSpot).
 * Puro, sin server: lo usan lib/crm-app-cards.ts, la tarjeta y los tests.
 *
 * La app responde JSON con el formato de las CRM cards de HubSpot (el de
 * "data fetch URL"), así un backend hecho para HubSpot sirve casi sin cambios:
 *
 * ```json
 * {
 *   "results": [
 *     { "objectId": 1, "title": "Ticket #42", "link": "https://app.example.com/t/42",
 *       "properties": [
 *         { "label": "Status", "dataType": "STATUS", "value": "Open", "optionType": "WARNING" },
 *         { "label": "Total", "dataType": "CURRENCY", "value": 1200, "currencyCode": "USD" },
 *         { "label": "Due", "dataType": "DATE", "value": "2026-12-31" }
 *       ] }
 *   ],
 *   "primaryAction": { "uri": "https://app.example.com/new", "label": "Create ticket" },
 *   "allItemsLinkUrl": "https://app.example.com/tickets"
 * }
 * ```
 *
 * Todo lo que llega se limpia acá: textos cortados a su largo, links solo
 * http(s), como mucho APP_CARD_LIMITS de cada cosa. Lo que no se entiende se
 * descarta en vez de romper la tarjeta.
 */

export const APP_CARD_LIMITS = {
  results: 10,
  properties: 20,
  title: 200,
  label: 80,
  value: 500,
  linkLabel: 80,
} as const;

export const APP_CARD_DATA_TYPES = ['STRING', 'NUMBER', 'CURRENCY', 'DATE', 'DATETIME', 'EMAIL', 'LINK', 'STATUS', 'BOOLEAN'] as const;
export type AppCardDataType = (typeof APP_CARD_DATA_TYPES)[number];

export const APP_CARD_TONES = ['default', 'success', 'warning', 'danger', 'info'] as const;
export type AppCardTone = (typeof APP_CARD_TONES)[number];

export interface AppCardProperty {
  label: string;
  type: AppCardDataType;
  /** El valor como texto; los números, las fechas y los booleanos los formatea la tarjeta. */
  value: string;
  /** LINK: a dónde lleva (http/https). EMAIL: la dirección. */
  href?: string;
  /** CURRENCY: código ISO de 3 letras. */
  currency?: string;
  /** STATUS: color del estado. */
  tone?: AppCardTone;
}

export interface AppCardResult {
  title: string;
  link: string | null;
  properties: AppCardProperty[];
}

export interface AppCardAction {
  label: string;
  href: string;
}

export interface AppCardContent {
  results: AppCardResult[];
  /** Cuántos ítems tiene la app en total (si lo dice y son más que los que muestra). */
  total: number | null;
  primaryAction: AppCardAction | null;
  allItemsUrl: string | null;
}

/** Por qué una tarjeta no se pudo dibujar. Cada código tiene su texto en crm.recordLayout.appCard.errors. */
export const APP_CARD_ERRORS = ['not_configured', 'unsafe_url', 'timeout', 'http_error', 'bad_response', 'unreachable'] as const;
export type AppCardError = (typeof APP_CARD_ERRORS)[number];

function text(v: unknown, max: number): string {
  if (typeof v === 'string') return v.trim().slice(0, max);
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  return '';
}

/** Un link http(s) absoluto, o null. */
export function httpLink(v: unknown): string | null {
  if (typeof v !== 'string' || !v.trim() || v.length > 2000) return null;
  try {
    const u = new URL(v.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

const TONE_OF: Record<string, AppCardTone> = {
  DEFAULT: 'default',
  SUCCESS: 'success',
  WARNING: 'warning',
  DANGER: 'danger',
  ERROR: 'danger',
  INFO: 'info',
};

/** Una propiedad de un resultado, limpia; null si no tiene rótulo ni valor que mostrar. */
export function cleanAppCardProperty(raw: unknown): AppCardProperty | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const label = text(r.label, APP_CARD_LIMITS.label);
  const declared = typeof r.dataType === 'string' ? r.dataType.toUpperCase() : 'STRING';
  let type: AppCardDataType = (APP_CARD_DATA_TYPES as readonly string[]).includes(declared) ? (declared as AppCardDataType) : 'STRING';
  let value = text(r.value, APP_CARD_LIMITS.value);
  const out: AppCardProperty = { label, type, value };
  if (type === 'NUMBER' || type === 'CURRENCY') {
    const n = typeof r.value === 'number' ? r.value : Number(value);
    if (!value || !Number.isFinite(n)) type = 'STRING';
    else value = String(n);
    if (type === 'CURRENCY' && typeof r.currencyCode === 'string' && /^[A-Za-z]{3}$/.test(r.currencyCode)) out.currency = r.currencyCode.toUpperCase();
    else if (type === 'CURRENCY') type = 'NUMBER';
  } else if (type === 'DATE' || type === 'DATETIME') {
    // HubSpot manda milisegundos o "YYYY-MM-DD"; también se acepta ISO.
    const ms = typeof r.value === 'number' ? r.value : /^\d{10,}$/.test(value) ? Number(value) : Date.parse(value);
    if (!Number.isFinite(ms)) type = 'STRING';
    else value = new Date(ms).toISOString();
  } else if (type === 'BOOLEAN') {
    if (r.value === true || value.toLowerCase() === 'true') value = 'true';
    else if (r.value === false || value.toLowerCase() === 'false') value = 'false';
    else type = 'STRING';
  } else if (type === 'LINK') {
    const href = httpLink(r.value);
    if (!href) type = 'STRING';
    else {
      out.href = href;
      value = text(r.linkLabel, APP_CARD_LIMITS.linkLabel) || href;
    }
  } else if (type === 'EMAIL') {
    if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(value)) type = 'STRING';
    else out.href = `mailto:${value}`;
  } else if (type === 'STATUS') {
    const tone = typeof r.optionType === 'string' ? TONE_OF[r.optionType.toUpperCase()] : undefined;
    out.tone = tone ?? 'default';
  }
  if (!label && !value) return null;
  out.type = type;
  out.value = value;
  if (type !== 'LINK' && type !== 'EMAIL') delete out.href;
  if (type !== 'CURRENCY') delete out.currency;
  if (type !== 'STATUS') delete out.tone;
  return out;
}

function cleanAction(raw: unknown): AppCardAction | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const href = httpLink(r.uri ?? r.url ?? r.href);
  const label = text(r.label, APP_CARD_LIMITS.linkLabel);
  return href && label ? { label, href } : null;
}

/** La respuesta de la app, limpia; null si no es un objeto con `results` (una lista). */
export function parseAppCardResponse(raw: unknown): AppCardContent | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.results)) return null;
  const results: AppCardResult[] = [];
  for (const item of r.results) {
    if (!item || typeof item !== 'object') continue;
    const it = item as Record<string, unknown>;
    const properties: AppCardProperty[] = [];
    for (const p of Array.isArray(it.properties) ? it.properties : []) {
      const clean = cleanAppCardProperty(p);
      if (clean) properties.push(clean);
      if (properties.length >= APP_CARD_LIMITS.properties) break;
    }
    const title = text(it.title, APP_CARD_LIMITS.title);
    if (!title && !properties.length) continue;
    results.push({ title, link: httpLink(it.link), properties });
    if (results.length >= APP_CARD_LIMITS.results) break;
  }
  const total = typeof r.totalCount === 'number' && Number.isFinite(r.totalCount) && r.totalCount > results.length ? Math.floor(r.totalCount) : null;
  return { results, total, primaryAction: cleanAction(r.primaryAction), allItemsUrl: httpLink(r.allItemsLinkUrl) };
}
