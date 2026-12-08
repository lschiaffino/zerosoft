// SPDX-License-Identifier: LicenseRef-Zerosoft-EE
// Copyright (c) 2026 Zerosoft. Licensed under the Zerosoft Enterprise License (ee/LICENSE).

import { generateServiceProviderMetadata, SAML, ValidateInResponseTo, type CacheProvider, type Profile } from '@node-saml/node-saml';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { normalizeEmail } from '@/lib/db';
import { parseUntrustedXml, SamlConfigError, type SamlConnection } from './config';
import { SAML_REQUEST_TTL_MS } from './store';

/**
 * SAML 2.0 Web Browser SSO (perfil SP-initiated, binding HTTP-Redirect de ida y HTTP-POST de
 * vuelta) sobre @node-saml/node-saml, con chequeos propios encima:
 *
 * - Antes de validar: tamaño, base64 estricto, sin DOCTYPE ni entidades (XXE), raíz
 *   samlp:Response, sin EncryptedAssertion, y solo algoritmos fuertes en toda firma y digest
 *   (RSA/ECDSA con SHA-256 o más; nada de SHA-1). Destination, si viene, es nuestro ACS; si la
 *   Response está firmada, tiene que venir.
 * - node-saml: firma obligatoria de la Response o de la Assertion con el certificado del IdP (y
 *   solo se lee lo que la firma cubre, contra signature wrapping), Issuer = entityID del IdP,
 *   Audience = nuestro entityID, NotBefore/NotOnOrAfter con SAML_CLOCK_SKEW_MS de margen y a lo
 *   sumo SAML_MAX_ASSERTION_AGE_MS desde IssueInstant, InResponseTo de un pedido nuestro vigente
 *   y sin usar (siempre: no se aceptan respuestas no pedidas), y anti-replay por id de assertion.
 * - Después, sobre la assertion verificada: SubjectConfirmation bearer con Recipient = ACS,
 *   Conditions con NotOnOrAfter y un email válido.
 */

export const SAML_CLOCK_SKEW_MS = 60_000;
export const SAML_MAX_ASSERTION_AGE_MS = 5 * 60_000;
const MAX_RESPONSE_BYTES = 256 * 1024;

const PROTOCOL_NS = 'urn:oasis:names:tc:SAML:2.0:protocol';
const ASSERTION_NS = 'urn:oasis:names:tc:SAML:2.0:assertion';
const DS_NS = 'http://www.w3.org/2000/09/xmldsig#';
const BEARER = 'urn:oasis:names:tc:SAML:2.0:cm:bearer';

/** Firmas aceptadas: RSA y ECDSA con SHA-256 o más. SHA-1 (y HMAC) no. */
export const ALLOWED_SIGNATURE_ALGORITHMS = new Set([
  'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256',
  'http://www.w3.org/2001/04/xmldsig-more#rsa-sha384',
  'http://www.w3.org/2001/04/xmldsig-more#rsa-sha512',
  'http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256',
  'http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha384',
  'http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha512',
]);
export const ALLOWED_DIGEST_ALGORITHMS = new Set([
  'http://www.w3.org/2001/04/xmlenc#sha256',
  'http://www.w3.org/2001/04/xmldsig-more#sha384',
  'http://www.w3.org/2001/04/xmlenc#sha512',
]);

/** Motivo de un rechazo: va al registro, nunca el XML. */
export class SamlRejected extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

export interface SpUrls {
  entityId: string;
  acsUrl: string;
  /** Single logout del SP (recibe LogoutRequest y LogoutResponse del IdP, Redirect y POST). */
  sloUrl?: string;
}

/**
 * Cliente de node-saml para un workspace. Con `signingKeyPem` (solo para single logout) firma los
 * mensajes que manda por HTTP-Redirect; el login no se firma, como hasta ahora.
 */
