/**
 * Extras de web analytics, la parte pura: canal de cada visita (función y el
 * mismo cálculo en SQL), filtros de la página y percentiles de web vitals.
 * Las listas de dominios son constantes: lo único que entra al SQL como literal.
 */
import { VITAL_METRICS, VITAL_THRESHOLDS, vitalRating, type ChannelKey, type VitalMetric, type VitalSummary, type VitalsResult, type WebFilter } from './more-types';
import type { Frag } from './sql-build';
import type { ActiveHours } from './types';

export const EMAIL_DOMAINS = ['mail.google.com', 'outlook.live.com', 'outlook.office.com', 'outlook.office365.com', 'mail.yahoo.com', 'mail.proton.me', 'mail.aol.com', 'mail.zoho.com'];
export const SEARCH_DOMAINS = ['bing.com', 'duckduckgo.com', 'yahoo.com', 'yandex.com', 'yandex.ru', 'baidu.com', 'ecosia.org', 'search.brave.com', 'naver.com', 'qwant.com', 'startpage.com', 'kagi.com', 'ask.com', 'aol.com', 'seznam.cz', 'sogou.com'];
export const SOCIAL_DOMAINS = ['facebook.com', 'instagram.com', 'threads.net', 'x.com', 'twitter.com', 't.co', 'linkedin.com', 'lnkd.in', 'youtube.com', 'youtu.be', 'tiktok.com', 'reddit.com', 'pinterest.com', 'snapchat.com', 'tumblr.com', 'bsky.app', 'mastodon.social', 'discord.com', 't.me', 'whatsapp.com', 'wa.me', 'quora.com', 'vk.com', 'news.ycombinator.com'];

const PAID_MEDIUMS = ['cpc', 'ppc', 'paid', 'paidsearch', 'paid-search', 'paid_search', 'sem', 'cpm', 'cpv', 'display', 'retargeting'];
const PAID_SOCIAL_MEDIUMS = ['paidsocial', 'paid-social', 'paid_social', 'social-paid', 'social_paid', 'psocial'];
const SOCIAL_MEDIUMS = ['social', 'social-network', 'social-media', 'sm', 'organic-social', 'organic_social'];
const EMAIL_VALUES = ['email', 'e-mail', 'e_mail', 'newsletter', 'mail'];
const SEARCH_SOURCES = ['google', 'bing', 'duckduckgo', 'yahoo', 'yandex', 'baidu', 'ecosia', 'brave', 'naver'];
const SOCIAL_SOURCES = ['facebook', 'fb', 'instagram', 'ig', 'threads', 'x', 'twitter', 'linkedin', 'youtube', 'tiktok', 'reddit', 'pinterest', 'snapchat', 'meta', 'bluesky', 'whatsapp', 'telegram'];
const PAID_SEARCH_CLICK = ['gclid=', 'gbraid=', 'wbraid=', 'msclkid='];
const PAID_SOCIAL_CLICK = ['ttclid=', 'twclid=', 'li_fat_id='];

const domainMatches = (d: string, list: readonly string[]) => list.some((x) => d === x || d.endsWith(`.${x}`));
/** google.com, google.com.ar, google.de… (no docs.google.com: ese es una referencia). */
const isGoogle = (d: string) => d.startsWith('google.');

export interface ChannelInput {
  referringDomain?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  url?: string | null;
}

/**
 * Canal de una visita, en orden: anuncios (utm_medium o id de click), email,
 * red social, buscador, referencia y directo. Tiene que dar lo mismo que channelSql.
 */
