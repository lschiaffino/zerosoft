import { createVerify, generateKeyPairSync, randomBytes, sign, X509Certificate, type KeyObject } from 'crypto';
import { deflateRawSync, inflateRawSync } from 'zlib';
import { SignedXml } from 'xml-crypto';

/**
 * Un IdP de prueba para los tests de SAML: par RSA y certificado X.509 autofirmado generados en
 * cada corrida (ninguna clave real), metadata, y respuestas SAML firmadas como las de Okta y
 * Entra, con perillas para armar los ataques (firma débil, otra clave, wrapping, etc.).
 */

// ---------- DER mínimo para un certificado autofirmado ----------

function len(n: number): Buffer {
  if (n < 0x80) return Buffer.from([n]);
  const bytes: number[] = [];
  for (let v = n; v > 0; v >>= 8) bytes.unshift(v & 0xff);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
const tlv = (tag: number, body: Buffer) => Buffer.concat([Buffer.from([tag]), len(body.length), body]);
const seq = (...items: Buffer[]) => tlv(0x30, Buffer.concat(items));
const set = (...items: Buffer[]) => tlv(0x31, Buffer.concat(items));
function int(buf: Buffer): Buffer {
  return tlv(0x02, buf[0] & 0x80 ? Buffer.concat([Buffer.from([0]), buf]) : buf);
}
function oid(dotted: string): Buffer {
  const parts = dotted.split('.').map(Number);
  const out = [parts[0] * 40 + parts[1]];
  for (const p of parts.slice(2)) {
    const stack = [p & 0x7f];
    for (let v = p >> 7; v > 0; v >>= 7) stack.unshift((v & 0x7f) | 0x80);
    out.push(...stack);
  }
  return tlv(0x06, Buffer.from(out));
}
const utf8 = (s: string) => tlv(0x0c, Buffer.from(s, 'utf8'));
function utcTime(d: Date): Buffer {
  const p = (n: number) => String(n).padStart(2, '0');
  const s = `${p(d.getUTCFullYear() % 100)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
  return tlv(0x17, Buffer.from(s, 'ascii'));
}
const name = (cn: string) => seq(set(seq(oid('2.5.4.3'), utf8(cn))));

export interface TestIdpKeys {
  privateKey: KeyObject;
  privateKeyPem: string;
  certPem: string;
}

/** Par RSA + certificado X.509 autofirmado (SHA-256), vigente desde ayer por `days` días. */
export function makeIdpKeys(opts: { bits?: number; days?: number; cn?: string } = {}): TestIdpKeys {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: opts.bits ?? 2048 });
  const alg = seq(oid('1.2.840.113549.1.1.11'), Buffer.from([0x05, 0x00]));
  const now = Date.now();
  // Serie positiva y sin ceros a la izquierda: un 0x00 inicial seguido de un byte < 0x80 es un
  // INTEGER DER no mínimo y OpenSSL lo rechaza ("illegal padding"), 1 de cada ~512 corridas.
  const serial = randomBytes(8);
  serial[0] = (serial[0] & 0x7f) | 0x01;
  const tbs = seq(
    tlv(0xa0, int(Buffer.from([2]))),
    int(serial),
    alg,
    name(opts.cn ?? 'test-idp'),
    seq(utcTime(new Date(now - 86_400_000)), utcTime(new Date(now + (opts.days ?? 365) * 86_400_000))),
    name(opts.cn ?? 'test-idp'),
    publicKey.export({ type: 'spki', format: 'der' }),
  );
  const signature = sign('sha256', tbs, privateKey);
  const der = seq(tbs, alg, tlv(0x03, Buffer.concat([Buffer.from([0]), signature])));
  const certPem = `-----BEGIN CERTIFICATE-----\n${der.toString('base64').match(/.{1,64}/g)!.join('\n')}\n-----END CERTIFICATE-----\n`;
  new X509Certificate(certPem); // que sea legible
  return { privateKey, privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), certPem };
}

export const certBody = (pem: string) => pem.replace(/-----(BEGIN|END) CERTIFICATE-----/g, '').replace(/\s+/g, '');

export function idpMetadata(entityId: string, ssoUrl: string, certPem: string, sloUrl?: string): string {
  const slo = sloUrl
    ? `<md:SingleLogoutService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="${sloUrl}/post"/>` +
      `<md:SingleLogoutService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect" Location="${sloUrl}"/>`
    : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" entityID="${entityId}">
  <md:IDPSSODescriptor WantAuthnRequestsSigned="false" protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">
    <md:KeyDescriptor use="signing">
      <ds:KeyInfo xmlns:ds="http://www.w3.org/2000/09/xmldsig#">
        <ds:X509Data><ds:X509Certificate>${certBody(certPem)}</ds:X509Certificate></ds:X509Data>
      </ds:KeyInfo>
    </md:KeyDescriptor>
    ${slo}
    <md:NameIDFormat>urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress</md:NameIDFormat>
    <md:SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="${ssoUrl}"/>
    <md:SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect" Location="${ssoUrl}"/>
  </md:IDPSSODescriptor>
</md:EntityDescriptor>`;
}

/** Id del AuthnRequest que va en la URL de redirección al IdP (HTTP-Redirect: deflate + base64). */
export function authnRequestOf(location: string): { id: string; xml: string } {
  const req = new URL(location).searchParams.get('SAMLRequest') ?? '';
  const xml = inflateRawSync(Buffer.from(req, 'base64')).toString('utf8');
  const id = /\bID="([^"]+)"/.exec(xml)?.[1] ?? '';
  return { id, xml };
}

// ---------- Respuestas ----------

export interface ResponseOpts {
  issuer: string;
  audience: string;
  acsUrl: string;
  inResponseTo: string | null;
  email: string;
  /** Lo que va en el NameID (por defecto, el email). */
  nameId?: string;
  /** Atributos extra (Entra manda el email como claim). */
  attributes?: Record<string, string>;
  destination?: string | null;
  recipient?: string;
  /** Ancla de los tiempos (por defecto, ahora). */
  now?: number;
  /** Validez de Conditions y SubjectConfirmationData. */
  validForMs?: number;
  assertionId?: string;
}

const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

export function assertionXml(o: ResponseOpts): string {
  const now = o.now ?? Date.now();
  const until = now + (o.validForMs ?? 5 * 60_000);
  const irt = o.inResponseTo ? ` InResponseTo="${o.inResponseTo}"` : '';
  const attrs = Object.entries(o.attributes ?? {})
    .map(([k, v]) => `<saml:Attribute Name="${esc(k)}"><saml:AttributeValue>${esc(v)}</saml:AttributeValue></saml:Attribute>`)
    .join('');
  return (
    `<saml:Assertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="${o.assertionId ?? `_a${randomBytes(12).toString('hex')}`}" Version="2.0" IssueInstant="${iso(now)}">` +
    `<saml:Issuer>${esc(o.issuer)}</saml:Issuer>` +
    `<saml:Subject><saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">${o.nameId ?? esc(o.email)}</saml:NameID>` +
    `<saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData${irt} NotOnOrAfter="${iso(until)}" Recipient="${esc(o.recipient ?? o.acsUrl)}"/></saml:SubjectConfirmation></saml:Subject>` +
    `<saml:Conditions NotBefore="${iso(now - 30_000)}" NotOnOrAfter="${iso(until)}"><saml:AudienceRestriction><saml:Audience>${esc(o.audience)}</saml:Audience></saml:AudienceRestriction></saml:Conditions>` +
    `<saml:AuthnStatement AuthnInstant="${iso(now)}" SessionIndex="_s1"><saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement>` +
    (attrs ? `<saml:AttributeStatement>${attrs}</saml:AttributeStatement>` : '') +
    `</saml:Assertion>`
  );
}

