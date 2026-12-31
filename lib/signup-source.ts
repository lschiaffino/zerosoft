/**
 * De dónde llega la gente que se crea una cuenta (con su permiso).
 *
 * - Al cargar cualquier página, SOURCE_CAPTURE_SCRIPT (en línea, en el layout raíz) anota en memoria de la página
 *   (window.__zsSrc, no en el navegador) el sitio de origen (solo el dominio, si es de afuera), los códigos UTM del
 *   link, `ref`, qué tipo de id de anuncio traía el link (gclid, fbclid…: el nombre, nunca el valor) y la primera
 *   página. Si la persona ya aceptó las cookies de analítica (cookie zs_consent=yes) y todavía no hay zs_src, la
 *   escribe.
 * - El banner (components/site/CookieConsent.tsx) pregunta una vez. Aceptar guarda zs_consent=yes y escribe zs_src
 *   con lo de la página en la que entró; rechazar guarda zs_consent=no y no se escribe nada.
 * - zs_src dura SOURCE_MAX_AGE_S (primer contacto: no se pisa). Al terminar el alta (/api/onboarding) se guarda una
 *   vez en user_signup_source y la cookie se borra.
 *
 * Nada de esto identifica a la persona ni la sigue en otros sitios: es una cookie propia de zerosoft.ai.
 */

export const CONSENT_COOKIE = 'zs_consent';
export const SOURCE_COOKIE = 'zs_src';
export const SOURCE_MAX_AGE_S = 30 * 86_400;
export const CONSENT_MAX_AGE_S = 365 * 86_400;
/** Ids de anuncios que se reconocen (se guarda cuál vino, no su valor). */
export const CLICK_IDS = ['gclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid', 'ttclid', 'li_fat_id', 'twclid', 'rdt_cid', 'epik'] as const;
const UTM = ['source', 'medium', 'campaign', 'term', 'content'] as const;
const MAX_VALUE = 100;
const MAX_PATH = 200;
/** Un alta guarda el origen solo si la cuenta es nueva (no a alguien que vuelve a pasar por el onboarding). */
export const SIGNUP_WINDOW_MS = 2 * 86_400_000;

/**
 * Script en línea (va en el layout raíz y su hash en la CSP, lib/csp.ts). Corre antes de que la app navegue del lado
 * del cliente: `location` y `document.referrer` son los de la entrada.
 */
export const SOURCE_CAPTURE_SCRIPT =
  'try{(function(){var l=location,p=new URLSearchParams(l.search),o={},r="";' +
  'try{r=document.referrer?new URL(document.referrer).hostname.toLowerCase():""}catch(e){}' +
  'if(r&&r!==l.hostname&&!/(^|\\.)zerosoft\\.ai$/.test(r))o.r=r.slice(0,100);' +
  `${JSON.stringify(UTM)}.forEach(function(k){var v=p.get("utm_"+k);if(v)o[k]=v.slice(0,${MAX_VALUE})});` +
  `var c=${JSON.stringify(CLICK_IDS)}.filter(function(k){return p.has(k)})[0];if(c)o.c=c;` +
  `var f=p.get("ref");if(f)o.ref=f.slice(0,${MAX_VALUE});` +
  `o.l=l.pathname.slice(0,${MAX_PATH});o.t=Math.floor(Date.now()/1000);window.__zsSrc=o;` +
  `if(/(?:^|;\\s*)${CONSENT_COOKIE}=yes(?:;|$)/.test(document.cookie)&&!/(?:^|;\\s*)${SOURCE_COOKIE}=/.test(document.cookie))` +
  `document.cookie="${SOURCE_COOKIE}="+encodeURIComponent(JSON.stringify(o))+";path=/;max-age=${SOURCE_MAX_AGE_S};samesite=lax"+(l.protocol==="https:"?";secure":"")` +
  '})()}catch(e){}';

/** Lo que guarda zs_src, ya validado. */
export interface SignupSource {
  referrer: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmTerm: string;
  utmContent: string;
  clickId: string;
  ref: string;
  landing: string;
  firstSeenAt: number | null;
}

const text = (v: unknown, max = MAX_VALUE) =>
  typeof v === 'string'
    ? v
        .replace(/[\u0000-\u001f\u007f]/g, '')
        .trim()
        .slice(0, max)
    : '';