export function channelType(input: ChannelInput): ChannelKey {
  const d = (input.referringDomain ?? '').toLowerCase().trim();
  const domain = d === '$direct' ? '' : d;
  const source = (input.utmSource ?? '').toLowerCase().trim();
  const medium = (input.utmMedium ?? '').toLowerCase().trim();
  const url = (input.url ?? '').toLowerCase();
  const isSocial = domainMatches(domain, SOCIAL_DOMAINS) || SOCIAL_SOURCES.includes(source);
  if (PAID_SOCIAL_MEDIUMS.includes(medium) || PAID_SOCIAL_CLICK.some((c) => url.includes(c))) return 'paid_social';
  if (PAID_MEDIUMS.includes(medium)) return isSocial ? 'paid_social' : 'paid_search';
  if (PAID_SEARCH_CLICK.some((c) => url.includes(c))) return 'paid_search';
  if (EMAIL_VALUES.includes(medium) || EMAIL_VALUES.includes(source) || domainMatches(domain, EMAIL_DOMAINS)) return 'email';
  if (SOCIAL_MEDIUMS.includes(medium) || isSocial) return 'organic_social';
  if (medium === 'organic' || SEARCH_SOURCES.includes(source) || isGoogle(domain) || domainMatches(domain, SEARCH_DOMAINS)) return 'organic_search';
  if (domain || source || medium) return 'referral';
  return 'direct';
}

/** Literal SQL de las listas de arriba. Si alguien suma algo raro a una lista, falla en vez de armar SQL. */
const lit = (s: string) => {
  if (!/^[%a-z0-9._=-]+$/.test(s)) throw new Error('invalid_channel_literal');
  return `'${s}'`;
};
const inList = (expr: string, list: readonly string[]) => `${expr} IN (${list.map(lit).join(',')})`;
const domainSql = (d: string, list: readonly string[]) => `(${inList(d, list)} OR ${list.map((x) => `${d} LIKE ${lit(`%.${x}`)}`).join(' OR ')})`;
const urlAnySql = (u: string, list: readonly string[]) => `(${list.map((x) => `instr(${u}, ${lit(x)}) > 0`).join(' OR ')})`;

/** La misma cuenta que channelType, en SQL. */
export function channelSql(alias = 'e'): string {
  // Venir del propio sitio no es una fuente.
  const d = `lower(trim(COALESCE(NULLIF(NULLIF(${alias}.referring_domain, '$direct'), ${alias}.host), '')))`;
  const s = `lower(trim(COALESCE(${alias}.utm_source, '')))`;
  const m = `lower(trim(COALESCE(${alias}.utm_medium, '')))`;
  const u = `lower(COALESCE(${alias}.url, ''))`;
  const social = `(${domainSql(d, SOCIAL_DOMAINS)} OR ${inList(s, SOCIAL_SOURCES)})`;
  return `(CASE
    WHEN ${inList(m, PAID_SOCIAL_MEDIUMS)} OR ${urlAnySql(u, PAID_SOCIAL_CLICK)} THEN 'paid_social'
    WHEN ${inList(m, PAID_MEDIUMS)} THEN CASE WHEN ${social} THEN 'paid_social' ELSE 'paid_search' END
    WHEN ${urlAnySql(u, PAID_SEARCH_CLICK)} THEN 'paid_search'
    WHEN ${inList(m, EMAIL_VALUES)} OR ${inList(s, EMAIL_VALUES)} OR ${domainSql(d, EMAIL_DOMAINS)} THEN 'email'
    WHEN ${inList(m, SOCIAL_MEDIUMS)} OR ${social} THEN 'organic_social'
    WHEN ${m} = 'organic' OR ${inList(s, SEARCH_SOURCES)} OR ${d} LIKE 'google.%' OR ${domainSql(d, SEARCH_DOMAINS)} THEN 'organic_search'
    WHEN ${d} != '' OR ${s} != '' OR ${m} != '' THEN 'referral'
    ELSE 'direct' END)`;
}

const FILTER_COLUMNS: Record<Exclude<WebFilter['key'], 'channel' | 'referrer' | 'utm_content' | 'utm_term'>, string> = {
  path: 'pathname',
  host: 'host',
  device: 'device',
  country: 'country',
  utm: 'utm_source',
  utm_medium: 'utm_medium',
  utm_campaign: 'utm_campaign',
  browser: 'browser',
  os: 'os',
};

