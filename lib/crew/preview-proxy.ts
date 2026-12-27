/**
 * Crew: el proxy de la vista previa privada. Server-only. Atiende todo lo que llega al host de la vista previa
 * (lib/crew/preview-host.ts; next.config.mjs lo reescribe a /api/crew/preview-proxy/<path>).
 *
 * - /__zs_preview/enter?t=<pase>: cambia el pase de un minuto por la cookie de la vista previa y manda a /.
 * - Lo demás: con la cookie válida y acceso (lib/crew/preview-auth.ts), pasa el pedido al portero de la VM
 *   (lib/crew/preview-gate.ts) con la clave de esa VM. Sin cookie, 401; con una cookie de otra persona o de un
 *   workspace que ya no puede ver, 403. La dirección de la VM nunca llega al navegador.
 *
 * Aislamiento:
 * - Al dev server no le llega ninguna cookie nuestra: solo las suyas, que el navegador guarda con el prefijo zsp_
 *   (sin Domain, así no alcanzan a otro host) y que acá se devuelven sin el prefijo.
 * - Toda respuesta lleva una CSP con sandbox (origen opaco si el host es del mismo sitio que la app: ni
 *   document.cookie ni storage) y frame-ancestors de la app, y `private, no-store` (nada queda en un caché compartido).
 * - Los headers internos (x-zs-*, x-forwarded-*, x-vercel-*, la IP) no salen hacia la VM.
 *
 * Límite: por instancia y en memoria (nada se escribe en la base por pedido): 3000 pedidos por minuto por persona
 * (un dev server de Vite pide un archivo por módulo) y 120 por minuto por IP sin cookie.
 */
import type { NextRequest } from 'next/server';
import en from '@/messages/en/crew.json';
import es from '@/messages/es/crew.json';
import pt from '@/messages/pt/crew.json';
import { requestLocale } from '../request-locale';
import { consumePass, cookieToken, COOKIE_TTL_SEC, previewAccess, verifyClaims, type PreviewClaims, type PreviewTarget } from './preview-auth';
import { previewHostConfig, previewHostMatch, previewSameSite, previewSandbox } from './preview-host';
import { crewFake, fakePreviewPort, keepPreviewVm, previewUpstream } from './runner';

export const PROXY_PREFIX = '/api/crew/preview-proxy';
export const ENTER_PATH = '/__zs_preview/enter';
/** Prefijo de las cookies del dev server en el navegador. */
export const APP_COOKIE_PREFIX = 'zsp_';

const COPY = { en: en.previewProxy, es: es.previewProxy, pt: pt.previewProxy } as const;
type Copy = (typeof COPY)['en'];

// ---------- Límite en memoria ----------

const buckets = new Map<string, { start: number; n: number }>();

export function previewLimited(key: string, max: number, now = Date.now()): boolean {
  if (process.env.RATE_LIMIT_DISABLED === 'true') return false;
  const b = buckets.get(key);
  if (!b || now - b.start >= 60_000) {
    buckets.set(key, { start: now, n: 1 });
    if (buckets.size > 5000) buckets.delete(buckets.keys().next().value as string);
    return false;
  }
  b.n += 1;
  return b.n > max;
}

// ---------- Cookies ----------

/** La cookie de la vista previa: __Host- con https (nadie de un subdominio la puede pisar); sin prefijo en localhost. */
export function authCookieName(secure: boolean): string {
  return secure ? '__Host-crewpv' : 'crewpv';
}

export function parseCookies(header: string | null): Array<[string, string]> {
  if (!header) return [];
  return header
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const i = p.indexOf('=');
      return i < 0 ? ([p, ''] as [string, string]) : ([p.slice(0, i), p.slice(i + 1)] as [string, string]);
    });
}

/** Lo que va al dev server: solo sus cookies (las zsp_), sin el prefijo. Ninguna de zerosoft. */
export function upstreamCookie(header: string | null): string {
  return parseCookies(header)
    .filter(([k]) => k.startsWith(APP_COOKIE_PREFIX) && k.length > APP_COOKIE_PREFIX.length)
    .map(([k, v]) => `${k.slice(APP_COOKIE_PREFIX.length)}=${v}`)
    .join('; ');
}

/**
 * Atributos de toda cookie de este host: la vista previa vive en un iframe de otro sitio (o con origen opaco), así que
 * van SameSite=None y Partitioned (por sitio de la app), con Secure (localhost cuenta como seguro en dev y e2e).
 */
