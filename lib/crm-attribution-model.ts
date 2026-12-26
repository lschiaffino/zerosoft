/**
 * CRM — modelos de atribución (sin base de datos: sirve en el cliente).
 * Lo que lee la base está en lib/crm-attribution.ts.
 */
export const ATTRIBUTION_TYPES = ['contact', 'deal', 'revenue'] as const;
export type AttributionType = (typeof ATTRIBUTION_TYPES)[number];

export const ATTRIBUTION_MODELS = ['first', 'last', 'linear', 'u_shaped', 'w_shaped', 'full_path', 'time_decay'] as const;
export type AttributionModel = (typeof ATTRIBUTION_MODELS)[number];

/**
 * Los modelos que tiene cada reporte, como en HubSpot: en W necesita la
 * creación del deal (deals y revenue) y el de recorrido completo además el
 * cierre ganado (solo revenue).
 */
export function modelsFor(type: AttributionType): AttributionModel[] {
  if (type === 'contact') return ATTRIBUTION_MODELS.filter((m) => m !== 'w_shaped' && m !== 'full_path');
  if (type === 'deal') return ATTRIBUTION_MODELS.filter((m) => m !== 'full_path');
  return [...ATTRIBUTION_MODELS];
}

/** Hitos de una conversión que usan los modelos en W y de recorrido completo ('YYYY-MM-DD HH:MM:SS', UTC). */
export interface Milestones {
  /** Creación del contacto (el lead) del deal: el más viejo de sus contactos. */
  lead?: string;
  /** Creación del deal. */
  deal?: string;
  /** Cierre ganado del deal. */
  won?: string;
}

/** Margen para el envío que crea al contacto (se guarda apenas después que él). */
export const CREATE_SLACK_MS = 5 * 60_000;

/** Lo que reciben los toques de cada hito en W (30 % cada uno) y de recorrido completo (22,5 %); el resto, 10 %, va a los demás. */
const MILESTONE_SHARE = { w_shaped: 0.3, full_path: 0.225 } as const;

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
  /** Los modelos de este reporte (modelsFor), en el orden en que se muestran. */
  models: AttributionModel[];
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

/** Índice del último toque hasta ese momento (más el margen); -1 si no hubo ninguno. */
function lastUpTo(touches: Array<Pick<Touch, 'at'>>, at: string | undefined, slack = 0): number {
  if (!at) return -1;
  const end = ms(at) + slack;
  let idx = -1;
  touches.forEach((t, i) => {
    if (ms(t.at) <= end) idx = i;
  });
  return idx;
}

/**
 * En W y de recorrido completo: cada hito (primer toque, creación del lead,
 * creación del deal y, en el completo, el cierre ganado) le da su parte al
 * último toque hasta ese momento; el 10 % que queda se reparte entre los
 * toques que no son de ningún hito. Si un hito no tiene toque, o si no quedan
 * otros toques, se reparte lo que hay en proporción, así siempre suma 1.
 */
function milestoneWeights(model: 'w_shaped' | 'full_path', touches: Array<Pick<Touch, 'at'>>, convertedAt: string, m: Milestones): number[] {
  const n = touches.length;
  const share = MILESTONE_SHARE[model];
  const slots = [0, lastUpTo(touches, m.lead, CREATE_SLACK_MS), lastUpTo(touches, m.deal ?? convertedAt)];
  if (model === 'full_path') slots.push(lastUpTo(touches, m.won ?? convertedAt));
  const raw = touches.map(() => 0);
  const inSlot = new Set<number>();
  for (const i of slots) {
    if (i < 0) continue;
    raw[i] += share;
    inSlot.add(i);
  }
  const rest = touches.map((_, i) => i).filter((i) => !inSlot.has(i));
  if (rest.length) for (const i of rest) raw[i] += (1 - share * slots.length) / rest.length;
  const sum = raw.reduce((a, b) => a + b, 0);
  return sum > 0 ? raw.map((w) => w / sum) : touches.map(() => 1 / n);
}

/**
 * Pesos de cada toque (ordenados del más viejo al más nuevo) según el modelo;
 * suman 1. `at` y `convertedAt` importan para el decaimiento temporal y los
 * hitos (`milestones`) para los modelos en W y de recorrido completo.
 */
export function modelWeights(model: AttributionModel, touches: Array<Pick<Touch, 'at'>>, convertedAt: string, milestones: Milestones = {}): number[] {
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
    case 'w_shaped':
    case 'full_path':
      return milestoneWeights(model, touches, convertedAt, milestones);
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
  milestones?: Milestones;
}

/** Suma el crédito de cada conversión por la dimensión, con todos los modelos pedidos a la vez (los demás quedan en 0). */
export function attribute(conversions: Conversion[], dimension: AttributionDimension, models: readonly AttributionModel[] = ATTRIBUTION_MODELS): AttributionRow[] {
  const rows = new Map<string, AttributionRow>();
  const zero = () => Object.fromEntries(ATTRIBUTION_MODELS.map((m) => [m, 0])) as Record<AttributionModel, number>;
  for (const conv of conversions) {
    for (const model of models) {
      const w = modelWeights(model, conv.touches, conv.at, conv.milestones);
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