/**
 * utm_content y utm_term no tienen columna: el snippet los manda como propiedades del pageview.
 * Un valor vacío cuenta como que no vino.
 */
export function utmPropSql(key: 'utm_content' | 'utm_term', alias = 'e'): string {
  return `NULLIF(trim(json_extract(${alias}.properties, '$.${key}')), '')`;
}

/** La expresión SQL de cada filtro (y de cada tabla del tablero web). */
export function webColumnSql(key: WebFilter['key'], alias = 'e'): string {
  if (key === 'channel') return channelSql(alias);
  if (key === 'referrer') return referrerSql(alias);
  if (key === 'utm_content' || key === 'utm_term') return utmPropSql(key, alias);
  return `${alias}.${FILTER_COLUMNS[key]}`;
}

/** El sitio de donde vino: el propio cuenta como directo. */
export function referrerSql(alias = 'e'): string {
  return `(CASE WHEN ${alias}.referring_domain = ${alias}.host THEN '$direct' ELSE ${alias}.referring_domain END)`;
}

/** Filtros de la página (AND). '(none)' es la fila "desconocido" de cada tabla. */
export function webFiltersSql(filters: readonly WebFilter[], alias = 'e'): Frag {
  const parts: string[] = [];
  const args: Array<string | number | null> = [];
  for (const f of filters) {
    const col = webColumnSql(f.key, alias);
    if (f.value === '(none)') {
      parts.push(`${col} IS NULL`);
    } else {
      parts.push(`${col} = ?`);
      args.push(f.value);
    }
  }
  return { sql: parts.join(' AND '), args };
}

export function percentile(sorted: readonly number[], p: number): number | null {
  if (!sorted.length) return null;
  const rank = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank))];
}

/** Número reportado por el navegador → válido y acotado (null si no sirve: no cuenta como muestra). */
export function cleanVital(metric: VitalMetric, raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
  if (!Number.isFinite(n) || n < 0 || n > VITAL_THRESHOLDS[metric].max) return null;
  return n;
}

export interface VitalRow {
  path: string | null;
  LCP?: unknown;
  INP?: unknown;
  CLS?: unknown;
  FCP?: unknown;
}

function summarize(metric: VitalMetric, values: number[]): VitalSummary {
  const sorted = [...values].sort((a, b) => a - b);
  const p75 = percentile(sorted, 75);
  return { metric, p75, samples: sorted.length, rating: p75 === null ? null : vitalRating(metric, p75) };
}

/** p75 por métrica y por página (las N con más muestras) sobre filas ya acotadas. */
export function computeVitals(rows: readonly VitalRow[], truncated: boolean, maxPages = 20): VitalsResult {
  const all: Record<VitalMetric, number[]> = { LCP: [], INP: [], CLS: [], FCP: [] };
  const byPage = new Map<string, { samples: number; values: Record<VitalMetric, number[]> }>();
  for (const r of rows) {
    const path = r.path ?? '(none)';
    let page = byPage.get(path);
    if (!page) {
      page = { samples: 0, values: { LCP: [], INP: [], CLS: [], FCP: [] } };
      byPage.set(path, page);
    }
    let any = false;
    for (const m of VITAL_METRICS) {
      const v = cleanVital(m, r[m]);
      if (v === null) continue;
      all[m].push(v);
      page.values[m].push(v);
      any = true;
    }
    if (any) page.samples++;
  }
  const pages = [...byPage.entries()]
    .filter(([, p]) => p.samples > 0)
    .sort((a, b) => b[1].samples - a[1].samples || a[0].localeCompare(b[0]))
    .slice(0, maxPages)
    .map(([path, p]) => ({ path, samples: p.samples, metrics: VITAL_METRICS.map((m) => summarize(m, p.values[m])) }));
  return {
    metrics: VITAL_METRICS.map((m) => summarize(m, all[m])),
    pages,
    samples: [...byPage.values()].reduce((a, p) => a + p.samples, 0),
    truncated,
  };
}

