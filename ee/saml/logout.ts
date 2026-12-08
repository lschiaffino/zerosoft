// SPDX-License-Identifier: LicenseRef-Zerosoft-EE
// Copyright (c) 2026 Zerosoft. Licensed under the Zerosoft Enterprise License (ee/LICENSE).

import { randomBytes } from 'crypto';
import { inflateRawSync } from 'zlib';
import type { Profile } from '@node-saml/node-saml';
import { getSessionRow, recordSecurityEvent, revokeSession } from '@/lib/account-security';
import { getDb, normalizeEmail } from '@/lib/db';
import { getTeamById } from '@/lib/teams';
import { getConnection, parseUntrustedXml, SamlConfigError, type SamlConnection } from './config';
import { spUrls } from './login';
import { ALLOWED_DIGEST_ALGORITHMS, ALLOWED_SIGNATURE_ALGORITHMS, SAML_CLOCK_SKEW_MS, samlClient, SamlRejected } from './protocol';
import { dbCacheProvider, getRequest, newRequestId, sha256, SAML_REQUEST_TTL_MS } from './store';
import { ensureSpKeys } from './sp-keys';

/**
 * Single logout SAML 2.0 (perfil SLO, bindings HTTP-Redirect y HTTP-POST de entrada, HTTP-Redirect
 * de salida, siempre firmado con la clave del SP del workspace).
 *
 * SP-initiated: al cerrar sesión en zerosoft, si la sesión entró por el SAML de un workspace con URL
 * de SLO del IdP, startLogout cierra la sesión del servidor y devuelve la URL del IdP con un
 * LogoutRequest firmado (NameID y SessionIndex del login). El IdP contesta con un LogoutResponse
 * en /slo/<workspace>, que solo lleva a la pantalla de entrar.
 *
 * IdP-initiated: un LogoutRequest del IdP en /slo/<workspace> cierra las sesiones SAML de esa persona
 * en ese workspace (las de ese SessionIndex si viene) y se contesta con un LogoutResponse firmado.
 * Tiene que venir firmado por el IdP del workspace (Redirect: SigAlg y Signature en la query; POST:
 * firma enveloped en la raíz), con algoritmos fuertes, Issuer del IdP, Destination nuestro si viene,
 * IssueInstant reciente, y un ID que no se haya visto (anti-replay). Lo demás se rechaza sin tocar
 * ninguna sesión. Solo cierra sesiones que entraron por el SAML de ese mismo workspace.
 */

const MAX_MESSAGE_BYTES = 128 * 1024;
const PROTOCOL_NS = 'urn:oasis:names:tc:SAML:2.0:protocol';
const DS_NS = 'http://www.w3.org/2000/09/xmldsig#';
const UNSPECIFIED = 'urn:oasis:names:tc:SAML:1.1:nameid-format:unspecified';
/** Un LogoutRequest más viejo que esto no se acepta (el IdP lo manda al momento). */
export const SAML_LOGOUT_MAX_AGE_MS = 5 * 60_000;

type Binding = 'redirect' | 'post';

export interface LogoutMessage {
  kind: 'request' | 'response';
  binding: Binding;
  /** base64 tal como llegó. */
  message: string;
  /** Query original (Redirect): la firma cubre esos bytes exactos. */
  rawQuery: string;
  sigAlg: string | null;
  signature: string | null;
  relayState: string | null;
}

interface Parsed {
  id: string;
  issueInstant: string | null;
  destination: string | null;
  inResponseTo: string | null;
  rootSigned: boolean;
}

function sameUrl(a: string, b: string): boolean {
  try {
    return new URL(a).href === new URL(b).href;
  } catch {
    return false;
  }
}

function decode(msg: LogoutMessage): string {
  const clean = msg.message.replace(/\s+/g, '');
  if (!clean || clean.length > (MAX_MESSAGE_BYTES * 4) / 3 + 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) throw new SamlRejected('malformed_message');
  const raw = Buffer.from(clean, 'base64');
  if (msg.binding === 'post') return raw.toString('utf8');
  // Redirect: DEFLATE, con tope de salida (contra bombas de compresión).
  try {
    return inflateRawSync(raw, { maxOutputLength: MAX_MESSAGE_BYTES }).toString('utf8');
  } catch {
    throw new SamlRejected('malformed_message');
  }
}