const COOKIE_ATTRS = ['Secure', 'SameSite=None', 'Partitioned'];

/** Un Set-Cookie del dev server, para el navegador: con prefijo zsp_ y sin Domain (solo este host). */
export function rewriteSetCookie(raw: string): string | null {
  const parts = raw.split(';').map((p) => p.trim());
  const first = parts.shift() ?? '';
  const eq = first.indexOf('=');
  if (eq <= 0) return null;
  const name = first.slice(0, eq).trim();
  if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name)) return null;
  const keep = parts.filter((a) => /^(path|expires|max-age|httponly)\b/i.test(a));
  const attrs = [...keep, ...COOKIE_ATTRS];
  return [`${APP_COOKIE_PREFIX}${name}=${first.slice(eq + 1)}`, ...attrs].join('; ');
}

// ---------- Headers ----------

const DROP_REQUEST = new Set([
  'host',
  'cookie',
  'connection',
  'keep-alive',
  'proxy-connection',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'forwarded',
  'referer',
  'x-real-ip',
  'true-client-ip',
  'content-length',
]);

/** Headers hacia la VM: los del navegador menos cookies, hop-by-hop, IP, referer y todo header interno. */
export function upstreamHeaders(incoming: Headers, gateKeyValue: string): Headers {
  const out = new Headers();
  incoming.forEach((value, key) => {
    const k = key.toLowerCase();
    if (DROP_REQUEST.has(k)) return;
    if (/^(x-zs-|x-forwarded-|x-vercel-|x-middleware-|x-invoke-|x-matched-path|next-intl|cf-|sec-websocket-)/.test(k)) return;
    out.set(k, value);
  });
  const cookie = upstreamCookie(incoming.get('cookie'));
  if (cookie) out.set('cookie', cookie);
  // Solo codificaciones que fetch sabe abrir (la respuesta sale sin content-encoding).
  out.set('accept-encoding', 'gzip, deflate, br');
  out.set('x-zs-gate', gateKeyValue);
  return out;
}

const DROP_RESPONSE = new Set([
  'connection',
  'keep-alive',
  'transfer-encoding',
  'content-encoding',
  'content-length',
  'set-cookie',
  'x-frame-options',
  'alt-svc',
  'strict-transport-security',
  'x-zs-gate',
  'cache-control',
  'clear-site-data',
]);

export function previewCsp(sameSite: boolean, appOrigin: string): string {
  return `sandbox ${previewSandbox(sameSite)}; frame-ancestors ${appOrigin || "'none'"}`;
}

function appOrigin(): string {
  try {
    return new URL(process.env.NEXTAUTH_URL ?? '').origin;
  } catch {
    return '';
  }
}

function sameSiteNow(): boolean {
  try {
    return previewSameSite(new URL(process.env.NEXTAUTH_URL ?? '').host);
  } catch {
    return true;
  }
}

/** Los headers propios de toda respuesta del host de la vista previa. */
function baseHeaders(): Headers {
  const h = new Headers();
  h.set('content-security-policy', previewCsp(sameSiteNow(), appOrigin()));
  h.set('cache-control', 'private, no-store');
  h.set('referrer-policy', 'no-referrer');
  h.set('x-robots-tag', 'noindex, nofollow');
  h.set('x-content-type-options', 'nosniff');
  return h;
}

/** Location del dev server: a la VM o a localhost pasa a ser un camino de este host. */
export function rewriteLocation(loc: string, upstreamOrigin: string): string {
  try {
    const u = new URL(loc, upstreamOrigin);
    const local = u.origin === new URL(upstreamOrigin).origin || /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])$/.test(u.hostname);
    return local ? `${u.pathname}${u.search}${u.hash}` : loc;
  } catch {
    return '/';
  }
}

// ---------- Páginas propias ----------