export interface ActiveHourRow {
  /** Día de la semana de SQLite (%w): 0 es domingo. */
  dow: number;
  hour: number;
  visitors: number;
  views: number;
}

/** Arma la grilla de horas activas; las celdas sin datos quedan en 0 y lo que no es un día u hora válido se ignora. */
export function activeHoursGrid(rows: readonly ActiveHourRow[]): ActiveHours {
  const empty = () => Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  const out: ActiveHours = { visitors: empty(), pageviews: empty() };
  for (const r of rows) {
    const dow = Number(r.dow);
    const hour = Number(r.hour);
    if (!Number.isInteger(dow) || dow < 0 || dow > 6 || !Number.isInteger(hour) || hour < 0 || hour > 23) continue;
    const day = (dow + 6) % 7;
    out.visitors[day][hour] += Number(r.visitors) || 0;
    out.pageviews[day][hour] += Number(r.views) || 0;
  }
  return out;
}

/** Parte de los visitantes que convirtió (0 a 1). Sin visitantes es 0; nunca pasa de 1. */
export function conversionRate(converted: number, visitors: number): number {
  if (!(visitors > 0) || !(converted > 0)) return 0;
  return Math.min(1, converted / visitors);
}

/** Nombre de un sitio para comparar: sin puerto, sin www. y en minúscula. */
function siteName(host: string): string {
  const h = host.trim().toLowerCase().replace(/:\d*$/, '');
  return h.startsWith('www.') ? h.slice(4) : h;
}

/**
 * El link de un clic, si sale del sitio (outbound clicks de PostHog): una URL http(s) a otro
 * dominio que el de la página. Vuelve la URL sin el #fragmento, o null. Tiene que dar lo mismo que outboundSql.
 */
export function outboundHref(href: string | null | undefined, pageHost: string | null | undefined): string | null {
  if (typeof href !== 'string') return null;
  const lower = href.slice(0, 8).toLowerCase();
  if (!lower.startsWith('http://') && !lower.startsWith('https://')) return null;
  const hash = href.indexOf('#');
  const url = hash >= 0 ? href.slice(0, hash) : href;
  const rest = url.slice(url.indexOf('://') + 3);
  const slash = rest.indexOf('/');
  const target = siteName(slash >= 0 ? rest.slice(0, slash) : rest);
  if (!target) return null;
  return target === siteName(pageHost ?? '') ? null : url;
}

/**
 * La misma cuenta que outboundHref en SQL, sobre un FROM que ya trae `href` y `site`: devuelve
 * el SELECT con `url` (la URL sin #) y `outbound` (1 si sale del sitio). En capas para no repetir expresiones.
 */
export function outboundSql(from: string): string {
  const cut = (x: string, ch: string) => `(CASE WHEN instr(${x}, '${ch}') > 0 THEN substr(${x}, 1, instr(${x}, '${ch}') - 1) ELSE ${x} END)`;
  const name = (x: string) => `(CASE WHEN ${x} LIKE 'www.%' THEN substr(${x}, 5) ELSE ${x} END)`;
  return `SELECT o3.*, CASE WHEN o3.target != '' AND o3.target != ${name('o3.site_host')} THEN 1 ELSE 0 END AS outbound FROM (
    SELECT o2.*, ${name(`lower(${cut('o2.target_raw', ':')})`)} AS target, lower(${cut("trim(COALESCE(o2.site, ''))", ':')}) AS site_host FROM (
      SELECT o1.*, ${cut("substr(o1.url, instr(o1.url, '://') + 3)", '/')} AS target_raw FROM (
        SELECT o0.*, ${cut('o0.href', '#')} AS url FROM (${from}) o0
        WHERE lower(substr(o0.href, 1, 7)) = 'http://' OR lower(substr(o0.href, 1, 8)) = 'https://'
      ) o1
    ) o2
  ) o3`;
}