/** Chequeos sobre el XML crudo, antes de node-saml: forma, algoritmos y que venga firmado. */
export function preflightLogout(msg: LogoutMessage): Parsed {
  let doc: Document;
  try {
    doc = parseUntrustedXml(decode(msg), MAX_MESSAGE_BYTES);
  } catch (err) {
    if (err instanceof SamlRejected) throw err;
    throw new SamlRejected(err instanceof SamlConfigError ? `xml_${err.code}` : 'invalid_xml');
  }
  const root = doc.documentElement;
  const expected = msg.kind === 'request' ? 'LogoutRequest' : 'LogoutResponse';
  if (root.namespaceURI !== PROTOCOL_NS || root.localName !== expected) throw new SamlRejected('wrong_message');
  const all = (ns: string, local: string) => Array.from(doc.getElementsByTagNameNS(ns, local) as unknown as ArrayLike<Element>);
  for (const m of all(DS_NS, 'SignatureMethod')) {
    if (!ALLOWED_SIGNATURE_ALGORITHMS.has(m.getAttribute('Algorithm') ?? '')) throw new SamlRejected('weak_signature_algorithm');
  }
  for (const m of all(DS_NS, 'DigestMethod')) {
    if (!ALLOWED_DIGEST_ALGORITHMS.has(m.getAttribute('Algorithm') ?? '')) throw new SamlRejected('weak_digest_algorithm');
  }
  if (msg.binding === 'redirect' && msg.sigAlg !== null && !ALLOWED_SIGNATURE_ALGORITHMS.has(msg.sigAlg)) throw new SamlRejected('weak_signature_algorithm');
  let rootSigned = false;
  for (let n = root.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && (n as Element).namespaceURI === DS_NS && (n as Element).localName === 'Signature') rootSigned = true;
  }
  const id = root.getAttribute('ID') ?? '';
  if (!id || id.length > 200) throw new SamlRejected('missing_id');
  return {
    id,
    issueInstant: root.getAttribute('IssueInstant') || null,
    destination: root.getAttribute('Destination') || null,
    inResponseTo: root.getAttribute('InResponseTo') || null,
    rootSigned,
  };
}

/** El mensaje SAML de un pedido al endpoint de SLO (query en GET, formulario en POST). */
export async function readLogoutMessage(req: Request): Promise<LogoutMessage | null> {
  const url = new URL(req.url);
  if (req.method.toUpperCase() === 'GET') {
    const q = url.searchParams;
    const request = q.getAll('SAMLRequest');
    const response = q.getAll('SAMLResponse');
    if (request.length + response.length !== 1) return null;
    return {
      kind: request.length ? 'request' : 'response',
      binding: 'redirect',
      message: request[0] ?? response[0],
      rawQuery: url.search.replace(/^\?/, ''),
      sigAlg: q.get('SigAlg'),
      signature: q.get('Signature'),
      relayState: q.get('RelayState'),
    };
  }
  if (Number(req.headers.get('content-length') ?? 0) > 600_000) return null;
  const form = await req.formData().catch(() => null);
  if (!form) return null;
  const request = form.getAll('SAMLRequest');
  const response = form.getAll('SAMLResponse');
  if (request.length + response.length !== 1) return null;
  const message = (request[0] ?? response[0]) as unknown;
  if (typeof message !== 'string') return null;
  const relay = form.get('RelayState');
  return {
    kind: request.length ? 'request' : 'response',
    binding: 'post',
    message,
    rawQuery: '',
    sigAlg: null,
    signature: null,
    relayState: typeof relay === 'string' ? relay : null,
  };
}

// ---------- Sesiones ----------

/**
 * Cierra las sesiones SAML de la persona en ese workspace: las que entraron por su SAML con ese
 * NameID (y ese SessionIndex, si el IdP lo manda). Las sesiones de antes de guardar el NameID se
 * ubican por el email, si el NameID es un email. Devuelve cuántas cerró.
 */