/** Lee la cookie zs_src (lo que escribió el navegador: todo se valida y se recorta). null si no sirve. */
export function parseSourceCookie(raw: string | undefined | null): SignupSource | null {
  if (!raw || raw.length > 4000) return null;
  let o: Record<string, unknown>;
  try {
    const decoded = raw.includes('%') ? decodeURIComponent(raw) : raw;
    const v = JSON.parse(decoded) as unknown;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    o = v as Record<string, unknown>;
  } catch {
    return null;
  }
  const referrer = text(o.r).toLowerCase();
  const landing = text(o.l, MAX_PATH);
  const clickId = (CLICK_IDS as readonly string[]).includes(String(o.c)) ? String(o.c) : '';
  const t = Number(o.t);
  const src: SignupSource = {
    referrer: /^[a-z0-9.-]+$/.test(referrer) ? referrer : '',
    utmSource: text(o.source),
    utmMedium: text(o.medium),
    utmCampaign: text(o.campaign),
    utmTerm: text(o.term),
    utmContent: text(o.content),
    clickId,
    ref: text(o.ref),
    landing: landing.startsWith('/') ? landing : '',
    firstSeenAt: Number.isFinite(t) && t > 1_500_000_000 && t < 4_000_000_000 ? Math.floor(t) : null,
  };
  return src;
}

/**
 * Guarda el origen de una cuenta nueva, una sola vez (lo primero que llegó queda). Devuelve si lo guardó. Server-only:
 * la base se importa al usarla.
 */
export async function recordSignupSource(userId: string, raw: string | undefined | null, now = Date.now()): Promise<boolean> {
  const src = parseSourceCookie(raw);
  if (!src || !userId) return false;
  const { getDb } = await import('./db');
  const db = getDb();
  const user = (await db.prepare('SELECT created_at FROM users WHERE id = ?').get(userId)) as { created_at: string | null } | undefined;
  if (!user) return false;
  const created = user.created_at ? Date.parse(user.created_at.includes('T') ? user.created_at : `${user.created_at.replace(' ', 'T')}Z`) : NaN;
  if (!Number.isFinite(created) || now - created > SIGNUP_WINDOW_MS) return false;
  const res = await db
    .prepare(
      `INSERT OR IGNORE INTO user_signup_source (user_id, referrer, utm_source, utm_medium, utm_campaign, utm_term, utm_content, click_id, ref, landing, first_seen_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(userId, src.referrer, src.utmSource, src.utmMedium, src.utmCampaign, src.utmTerm, src.utmContent, src.clickId, src.ref, src.landing, src.firstSeenAt, new Date(now).toISOString());
  return res.changes === 1;
}

/** Del lado del navegador, al aceptar en el banner: deja zs_src con lo que anotó el script (si no estaba). */
export function writeSourceCookieFromPage(): void {
  if (typeof document === 'undefined') return;
  if (new RegExp(`(?:^|;\\s*)${SOURCE_COOKIE}=`).test(document.cookie)) return;
  const o = (window as unknown as { __zsSrc?: unknown }).__zsSrc;
  if (!o || typeof o !== 'object') return;
  const secure = location.protocol === 'https:' ? ';secure' : '';
  document.cookie = `${SOURCE_COOKIE}=${encodeURIComponent(JSON.stringify(o))};path=/;max-age=${SOURCE_MAX_AGE_S};samesite=lax${secure}`;
}

/** La decisión del banner: 'yes', 'no' o null si todavía no contestó. */
export function readConsent(): 'yes' | 'no' | null {
  if (typeof document === 'undefined') return null;
  const m = new RegExp(`(?:^|;\\s*)${CONSENT_COOKIE}=(yes|no)(?:;|$)`).exec(document.cookie);
  return m ? (m[1] as 'yes' | 'no') : null;
}

export function saveConsent(value: 'yes' | 'no'): void {
  const secure = location.protocol === 'https:' ? ';secure' : '';
  document.cookie = `${CONSENT_COOKIE}=${value};path=/;max-age=${CONSENT_MAX_AGE_S};samesite=lax${secure}`;
  if (value === 'yes') writeSourceCookieFromPage();
  else document.cookie = `${SOURCE_COOKIE}=;path=/;max-age=0;samesite=lax`;
}
