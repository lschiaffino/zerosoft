// SPDX-License-Identifier: LicenseRef-Zerosoft-EE
// Copyright (c) 2026 Zerosoft. Licensed under the Zerosoft Enterprise License (ee/LICENSE).

import type { TeamRow } from '@/lib/db';
import { safeCallbackUrl } from '@/lib/hosts';
import { getCurrentUser, realUserId } from '@/lib/session';
import { clientIp, rateLimit } from '@/lib/rate-limit';
import { safeFetch } from '@/lib/safe-fetch';
import { getTeamById } from '@/lib/teams';
import { audit } from '@/lib/workspace-admin';
import {
  certInfo,
  connectionForEmail,
  deleteConnection,
  domainStatuses,
  getConnection,
  MAX_METADATA_BYTES,
  parseIdpMetadata,
  saveConnection,
  SamlConfigError,
  ssoDomains,
  validHttpsUrl,
  verifyDomain,
  type IdpMetadata,
  type SamlConnection,
} from './config';
import { baseUrl, cleanLocale, finishLogin, redeemLoginTicket, spUrls, startLogin, ssoRequiredForLogin } from './login';
import { handleSlo, readLogoutMessage, startLogout } from './logout';
import { spMetadataXml } from './protocol';
import { ensureSpKeys, getSpCert } from './sp-keys';

export { redeemLoginTicket, ssoRequiredForLogin };

/** Cookie con el nonce del navegador que empezó el login (la ve solo el ACS). */
export const NONCE_COOKIE = 'zs_saml_nonce';
/** Cookie con el ticket que canjea /auth/sso/done (la ve solo /api/auth). */
export const TICKET_COOKIE = 'zs_saml_ticket';

function secureCookies(): boolean {
  return (process.env.NEXTAUTH_URL ?? '').startsWith('https://');
}

function cookie(name: string, value: string, opts: { path: string; maxAge: number; crossSitePost?: boolean }): string {
  const secure = secureCookies();
  // El POST del IdP al ACS es de otro sitio: la cookie del nonce necesita SameSite=None (y Secure).
  // En http (dev, e2e) queda Lax: el IdP de prueba postea desde el mismo sitio.
  const sameSite = opts.crossSitePost && secure ? 'None' : 'Lax';
  return `${name}=${value}; Path=${opts.path}; Max-Age=${opts.maxAge}; HttpOnly; SameSite=${sameSite}${secure ? '; Secure' : ''}`;
}