export function samlClient(conn: SamlConnection, sp: SpUrls, cache: CacheProvider, requestId?: string, signingKeyPem?: string): SAML {
  return new SAML({
    callbackUrl: sp.acsUrl,
    entryPoint: conn.idpSsoUrl,
    ...(conn.idpSloUrl ? { logoutUrl: conn.idpSloUrl } : {}),
    ...(sp.sloUrl ? { logoutCallbackUrl: sp.sloUrl } : {}),
    ...(signingKeyPem ? { privateKey: signingKeyPem } : {}),
    issuer: sp.entityId,
    audience: sp.entityId,
    idpCert: conn.idpCerts,
    idpIssuer: conn.idpEntityId,
    // Firma obligatoria: si la Response no trae una válida, node-saml exige la de la Assertion.
    wantAuthnResponseSigned: false,
    wantAssertionsSigned: false,
    acceptedClockSkewMs: SAML_CLOCK_SKEW_MS,
    maxAssertionAgeMs: SAML_MAX_ASSERTION_AGE_MS,
    rejectReplayedAssertions: true,
    validateInResponseTo: ValidateInResponseTo.always,
    requestIdExpirationPeriodMs: SAML_REQUEST_TTL_MS,
    cacheProvider: cache,
    // Sin NameIDPolicy ni RequestedAuthnContext: Entra falla con passwordless si se pide contraseña,
    // y el email sale de un atributo o del NameID, lo que mande el IdP.
    identifierFormat: null,
    disableRequestedAuthnContext: true,
    signatureAlgorithm: 'sha256',
    digestAlgorithm: 'sha256',
    ...(requestId ? { generateUniqueId: () => requestId } : {}),
  });
}

const MD_NS = 'urn:oasis:names:tc:SAML:2.0:metadata';
export const BINDING_REDIRECT = 'urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect';

/**
 * Metadata del SP: ACS, y si hay `sloUrl` el SingleLogoutService (Redirect y POST, misma URL). Con
 * el certificado del SP, un KeyDescriptor de firma (para que el IdP verifique nuestros mensajes de
 * logout). AuthnRequestsSigned sigue en false: el login no se firma.
 */
export function spMetadataXml(sp: SpUrls, signingCertPem?: string | null): string {
  const xml = generateServiceProviderMetadata({
    issuer: sp.entityId,
    callbackUrl: sp.acsUrl,
    ...(sp.sloUrl ? { logoutCallbackUrl: sp.sloUrl } : {}),
    identifierFormat: 'urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress',
    wantAssertionsSigned: true,
  });
  if (!sp.sloUrl && !signingCertPem) return xml;
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const spsso = doc.getElementsByTagNameNS(MD_NS, 'SPSSODescriptor')[0] as unknown as Element | undefined;
  if (!spsso) return xml;
  const prefix = spsso.prefix ? `${spsso.prefix}:` : '';
  if (sp.sloUrl) {
    const post = doc.getElementsByTagNameNS(MD_NS, 'SingleLogoutService')[0] as unknown as Element | undefined;
    const redirect = doc.createElementNS(MD_NS, `${prefix}SingleLogoutService`);
    redirect.setAttribute('Binding', BINDING_REDIRECT);
    redirect.setAttribute('Location', sp.sloUrl);
    spsso.insertBefore(redirect as unknown as Node, (post ?? spsso.firstChild) as unknown as Node);
  }
  if (signingCertPem) {
    const body = signingCertPem.replace(/-----(BEGIN|END) CERTIFICATE-----/g, '').replace(/\s+/g, '');
    const kd = doc.createElementNS(MD_NS, `${prefix}KeyDescriptor`);
    kd.setAttribute('use', 'signing');
    const ki = doc.createElementNS(DS_NS, 'ds:KeyInfo');
    const xd = doc.createElementNS(DS_NS, 'ds:X509Data');
    const xc = doc.createElementNS(DS_NS, 'ds:X509Certificate');
    xc.appendChild(doc.createTextNode(body) as unknown as Node);
    xd.appendChild(xc as unknown as Node);
    ki.appendChild(xd as unknown as Node);
    kd.appendChild(ki as unknown as Node);
    spsso.insertBefore(kd as unknown as Node, spsso.firstChild as unknown as Node);
  }
  return new XMLSerializer().serializeToString(doc as unknown as Node);
}