function copyFor(req: Request): Copy {
  const loc = requestLocale(null, req.headers.get('accept-language')) as keyof typeof COPY;
  return COPY[loc] ?? COPY.en;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(status: number, title: string, body: string, extra?: Headers): Response {
  const h = baseHeaders();
  extra?.forEach((v, k) => h.append(k, v));
  h.set('content-type', 'text/html; charset=utf-8');
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><style>body{font:15px/1.5 system-ui,sans-serif;margin:0;padding:24px;color:#222;background:#fff}@media (prefers-color-scheme:dark){body{color:#ddd;background:#111}}h1{font-size:17px;margin:0 0 8px}p{margin:0;max-width:60ch}</style></head><body><h1>${escapeHtml(title)}</h1><p>${escapeHtml(body)}</p></body></html>`;
  return new Response(html, { status, headers: h });
}

function fail(req: Request, status: 401 | 403 | 404 | 429 | 502 | 503): Response {
  const c = copyFor(req);
  const key = ({ 401: 'unauthorized', 403: 'forbidden', 404: 'off', 429: 'limited', 502: 'down', 503: 'notConfigured' } as const)[status];
  const h = new Headers();
  if (status === 429) h.set('retry-after', '60');
  return page(status, c.title, c[key], h);
}

function fakePage(port: number): Response {
  const h = baseHeaders();
  h.set('content-type', 'text/html; charset=utf-8');
  const html = `<!doctype html><meta charset="utf-8"><title>Preview</title><body style="font:16px system-ui;margin:24px"><h1>Preview on port ${port}</h1><p>Test runner</p></body>`;
  return new Response(html, { status: 200, headers: h });
}

// ---------- El pedido ----------

function clientIp(req: Request): string {
  return (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown';
}

function isSecure(req: Request): boolean {
  const cfg = previewHostConfig();
  if (cfg) return cfg.protocol === 'https:';
  return new URL(req.url).protocol === 'https:';
}

/** El camino que pidió el navegador (sin el prefijo de la reescritura), con la query. */
export function originalPath(url: string): string {
  const u = new URL(url);
  let p = u.pathname;
  if (p === PROXY_PREFIX || p.startsWith(`${PROXY_PREFIX}/`)) p = p.slice(PROXY_PREFIX.length) || '/';
  return `${p}${u.search}`;
}

type Authed = { claims: PreviewClaims; target: PreviewTarget };

async function authorize(req: Request, hostWs: string): Promise<Authed | Response> {
  const secure = isSecure(req);
  const raw = parseCookies(req.headers.get('cookie')).find(([k]) => k === authCookieName(secure))?.[1];
  const claims = verifyClaims(raw, 'cookie');
  if (!claims) {
    if (previewLimited(`ip:${clientIp(req)}`, 120)) return fail(req, 429);
    return fail(req, 401);
  }
  if (hostWs && hostWs !== claims.w) return fail(req, 403);
  const access = await previewAccess(claims);
  if (!access.ok) return fail(req, 403);
  if (previewLimited(`p:${claims.p}`, 3000)) return fail(req, 429);
  return { claims, target: access.target };
}

async function enter(req: Request, hostWs: string): Promise<Response> {
  if (previewLimited(`ip:${clientIp(req)}`, 120)) return fail(req, 429);
  const t = new URL(req.url).searchParams.get('t');
  const claims = verifyClaims(t, 'enter');
  if (!claims) return fail(req, 401);
  if (hostWs && hostWs !== claims.w) return fail(req, 403);
  const access = await previewAccess(claims);
  if (!access.ok) return fail(req, 403);
  if (!consumePass(claims)) return fail(req, 401);
  const h = baseHeaders();
  h.append('set-cookie', `${authCookieName(isSecure(req))}=${cookieToken(claims)}; Max-Age=${COOKIE_TTL_SEC}; Path=/; HttpOnly; ${COOKIE_ATTRS.join('; ')}`);
  h.set('location', '/');
  return new Response(null, { status: 303, headers: h });
}

/** Atiende un pedido al host de la vista previa. */
export async function handlePreviewRequest(req: NextRequest | Request): Promise<Response> {
  const match = previewHostMatch(req.headers.get('host'));
  if (!match) return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
  const path = originalPath(req.url);
  if (path === ENTER_PATH || path.startsWith(`${ENTER_PATH}?`)) {
    if (req.method !== 'GET') return fail(req, 404);
    return enter(req, match.workspaceId);
  }
  const auth = await authorize(req, match.workspaceId);
  if (auth instanceof Response) return auth;
  const { sandboxName } = auth.target;
  if (crewFake() || sandboxName.startsWith('fake-')) {
    const port = fakePreviewPort(sandboxName);
    if (!port) return fail(req, 404);
    return path === '/' || path.startsWith('/?') ? fakePage(port) : fail(req, 404);
  }
  if ((req.headers.get('upgrade') ?? '').toLowerCase() === 'websocket') return proxyWebSocket(req, path, sandboxName);
  return proxyHttp(req, path, sandboxName);
}

async function proxyHttp(req: Request, path: string, sandboxName: string): Promise<Response> {
  const idempotent = req.method === 'GET' || req.method === 'HEAD';
  const body = idempotent ? undefined : await req.arrayBuffer();
  let upstream = await previewUpstream(sandboxName);
  if (!upstream) return fail(req, 404);
  keepPreviewVm(sandboxName);
  const send = (u: { domain: string; key: string }) =>
    fetch(`${u.domain}${path}`, {
      method: req.method,
      headers: upstreamHeaders(req.headers, u.key),
      body,
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(60_000),
    });
  let res: Response | null = null;
  try {
    res = await send(upstream);
  } catch {
    res = null;
  }
  // Sin respuesta del portero (la VM se detuvo y volvió): levantarlo y probar una vez más.
  if (!res || (res.status >= 500 && !res.headers.get('x-zs-gate'))) {
    upstream = await previewUpstream(sandboxName, { revive: true });
    if (!upstream) return fail(req, 404);
    try {
      res = await send(upstream);
    } catch {
      return fail(req, 502);
    }
    if (res.status >= 500 && !res.headers.get('x-zs-gate')) return fail(req, 502);
  }
  if (res.headers.get('x-zs-gate') === 'down') return fail(req, 502);
  const h = baseHeaders();
  res.headers.forEach((value, key) => {
    const k = key.toLowerCase();
    if (DROP_RESPONSE.has(k) || k === 'content-security-policy') return;
    if (k === 'location') return h.set('location', rewriteLocation(value, upstream!.domain));
    h.append(k, value);
  });
  // La CSP del dev server, si manda una, se suma a la nuestra (se cumplen las dos).
  const theirCsp = res.headers.get('content-security-policy');
  if (theirCsp) h.append('content-security-policy', theirCsp);
  for (const c of res.headers.getSetCookie()) {
    const v = rewriteSetCookie(c);
    if (v) h.append('set-cookie', v);
  }
  const empty = req.method === 'HEAD' || [101, 204, 205, 304].includes(res.status);
  return new Response(empty ? null : res.body, { status: res.status, statusText: res.statusText, headers: h });
}

type WsLike = {
  readyState: number;
  protocol?: string;
  send: (data: unknown, opts?: { binary?: boolean }) => void;
  close: (code?: number, reason?: string) => void;
  on: (ev: string, fn: (...args: never[]) => void) => unknown;
  once: (ev: string, fn: (...args: never[]) => void) => unknown;
};

/** WebSocket (el HMR del dev server): con upgradeWebSocket de Vercel Functions, puenteado al portero de la VM. */
async function proxyWebSocket(req: Request, path: string, sandboxName: string): Promise<Response> {
  const upstream = (await previewUpstream(sandboxName)) ?? null;
  if (!upstream) return fail(req, 404);
  const protocols = (req.headers.get('sec-websocket-protocol') ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const headers: Record<string, string> = {};
  upstreamHeaders(req.headers, upstream.key).forEach((v, k) => {
    if (k !== 'origin') headers[k] = v;
  });
  headers.origin = 'http://localhost';
  let upgradeWebSocket: (typeof import('@vercel/functions'))['upgradeWebSocket'];
  try {
    ({ upgradeWebSocket } = await import('@vercel/functions'));
    keepPreviewVm(sandboxName);
    return await upgradeWebSocket(async (rawClient) => {
      const client = rawClient as unknown as WsLike;
      const { WebSocket } = await import('ws');
      const url = `${upstream.domain.replace(/^http/, 'ws')}${path}`;
      const up = new WebSocket(url, protocols, { headers });
      const OPEN = 1;
      const pending: Array<[unknown, boolean]> = [];
      up.on('open', () => {
        for (const [d, b] of pending.splice(0)) up.send(d as Buffer, { binary: b });
      });
      up.on('message', (data: Buffer, isBinary: boolean) => {
        if (client.readyState === OPEN) client.send(isBinary ? data : data.toString(), { binary: isBinary });
      });
      client.on('message', ((data: Buffer, isBinary: boolean) => {
        if (up.readyState === OPEN) up.send(data, { binary: isBinary });
        else if (pending.length < 100) pending.push([data, isBinary]);
      }) as never);
      await new Promise<void>((resolve) => {
        const done = () => {
          try {
            up.close();
          } catch {
            // ya cerrado
          }
          try {
            client.close();
          } catch {
            // ya cerrado
          }
          resolve();
        };
        up.once('close', done);
        up.once('error', done);
        client.once('close', done);
        client.once('error', done);
      });
    });
  } catch {
    // Fuera de Vercel (next dev, self-host sin soporte): sin WebSocket; la página se recarga a mano.
    return fail(req, 502);
  }
}