export async function closeSubjectSessions(teamId: string, nameId: string, sessionIndex: string | null): Promise<number> {
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nameId.trim()) ? normalizeEmail(nameId.trim()) : null;
  const rows = (await getDb()
    .prepare(
      `SELECT s.id, s.user_id, s.sso_session_index FROM user_sessions s
       WHERE s.sso_team_id = ? AND s.revoked_at IS NULL AND s.expires_at > ?
         AND (s.sso_name_id = ? OR (s.sso_name_id IS NULL AND ? IS NOT NULL AND s.user_id = (SELECT u.id FROM users u WHERE u.email = ?)))`,
    )
    .all(teamId, new Date().toISOString(), nameId, email, email)) as Array<{ id: string; user_id: string; sso_session_index: string | null }>;
  const targets = sessionIndex ? rows.filter((r) => r.sso_session_index === null || r.sso_session_index === sessionIndex) : rows;
  const people = new Set<string>();
  let closed = 0;
  for (const r of targets) {
    if (await revokeSession(r.user_id, r.id)) {
      closed++;
      people.add(r.user_id);
    }
  }
  for (const userId of people) await recordSecurityEvent({ userId, action: 'logout', teamId, meta: { method: 'saml', by: 'idp' } });
  return closed;
}

// ---------- SP-initiated ----------

/**
 * Cierre de sesión pedido desde zerosoft. Si la sesión entró por el SAML de un workspace con SLO,
 * la cierra en el servidor y devuelve la URL del IdP (LogoutRequest firmado). Si no, null: la
 * salida sigue como siempre.
 */
export async function startLogout(sid: string | null, userId: string, base: string, locale: string): Promise<string | null> {
  if (!sid) return null;
  const row = await getSessionRow(sid);
  if (!row || row.user_id !== userId || row.revoked_at || !row.sso_team_id || !row.sso_name_id) return null;
  const team = await getTeamById(row.sso_team_id);
  const conn = team ? await getConnection(team.id) : null;
  if (!team || !conn?.enabled || !conn.idpSloUrl) return null;
  const keys = await ensureSpKeys(team.id);
  // Nadie va a contestar este pedido desde un navegador nuestro: el hash es de algo que no sale de acá.
  const cache = dbCacheProvider(team.id, { browserHash: sha256(randomBytes(32).toString('hex')), returnTo: null, locale }, 'logout');
  const subject = {
    nameID: row.sso_name_id,
    nameIDFormat: row.sso_name_id_format || UNSPECIFIED,
    ...(row.sso_session_index ? { sessionIndex: row.sso_session_index } : {}),
  } as unknown as Profile;
  const url = await samlClient(conn, spUrls(team.id, base), cache, newRequestId(), keys.privateKeyPem).getLogoutUrlAsync(subject, '', {});
  if (await revokeSession(userId, sid)) await recordSecurityEvent({ userId, action: 'logout', teamId: team.id, meta: { method: 'saml', by: 'user' } });
  return url;
}

// ---------- Endpoint /slo/<workspace> ----------

export type SloResult =
  | { kind: 'redirect'; location: string }
  | { kind: 'done' }
  | { kind: 'rejected'; reason: string };

function fresh(issueInstant: string | null, now = Date.now()): boolean {
  const t = issueInstant ? Date.parse(issueInstant) : NaN;
  return Number.isFinite(t) && t <= now + SAML_CLOCK_SKEW_MS && t >= now - SAML_LOGOUT_MAX_AGE_MS - SAML_CLOCK_SKEW_MS;
}