export function readCookie(header: string | null | undefined, name: string): string | null {
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

function redirect(location: string, cookies: string[] = []): Response {
  const headers = new Headers({ location, 'cache-control': 'no-store' });
  for (const c of cookies) headers.append('set-cookie', c);
  return new Response(null, { status: 303, headers });
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

/** Inicio del login por SSO para un email: la URL a la que va el navegador, o null si no hay SSO. */
export async function discoverSso(email: string, locale: string, callbackUrl?: string | null): Promise<string | null> {
  const clean = email.trim().toLowerCase();
  if (!EMAIL_RE.test(clean) || clean.length > 320) return null;
  const found = await connectionForEmail(clean);
  if (!found || (await ssoDomains(found.team)).length === 0) return null;
  const q = new URLSearchParams({ email: clean, locale: cleanLocale(locale) });
  if (callbackUrl) q.set('callbackUrl', callbackUrl);
  return `/api/sso/saml/login?${q.toString()}`;
}

/**
 * `/api/sso/saml/<segments>`: login (GET), acs/<workspace> (POST), slo/<workspace> (GET y POST:
 * single logout del IdP), metadata/<workspace> (GET) y logout (POST, con la sesión: cierre de
 * sesión que avisa al IdP). Públicas salvo logout.
 */
export async function handleSamlRequest(req: Request, segments: string[]): Promise<Response> {
  const method = req.method.toUpperCase();
  const url = new URL(req.url);
  const base = baseUrl(url.origin);
  const [action, teamId, extra] = segments;
  if (extra !== undefined) return json({ error: 'not_found' }, 404);

  // ¿Este email entra por SSO? La pantalla de entrar lo pregunta antes de mandar un código.
  if (action === 'discover' && method === 'GET' && teamId === undefined) {
    const limited = await rateLimit(`saml-discover:${clientIp(req)}`, 30, 60);
    if (!limited.ok) return json({ error: 'rate_limited' }, 429);
    const loginUrl = await discoverSso(url.searchParams.get('email') ?? '', url.searchParams.get('locale') ?? 'en', safeCallbackUrl(url.searchParams.get('callbackUrl'), base));
    return json({ sso: Boolean(loginUrl), url: loginUrl });
  }

  if (action === 'login' && method === 'GET' && teamId === undefined) {
    const locale = cleanLocale(url.searchParams.get('locale'));
    const limited = await rateLimit(`saml-login:${clientIp(req)}`, 30, 60);
    if (!limited.ok) return redirect(`/${locale}/auth/sso?error=rate_limited`);
    const returnTo = safeCallbackUrl(url.searchParams.get('callbackUrl'), base);
    const email = url.searchParams.get('email');
    const started = await startLogin({
      email: email && EMAIL_RE.test(email.trim()) ? email.trim().toLowerCase() : null,
      teamId: email ? null : url.searchParams.get('team'),
      returnTo,
      locale,
      base,
    }).catch((err) => {
      console.error('[saml] start', err instanceof Error ? err.message : err);
      return null;
    });
    if (!started) return redirect(`/${locale}/auth/sso?error=sso_unavailable`);
    const acsPath = new URL(spUrls(started.teamId, base).acsUrl).pathname;
    return redirect(started.url, [cookie(NONCE_COOKIE, started.nonce, { path: acsPath, maxAge: 600, crossSitePost: true })]);
  }

  if (action === 'acs' && teamId && method === 'POST') {
    const limited = await rateLimit(`saml-acs:${clientIp(req)}`, 60, 60);
    if (!limited.ok) return redirect('/en/auth/sso?error=rate_limited');
    if (Number(req.headers.get('content-length') ?? 0) > 600_000) return redirect('/en/auth/sso?error=sso_failed');
    const form = await req.formData().catch(() => null);
    const samlResponse = form?.get('SAMLResponse');
    const nonce = readCookie(req.headers.get('cookie'), NONCE_COOKIE);
    const res = await finishLogin(teamId, typeof samlResponse === 'string' ? samlResponse : null, nonce, base).catch((err) => {
      console.error('[saml] acs', err instanceof Error ? err.message : err);
      return { kind: 'rejected' as const, reason: 'error', code: 'sso_failed' as const, locale: 'en' };
    });
    const acsPath = url.pathname;
    const clearNonce = `${NONCE_COOKIE}=; Path=${acsPath}; Max-Age=0; HttpOnly; SameSite=Lax${secureCookies() ? '; Secure' : ''}`;
    if (res.kind === 'restart') return redirect(`/api/sso/saml/login?team=${encodeURIComponent(res.teamId)}`);
    if (res.kind === 'rejected') return redirect(`/${res.locale}/auth/sso?error=${res.code}`, [clearNonce]);
    const q = res.returnTo ? `?callbackUrl=${encodeURIComponent(res.returnTo)}` : '';
    return redirect(`/${res.locale}/auth/sso/done${q}`, [clearNonce, cookie(TICKET_COOKIE, res.ticket, { path: '/api/auth', maxAge: 120 })]);
  }

  if (action === 'metadata' && teamId && method === 'GET') {
    const team = await getTeamById(teamId);
    if (!team) return json({ error: 'not_found' }, 404);
    const sp = spUrls(team.id, base);
    // El certificado de firma del SP (público): Okta lo pide como archivo para verificar el SLO.
    const cert = await getSpCert(team.id);
    if (url.searchParams.get('cert') === '1') {
      if (!cert) return json({ error: 'not_found' }, 404);
      return new Response(cert, {
        status: 200,
        headers: { 'content-type': 'application/x-pem-file', 'cache-control': 'no-store', 'content-disposition': 'attachment; filename="zerosoft-saml-signing.pem"' },
      });
    }
    const headers: Record<string, string> = { 'content-type': 'application/samlmetadata+xml; charset=utf-8', 'cache-control': 'no-store' };
    if (url.searchParams.get('download') === '1') headers['content-disposition'] = 'attachment; filename="zerosoft-saml-metadata.xml"';
    return new Response(spMetadataXml(sp, cert), { status: 200, headers });
  }

  // Single logout que manda el IdP: LogoutRequest (cierra sesiones) o LogoutResponse (a uno nuestro).
  if (action === 'slo' && teamId && (method === 'GET' || method === 'POST')) {
    const limited = await rateLimit(`saml-slo:${clientIp(req)}`, 60, 60);
    if (!limited.ok) return json({ error: 'rate_limited' }, 429);
    const msg = await readLogoutMessage(req);
    if (!msg) return json({ error: 'invalid_request' }, 400);
    const res = await handleSlo(teamId, msg, base).catch((err) => {
      console.error('[saml] slo', err instanceof Error ? err.message : err);
      return { kind: 'rejected' as const, reason: 'error' };
    });
    if (res.kind === 'redirect') return redirect(res.location);
    if (res.kind === 'done') return json({ ok: true });
    console.warn('[saml] slo rejected', res.reason);
    return json({ error: 'invalid_request' }, 400);
  }

  // Cerrar sesión desde zerosoft: si la sesión entró por SAML con SLO, la cierra y da la URL del IdP.
  if (action === 'logout' && teamId === undefined && method === 'POST') {
    const user = await getCurrentUser().catch(() => null);
    if (!user) return json({ url: null });
    const locale = cleanLocale(url.searchParams.get('locale'));
    const idpUrl = await startLogout(user.sid ?? null, realUserId(user), base, locale).catch((err) => {
      console.error('[saml] logout', err instanceof Error ? err.message : err);
      return null;
    });
    return json({ url: idpUrl });
  }

  return json({ error: 'not_found' }, 404);
}

// ---------- Ajustes › Workspace › SSO SAML ----------

export interface SamlSettingsCtx {
  team: TeamRow;
  actorId: string;
}

function connectionDto(conn: SamlConnection | null) {
  if (!conn) return null;
  return {
    idpEntityId: conn.idpEntityId,
    idpSsoUrl: conn.idpSsoUrl,
    idpSloUrl: conn.idpSloUrl,
    metadataUrl: conn.metadataUrl,
    certs: conn.idpCerts.map((c) => certInfo(c)).filter(Boolean),
    enabled: conn.enabled,
    enforce: conn.enforce,
    updatedAt: conn.updatedAt,
  };
}

function summary(conn: SamlConnection | null) {
  if (!conn) return null;
  return {
    idpEntityId: conn.idpEntityId,
    idpSsoUrl: conn.idpSsoUrl,
    idpSloUrl: conn.idpSloUrl,
    certs: conn.idpCerts.map((c) => certInfo(c)?.fingerprint ?? ''),
    enabled: conn.enabled,
    enforce: conn.enforce,
  };
}

async function settingsBody(team: TeamRow, base: string) {
  const fresh = (await getTeamById(team.id)) ?? team;
  const sp = spUrls(team.id, base);
  // La clave de firma del SP nace la primera vez que un admin abre el panel (va en la metadata).
  const keys = await ensureSpKeys(team.id);
  return {
    licensed: true,
    sp: {
      entityId: sp.entityId,
      acsUrl: sp.acsUrl,
      sloUrl: sp.sloUrl,
      metadataUrl: sp.metadataUrl,
      loginUrl: sp.loginUrl,
      certUrl: `${sp.metadataUrl}?cert=1`,
      cert: certInfo(keys.certPem),
    },
    connection: connectionDto(await getConnection(team.id)),
    domains: await domainStatuses(fresh),
  };
}

async function fetchMetadata(raw: string): Promise<string> {
  const url = validHttpsUrl(raw);
  if (!url) throw new SamlConfigError('invalid_metadata_url');
  let res: Response;
  try {
    res = await safeFetch(url, { headers: { accept: 'application/samlmetadata+xml, application/xml, text/xml' } }, 10_000, { maxRedirects: 3, pinDns: true });
  } catch {
    throw new SamlConfigError('metadata_unreachable');
  }
  if (!res.ok) throw new SamlConfigError('metadata_unreachable');
  const reader = res.body?.getReader();
  if (!reader) throw new SamlConfigError('metadata_unreachable');
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_METADATA_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new SamlConfigError('too_large');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

interface PutBody {
  metadataUrl?: unknown;
  metadataXml?: unknown;
  idpEntityId?: unknown;
  idpSsoUrl?: unknown;
  idpSloUrl?: unknown;
  idpCert?: unknown;
  enabled?: unknown;
  enforce?: unknown;
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export async function handleSamlSettings(req: Request, ctx: SamlSettingsCtx): Promise<Response> {
  const method = req.method.toUpperCase();
  const base = baseUrl(new URL(req.url).origin);
  const { team, actorId } = ctx;
  if (method === 'GET') return json(await settingsBody(team, base));

  const limit = await rateLimit(`saml-settings:${team.id}`, 60, 3600);
  if (!limit.ok) return json({ error: 'rate_limited' }, 429);

  try {
    if (method === 'PUT') {
      const body = ((await req.json().catch(() => null)) ?? {}) as PutBody;
      const before = await getConnection(team.id);
      let md: IdpMetadata | null = null;
      const metadataUrl = str(body.metadataUrl);
      const metadataXml = str(body.metadataXml);
      if (metadataXml) md = parseIdpMetadata(metadataXml);
      else if (metadataUrl) md = parseIdpMetadata(await fetchMetadata(metadataUrl));
      const manualCert = str(body.idpCert);
      const entityId = md?.entityId ?? (str(body.idpEntityId) || before?.idpEntityId || '');
      const ssoUrl = md?.ssoUrl ?? (str(body.idpSsoUrl) || before?.idpSsoUrl || '');
      const certs = md?.certs ?? (manualCert ? [manualCert] : (before?.idpCerts ?? []));
      // SLO: lo que se escribe a mano manda (vacío lo saca); si no, el de la metadata o el que había.
      const sloUrl = typeof body.idpSloUrl === 'string' ? str(body.idpSloUrl) || null : (md?.sloUrl ?? before?.idpSloUrl ?? null);
      const enabled = body.enabled === undefined ? (before?.enabled ?? false) : body.enabled === true;
      const enforce = body.enforce === undefined ? (before?.enforce ?? false) : body.enforce === true;
      if (enforce && !enabled) throw new SamlConfigError('enforce_needs_enabled');
      if (enabled && (await ssoDomains(team)).length === 0) throw new SamlConfigError('no_verified_domain');
      const after = await saveConnection(
        team,
        { idpEntityId: entityId, idpSsoUrl: ssoUrl, idpSloUrl: sloUrl, idpCerts: certs, metadataUrl: md && metadataUrl ? validHttpsUrl(metadataUrl) : md ? null : (before?.metadataUrl ?? null), enabled, enforce },
        actorId,
      );
      await audit({ teamId: team.id, actorId, targetLabel: after.idpEntityId, action: 'saml.config', before: summary(before) ?? {}, after: summary(after) ?? {} });
      return json(await settingsBody(team, base));
    }
    if (method === 'POST') {
      const body = ((await req.json().catch(() => null)) ?? {}) as { domain?: unknown };
      const domain = str(body.domain).toLowerCase();
      if (!domain) return json({ error: 'invalid_domain' }, 400);
      const { previousTeamId } = await verifyDomain(team, domain, actorId);
      await audit({ teamId: team.id, actorId, targetLabel: domain, action: 'saml.domain.verify', after: { domain } });
      if (previousTeamId) {
        await audit({ teamId: previousTeamId, actorId, targetLabel: domain, action: 'saml.domain.lost', after: { domain } });
      }
      return json(await settingsBody(team, base));
    }
    if (method === 'DELETE') {
      const before = await getConnection(team.id);
      if (!(await deleteConnection(team.id))) return json({ error: 'not_found' }, 404);
      await audit({ teamId: team.id, actorId, targetLabel: before?.idpEntityId ?? '', action: 'saml.config', before: summary(before) ?? {}, after: { deleted: true } });
      return json(await settingsBody(team, base));
    }
  } catch (err) {
    if (err instanceof SamlConfigError) return json({ error: err.code }, 400);
    throw err;
  }
  return json({ error: 'method_not_allowed' }, 405);
}