export function responseXml(o: ResponseOpts, assertion = assertionXml(o)): string {
  const now = o.now ?? Date.now();
  const dest = o.destination === null ? '' : ` Destination="${esc(o.destination ?? o.acsUrl)}"`;
  const irt = o.inResponseTo ? ` InResponseTo="${o.inResponseTo}"` : '';
  return (
    `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_r${randomBytes(12).toString('hex')}" Version="2.0" IssueInstant="${iso(now)}"${dest}${irt}>` +
    `<saml:Issuer>${esc(o.issuer)}</saml:Issuer>` +
    `<samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>` +
    assertion +
    `</samlp:Response>`
  );
}

export interface SignOpts {
  /** 'assertion' (Okta y Entra por defecto), 'response', o 'both'. */
  what?: 'assertion' | 'response' | 'both';
  /** SHA-1 en firma y digest (lo que no se acepta). */
  sha1?: boolean;
}

function signAt(xml: string, keys: TestIdpKeys, local: 'Assertion' | 'Response', sha1: boolean): string {
  const sig = new SignedXml({
    privateKey: keys.privateKeyPem,
    publicCert: keys.certPem,
    signatureAlgorithm: sha1 ? 'http://www.w3.org/2000/09/xmldsig#rsa-sha1' : 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256',
    canonicalizationAlgorithm: 'http://www.w3.org/2001/10/xml-exc-c14n#',
  });
  const target = local === 'Assertion' ? "//*[local-name(.)='Assertion']" : "/*[local-name(.)='Response']";
  sig.addReference({
    xpath: target,
    digestAlgorithm: sha1 ? 'http://www.w3.org/2000/09/xmldsig#sha1' : 'http://www.w3.org/2001/04/xmlenc#sha256',
    transforms: ['http://www.w3.org/2000/09/xmldsig#enveloped-signature', 'http://www.w3.org/2001/10/xml-exc-c14n#'],
  });
  sig.computeSignature(xml, { location: { reference: `${target}/*[local-name(.)='Issuer']`, action: 'after' } });
  return sig.getSignedXml();
}