function decodeResponse(b64: unknown): string {
  if (typeof b64 !== 'string' || !b64) throw new SamlRejected('missing_response');
  const clean = b64.replace(/\s+/g, '');
  if (clean.length > (MAX_RESPONSE_BYTES * 4) / 3 + 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) throw new SamlRejected('malformed_response');
  return Buffer.from(clean, 'base64').toString('utf8');
}

function elementsNS(root: Document | Element, ns: string, local: string): Element[] {
  return Array.from((root as Element).getElementsByTagNameNS(ns, local) as unknown as ArrayLike<Element>);
}

function directChildren(el: Element, ns: string, local: string): Element[] {
  const out: Element[] = [];
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && (n as Element).namespaceURI === ns && (n as Element).localName === local) out.push(n as Element);
  }
  return out;
}

function sameUrl(a: string, b: string): boolean {
  try {
    return new URL(a).href === new URL(b).href;
  } catch {
    return false;
  }
}

export interface Preflight {
  /** InResponseTo de la Response tal como llegó (sin verificar: solo para ubicar el pedido). */
  inResponseTo: string | null;
}

/** Chequeos sobre el XML crudo, antes de que node-saml lo toque. */
export function preflight(b64: unknown, sp: SpUrls): Preflight {
  const xml = decodeResponse(b64);
  let doc: Document;
  try {
    doc = parseUntrustedXml(xml, MAX_RESPONSE_BYTES);
  } catch (err) {
    throw new SamlRejected(err instanceof SamlConfigError ? `xml_${err.code}` : 'invalid_xml');
  }
  const root = doc.documentElement;
  if (root.namespaceURI !== PROTOCOL_NS || root.localName !== 'Response') throw new SamlRejected('not_a_response');
  if (elementsNS(doc, ASSERTION_NS, 'EncryptedAssertion').length > 0) throw new SamlRejected('encrypted_assertion');
  if (elementsNS(doc, ASSERTION_NS, 'Assertion').length > 1) throw new SamlRejected('multiple_assertions');
  const signatures = elementsNS(doc, DS_NS, 'Signature');
  if (signatures.length === 0) throw new SamlRejected('unsigned');
  for (const m of elementsNS(doc, DS_NS, 'SignatureMethod')) {
    if (!ALLOWED_SIGNATURE_ALGORITHMS.has(m.getAttribute('Algorithm') ?? '')) throw new SamlRejected('weak_signature_algorithm');
  }
  for (const m of elementsNS(doc, DS_NS, 'DigestMethod')) {
    if (!ALLOWED_DIGEST_ALGORITHMS.has(m.getAttribute('Algorithm') ?? '')) throw new SamlRejected('weak_digest_algorithm');
  }
  const destination = root.getAttribute('Destination');
  const rootSigned = directChildren(root, DS_NS, 'Signature').length > 0;
  if (destination ? !sameUrl(destination, sp.acsUrl) : rootSigned) throw new SamlRejected('wrong_destination');
  return { inResponseTo: root.getAttribute('InResponseTo') || null };
}

const EMAIL_ATTRIBUTES = [
  'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress',
  'email',
  'Email',
  'mail',
  'urn:oid:0.9.2342.19200300.100.1.3',
  'emailAddress',
];

function firstString(v: unknown): string | null {
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.find((x): x is string => typeof x === 'string') ?? null;
  return null;
}

const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

/** Email de la persona: un atributo de email (Entra, Okta) o el NameID si es un email. */
export function emailOf(profile: Profile): string | null {
  const attrs = (profile.attributes ?? {}) as Record<string, unknown>;
  for (const name of EMAIL_ATTRIBUTES) {
    const v = firstString(attrs[name]);
    if (v && EMAIL_RE.test(v.trim())) return normalizeEmail(v.trim());
  }
  const nameId = typeof profile.nameID === 'string' ? profile.nameID.trim() : '';
  return nameId && EMAIL_RE.test(nameId) ? normalizeEmail(nameId) : null;
}