/** Un LogoutRequest del IdP: valida, cierra las sesiones y arma el LogoutResponse firmado. */
async function idpLogoutRequest(teamId: string, conn: SamlConnection, msg: LogoutMessage, base: string): Promise<SloResult> {
  const sp = spUrls(teamId, base);
  const pre = preflightLogout(msg);
  // Firmado siempre: sin firma, cualquiera podría cerrarle la sesión a otra persona.
  if (msg.binding === 'redirect' ? !msg.signature || !msg.sigAlg : !pre.rootSigned) throw new SamlRejected('unsigned');
  if (pre.destination && !sameUrl(pre.destination, sp.sloUrl)) throw new SamlRejected('wrong_destination');
  if (!fresh(pre.issueInstant)) throw new SamlRejected('expired');
  const cache = dbCacheProvider(teamId, undefined, 'logout');
  const client = samlClient(conn, sp, cache);
  let profile: Profile | null;
  try {
    ({ profile } =
      msg.binding === 'redirect' ? await client.validateRedirectAsync(msg.rawQuery) : await client.validatePostRequestAsync({ SAMLRequest: msg.message }));
  } catch (err) {
    const m = err instanceof Error ? err.message : String(err);
    throw new SamlRejected(/signature/i.test(m) ? 'invalid_signature' : /issuer/i.test(m) ? 'wrong_issuer' : /NotOnOrAfter|NotBefore|expired/i.test(m) ? 'expired' : 'invalid_request');
  }
  if (!profile?.nameID || profile.ID !== pre.id) throw new SamlRejected('invalid_request');
  // Anti-replay: cada ID una vez mientras el pedido podría seguir valiendo.
  const first = await cache.saveIfAbsentAsync!(`slo:${pre.id}`, '', Date.now() + SAML_LOGOUT_MAX_AGE_MS + 2 * SAML_CLOCK_SKEW_MS);
  if (!first) throw new SamlRejected('replayed');
  await closeSubjectSessions(teamId, String(profile.nameID), typeof profile.sessionIndex === 'string' && profile.sessionIndex ? profile.sessionIndex : null);
  if (!conn.idpSloUrl) return { kind: 'done' };
  const keys = await ensureSpKeys(teamId);
  const location = await samlClient(conn, sp, cache, newRequestId(), keys.privateKeyPem).getLogoutResponseUrlAsync(profile, (msg.relayState ?? '').slice(0, 512), {}, true);
  return { kind: 'redirect', location };
}

/** El LogoutResponse del IdP a un LogoutRequest nuestro: la sesión ya está cerrada, solo se vuelve a entrar. */
async function idpLogoutResponse(teamId: string, conn: SamlConnection, msg: LogoutMessage, base: string): Promise<SloResult> {
  let locale = 'en';
  try {
    const pre = preflightLogout(msg);
    const pending = pre.inResponseTo ? await getRequest(pre.inResponseTo) : null;
    if (pending && pending.kind === 'logout' && pending.teamId === teamId && Date.now() - pending.createdAtMs <= SAML_REQUEST_TTL_MS) {
      locale = pending.locale;
      // Valida y consume el pedido (la respuesta vale una vez); si no pasa, igual se vuelve a entrar.
      const client = samlClient(conn, spUrls(teamId, base), dbCacheProvider(teamId, undefined, 'logout'));
      if (msg.binding === 'redirect') await client.validateRedirectAsync(msg.rawQuery);
      else await client.validatePostResponseAsync({ SAMLResponse: msg.message });
    }
  } catch (err) {
    console.warn('[saml] logout response', err instanceof SamlRejected ? err.reason : 'invalid');
  }
  return { kind: 'redirect', location: `/${locale}/auth/signin` };
}

export async function handleSlo(teamId: string, msg: LogoutMessage, base: string): Promise<SloResult> {
  const team = await getTeamById(teamId);
  const conn = team ? await getConnection(team.id) : null;
  if (!team || !conn?.enabled) return { kind: 'rejected', reason: 'sso_off' };
  if (msg.kind === 'response') return idpLogoutResponse(team.id, conn, msg, base);
  try {
    return await idpLogoutRequest(team.id, conn, msg, base);
  } catch (err) {
    const reason = err instanceof SamlRejected ? err.reason : 'invalid_request';
    if (!(err instanceof SamlRejected)) console.error('[saml] slo', err instanceof Error ? err.message : err);
    return { kind: 'rejected', reason };
  }
}