export function signResponse(xml: string, keys: TestIdpKeys, opts: SignOpts = {}): string {
  const what = opts.what ?? 'assertion';
  let out = xml;
  if (what === 'assertion' || what === 'both') out = signAt(out, keys, 'Assertion', Boolean(opts.sha1));
  if (what === 'response' || what === 'both') out = signAt(out, keys, 'Response', Boolean(opts.sha1));
  return out;
}

export const b64 = (xml: string) => Buffer.from(xml, 'utf8').toString('base64');

// ---------- Single logout ----------

export interface LogoutRequestOpts {
  issuer: string;
  destination?: string | null;
  nameId: string;
  sessionIndex?: string | null;
  id?: string;
  /** Ancla de IssueInstant (por defecto, ahora). */
  now?: number;
}

export function logoutRequestXml(o: LogoutRequestOpts): string {
  const dest = o.destination ? ` Destination="${esc(o.destination)}"` : '';
  return (
    `<samlp:LogoutRequest xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="${o.id ?? `_l${randomBytes(12).toString('hex')}`}" Version="2.0" IssueInstant="${iso(o.now ?? Date.now())}"${dest}>` +
    `<saml:Issuer>${esc(o.issuer)}</saml:Issuer>` +
    `<saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">${esc(o.nameId)}</saml:NameID>` +
    (o.sessionIndex ? `<samlp:SessionIndex>${esc(o.sessionIndex)}</samlp:SessionIndex>` : '') +
    `</samlp:LogoutRequest>`
  );
}

export function logoutResponseXml(o: { issuer: string; destination: string; inResponseTo: string; now?: number }): string {
  return (
    `<samlp:LogoutResponse xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_lr${randomBytes(12).toString('hex')}" Version="2.0" IssueInstant="${iso(o.now ?? Date.now())}" Destination="${esc(o.destination)}" InResponseTo="${o.inResponseTo}">` +
    `<saml:Issuer>${esc(o.issuer)}</saml:Issuer>` +
    `<samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>` +
    `</samlp:LogoutResponse>`
  );
}