export interface ValidatedLogin {
  email: string;
  requestId: string;
  nameId: string;
  nameIdFormat: string | null;
  /** SessionIndex del AuthnStatement: el LogoutRequest lo devuelve para cerrar esa sesión del IdP. */
  sessionIndex: string | null;
  givenName: string | null;
  familyName: string | null;
}

/** Chequeos sobre la assertion que node-saml ya verificó (solo lo firmado). */
function postChecks(profile: Profile, sp: SpUrls): void {
  const xml = profile.getAssertionXml?.();
  if (!xml) throw new SamlRejected('no_assertion');
  const doc = parseUntrustedXml(xml, MAX_RESPONSE_BYTES);
  const assertion = doc.documentElement;
  const conditions = directChildren(assertion, ASSERTION_NS, 'Conditions');
  if (conditions.length !== 1 || !conditions[0].getAttribute('NotOnOrAfter')) throw new SamlRejected('no_conditions');
  const subject = directChildren(assertion, ASSERTION_NS, 'Subject')[0];
  const bearer = subject
    ? directChildren(subject, ASSERTION_NS, 'SubjectConfirmation')
        .filter((sc) => sc.getAttribute('Method') === BEARER)
        .flatMap((sc) => directChildren(sc, ASSERTION_NS, 'SubjectConfirmationData'))
    : [];
  if (!bearer.some((d) => sameUrl(d.getAttribute('Recipient') ?? '', sp.acsUrl) && d.getAttribute('NotOnOrAfter'))) {
    throw new SamlRejected('wrong_recipient');
  }
}

function attr(profile: Profile, names: string[]): string | null {
  const attrs = (profile.attributes ?? {}) as Record<string, unknown>;
  for (const n of names) {
    const v = firstString(attrs[n]);
    if (v && v.trim()) return v.trim().slice(0, 120);
  }
  return null;
}

/** Valida una respuesta del IdP (el SAMLResponse del POST al ACS). Tira SamlRejected con el motivo. */
export async function validateResponse(conn: SamlConnection, sp: SpUrls, cache: CacheProvider, samlResponse: unknown): Promise<ValidatedLogin> {
  const pre = preflight(samlResponse, sp);
  if (!pre.inResponseTo) throw new SamlRejected('unsolicited');
  let profile: Profile | null;
  try {
    ({ profile } = await samlClient(conn, sp, cache).validatePostResponseAsync({ SAMLResponse: String(samlResponse) }));
  } catch (err) {
    throw new SamlRejected(reasonOf(err));
  }
  if (!profile) throw new SamlRejected('no_assertion');
  if (profile.inResponseTo !== pre.inResponseTo) throw new SamlRejected('in_response_to_mismatch');
  postChecks(profile, sp);
  const email = emailOf(profile);
  if (!email) throw new SamlRejected('no_email');
  return {
    email,
    requestId: pre.inResponseTo,
    nameId: String(profile.nameID ?? ''),
    nameIdFormat: typeof profile.nameIDFormat === 'string' && profile.nameIDFormat ? profile.nameIDFormat : null,
    sessionIndex: typeof profile.sessionIndex === 'string' && profile.sessionIndex ? profile.sessionIndex : null,
    givenName: attr(profile, ['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/givenname', 'firstName', 'givenName']),
    familyName: attr(profile, ['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/surname', 'lastName', 'surname', 'sn']),
  };
}

/** Motivo corto y estable para el registro (sin datos de la respuesta). */
function reasonOf(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/already been received/i.test(msg)) return 'replayed';
  if (/InResponseTo/i.test(msg)) return 'invalid_in_response_to';
  if (/signature/i.test(msg)) return 'invalid_signature';
  if (/audience/i.test(msg)) return 'wrong_audience';
  if (/issuer/i.test(msg)) return 'wrong_issuer';
  if (/expired|NotOnOrAfter|not yet valid|NotBefore|too old|maxAssertionAge/i.test(msg)) return 'expired';
  if (/subject confirmation/i.test(msg)) return 'expired';
  if (/status|Responder|Requester|AuthnFailed/i.test(msg)) return 'idp_error';
  return 'invalid_response';
}
