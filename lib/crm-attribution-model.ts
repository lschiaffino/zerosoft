/**
 * CRM — modelos de atribución (sin base de datos: sirve en el cliente).
 * Lo que lee la base está en lib/crm-attribution.ts.
 */
export const ATTRIBUTION_TYPES = ['contact', 'deal', 'revenue'] as const;
export type AttributionType = (typeof ATTRIBUTION_TYPES)[number];

export const ATTRIBUTION_MODELS = ['first', 'last', 'linear', 'u_shaped', 'time_decay'] as const;
export type AttributionModel = (typeof ATTRIBUTION_MODELS)[number];

export const ATTRIBUTION_DIMENSIONS = ['channel', 'campaign', 'form'] as const;
export type AttributionDimension = (typeof ATTRIBUTION_DIMENSIONS)[number];

/** Vida media del decaimiento temporal, en días (la de HubSpot). */
export const TIME_DECAY_HALF_LIFE_DAYS = 7;

const DAY_MS = 86_400_000;

export interface Touch {
  /** 'YYYY-MM-DD HH:MM:SS' (UTC, como guarda la base). */
  at: string;
  channel: string;
  campaign: string;
  /** Id del formulario; '' si es el origen del registro. */
  formId: string;
  formName: string;
  /** true: toque de un envío de formulario; false: el origen del registro. */
  tracked: boolean;
}

export interface AttributionRow {
  key: string;
  /** Nombre del formulario (dimensión `form`); '' para las demás. */
  label: string;
  credit: Record<AttributionModel, number>;
  value: Record<AttributionModel, number>;
}

export interface AttributionReport {
  type: AttributionType;
  dimension: AttributionDimension;
  conversions: number;
  /** Conversiones con al menos un envío de formulario antes. */
  tracked: number;
  /** Monto total (deals y revenue, en la moneda base); 0 para contactos. */
  totalValue: number;
  rows: AttributionRow[];
  /** Se cortó en el máximo de conversiones que lee (lib/crm-attribution.ts). */
  truncated: boolean;
}

const SEARCH_HOSTS = /(^|\.)(google|bing|duckduckgo|yahoo|yandex|baidu|ecosia|brave|search)\./;
const SOCIAL_HOSTS = /(^|\.)(facebook|fb|instagram|linkedin|lnkd|twitter|x|t|tiktok|youtube|youtu|reddit|pinterest|threads|whatsapp|wa)\.(com|me|co|net|be|in)$/;
const SOCIAL_SOURCES = /^(facebook|fb|instagram|ig|linkedin|twitter|x|tiktok|youtube|reddit|pinterest|threads|whatsapp|meta)$/;

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** Canal de un envío según sus utm_*, gclid/fbclid y el referrer (como las fuentes de HubSpot). */
export function touchChannel(utm: Record<string, string>, referrer: string, pageUrl = ''): string {
  const medium = (utm.utm_medium ?? '').trim().toLowerCase();
  const source = (utm.utm_source ?? '').trim().toLowerCase();
  if (utm.gclid || /^(cpc|ppc|paid|paid[-_ ]?(search|social)|display|banner|cpm|cpv|retargeting|ads?)$/.test(medium)) return 'ads';
  if (/^(e-?mail|newsletter)$/.test(medium) || source === 'email' || source === 'newsletter') return 'email';
  if (/^(social|social[-_ ]?(network|media)|sm|organic[-_ ]?social)$/.test(medium) || SOCIAL_SOURCES.test(source) || utm.fbclid) return 'social';
  if (medium === 'event' || medium === 'events') return 'event';
  if (medium === 'referral' || medium === 'affiliate' || medium === 'partner') return 'referral';
  if (medium === 'organic' || SEARCH_HOSTS.test(`${source}.`)) return 'organic';
  if (source || medium) return 'other';
  const ref = hostOf(referrer);
  if (!ref || ref === hostOf(pageUrl)) return 'direct';
  if (SEARCH_HOSTS.test(ref)) return 'organic';
  if (SOCIAL_HOSTS.test(ref)) return 'social';
  return 'referral';
}

export function parseUtm(json: string): Record<string, string> {
  try {
    const v = JSON.parse(json) as unknown;
    if (!v || typeof v !== 'object') return {};
    const out: Record<string, string> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (typeof x === 'string') out[k] = x;
    return out;
  } catch {
    return {};
  }
}

export const ms = (at: string) => Date.parse(`${at.replace(' ', 'T')}${/Z|[+-]\d\d:?\d\d$/.test(at) ? '' : 'Z'}`);

/**
 * Pesos de cada toque (ordenados del más viejo al más nuevo) según el modelo;
 * suman 1. `at` y `convertedAt` solo importan para el decaimiento temporal.
 */
export function modelWeights(model: AttributionModel, touches: Array<Pick<Touch, 'at'>>, convertedAt: string): number[] {
  const n = touches.length;
  if (!n) return [];
  if (n === 1) return [1];
  switch (model) {
    case 'first':
      return touches.map((_, i) => (i === 0 ? 1 : 0));
    case 'last':
      return touches.map((_, i) => (i === n - 1 ? 1 : 0));
    case 'linear':
      return touches.map(() => 1 / n);
    case 'u_shaped':
      if (n === 2) return [0.5, 0.5];
      return touches.map((_, i) => (i === 0 || i === n - 1 ? 0.4 : 0.2 / (n - 2)));
    case 'time_decay': {
      const end = ms(convertedAt);
      const raw = touches.map((t) => {
        const days = Math.max(0, (end - ms(t.at)) / DAY_MS);
        return Number.isFinite(days) ? 2 ** (-days / TIME_DECAY_HALF_LIFE_DAYS) : 1;
      });
      const sum = raw.reduce((a, b) => a + b, 0) || 1;
      return raw.map((w) => w / sum);
    }
  }
}

function keyOf(t: Touch, dimension: AttributionDimension): string {
  if (dimension === 'channel') return t.channel;
  if (dimension === 'campaign') return t.campaign;
  return t.formId;
}

export interface Conversion {
  at: string;
  value: number;
  touches: Touch[];
}

/** Suma el crédito de cada conversión por la dimensión, con todos los modelos a la vez. */
export function attribute(conversions: Conversion[], dimension: AttributionDimension): AttributionRow[] {
  const rows = new Map<string, AttributionRow>();
  const zero = () => Object.fromEntries(ATTRIBUTION_MODELS.map((m) => [m, 0])) as Record<AttributionModel, number>;
  for (const conv of conversions) {
    for (const model of ATTRIBUTION_MODELS) {
      const w = modelWeights(model, conv.touches, conv.at);
      conv.touches.forEach((t, i) => {
        if (!w[i]) return;
        const key = keyOf(t, dimension);
        let row = rows.get(key);
        if (!row) {
          row = { key, label: dimension === 'form' ? t.formName : '', credit: zero(), value: zero() };
          rows.set(key, row);
        }
        row.credit[model] += w[i];
        row.value[model] += w[i] * conv.value;
      });
    }
  }
  return [...rows.values()];
}

/** Ordena por el crédito del modelo elegido (y por monto), las vacías ('') al final. */
export function sortRows(rows: AttributionRow[], model: AttributionModel, byValue: boolean): AttributionRow[] {
  return [...rows].sort((a, b) => {
    if (!a.key !== !b.key) return a.key ? -1 : 1;
    const x = byValue ? b.value[model] - a.value[model] : b.credit[model] - a.credit[model];
    return x || b.credit[model] - a.credit[model] || a.key.localeCompare(b.key);
  });
}