/** Firma enveloped en la raíz (binding HTTP-POST), como Okta y Entra firman sus mensajes de logout. */
export function signRoot(xml: string, keys: TestIdpKeys, local: 'LogoutRequest' | 'LogoutResponse'): string {
  const sig = new SignedXml({
    privateKey: keys.privateKeyPem,
    publicCert: keys.certPem,
    signatureAlgorithm: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256',
    canonicalizationAlgorithm: 'http://www.w3.org/2001/10/xml-exc-c14n#',
  });
  const target = `/*[local-name(.)='${local}']`;
  sig.addReference({
    xpath: target,
    digestAlgorithm: 'http://www.w3.org/2001/04/xmlenc#sha256',
    transforms: ['http://www.w3.org/2000/09/xmldsig#enveloped-signature', 'http://www.w3.org/2001/10/xml-exc-c14n#'],
  });
  sig.computeSignature(xml, { location: { reference: `${target}/*[local-name(.)='Issuer']`, action: 'after' } });
  return sig.getSignedXml();
}

const RSA_SHA256 = 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256';
const RSA_SHA1 = 'http://www.w3.org/2000/09/xmldsig#rsa-sha1';

/**
 * Query de HTTP-Redirect (deflate + base64) para un mensaje SAML, firmada como dice SAML bindings
 * 3.4.4.1 (SAMLRequest/SAMLResponse, RelayState y SigAlg, en ese orden). `keys: null` = sin firma.
 */
export function redirectQuery(
  type: 'SAMLRequest' | 'SAMLResponse',
  xml: string,
  keys: TestIdpKeys | null,
  opts: { relayState?: string; sha1?: boolean } = {},
): string {
  const parts = [`${type}=${encodeURIComponent(deflateRawSync(Buffer.from(xml, 'utf8')).toString('base64'))}`];
  if (opts.relayState) parts.push(`RelayState=${encodeURIComponent(opts.relayState)}`);
  if (!keys) return parts.join('&');
  const alg = opts.sha1 ? RSA_SHA1 : RSA_SHA256;
  parts.push(`SigAlg=${encodeURIComponent(alg)}`);
  const octets = parts.join('&');
  const signature = sign(opts.sha1 ? 'sha1' : 'sha256', Buffer.from(octets, 'utf8'), keys.privateKey).toString('base64');
  return `${octets}&Signature=${encodeURIComponent(signature)}`;
}

/** Mensaje SAML de una URL de HTTP-Redirect (la que arma el SP hacia el IdP). */
export function redirectMessage(location: string): { type: 'SAMLRequest' | 'SAMLResponse'; xml: string; params: URLSearchParams } {
  const params = new URL(location).searchParams;
  const type = params.has('SAMLRequest') ? 'SAMLRequest' : 'SAMLResponse';
  const xml = inflateRawSync(Buffer.from(params.get(type) ?? '', 'base64')).toString('utf8');
  return { type, xml, params };
}

/** ¿La firma de una URL de HTTP-Redirect cierra con este certificado? */
export function redirectSignatureValid(location: string, certPem: string): boolean {
  const query = new URL(location).search.slice(1);
  const tokens = query.split('&');
  const pick = (name: string) => tokens.find((t) => t.startsWith(`${name}=`));
  const covered = ['SAMLRequest', 'SAMLResponse', 'RelayState', 'SigAlg'].map(pick).filter((t): t is string => Boolean(t));
  const sig = pick('Signature');
  if (!sig) return false;
  const verifier = createVerify('sha256');
  verifier.update(covered.join('&'));
  return verifier.verify(certPem, decodeURIComponent(sig.slice('Signature='.length)), 'base64');
}
