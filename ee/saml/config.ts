// SPDX-License-Identifier: LicenseRef-Zerosoft-EE
// Copyright (c) 2026 Zerosoft. Licensed under the Zerosoft Enterprise License (ee/LICENSE).

import { createHmac, X509Certificate } from 'crypto';
import { resolveTxt } from 'dns/promises';
import { DOMParser, type Document as XmlDocument } from '@xmldom/xmldom';
import { getDb, type TeamRow } from '@/lib/db';
import { emailDomain, parseDomains } from '@/lib/workspace';

/**
 * Configuración SAML de un workspace (Ajustes › Workspace › SSO SAML).
 *
 * - Una conexión por workspace: entityID y URL de SSO del IdP, y sus certificados de firma
 *   (uno o dos, para rotar). Se carga desde la metadata del IdP (URL o XML) o a mano.
 * - Dominios: el IdP solo vale para emails de dominios que el workspace probó por DNS (un TXT
 *   en `_zerosoft-verify.<dominio>`). Un dominio probado es de un solo workspace; si otro lo
 *   prueba después (cambió quien controla el DNS), pasa a ese. Sin esto, cualquiera con un
 *   email de acme.com podría armar su workspace, sumar acme.com y entrar como otra persona de
 *   acme.com con un IdP propio.
 * - `teams.sso_required_domains` copia los dominios a los que se exige SSO para que
 *   lib/session.ts lo lea sin otra consulta; se recalcula en cada cambio.
 */

export interface SamlConnection {
  teamId: string;
  idpEntityId: string;
  idpSsoUrl: string;
  /** URL de single logout del IdP (HTTP-Redirect); null = el IdP no recibe el aviso de salida. */
  idpSloUrl: string | null;
  idpCerts: string[];
  metadataUrl: string | null;
  enabled: boolean;
  enforce: boolean;
  updatedAt: string;
  updatedBy: string;
}

export class SamlConfigError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

interface ConnectionRow {
  team_id: string;
  idp_entity_id: string;
  idp_sso_url: string;
  idp_slo_url?: string | null;
  idp_certs: string;
  metadata_url: string | null;
  enabled: number;
  enforce: number;
  updated_at: string;
  updated_by: string;
}

function fromRow(r: ConnectionRow): SamlConnection {
  let certs: string[] = [];
  try {
    const v = JSON.parse(r.idp_certs) as unknown;
    if (Array.isArray(v)) certs = v.filter((c): c is string => typeof c === 'string');
  } catch {
    certs = [];
  }
  return {
    teamId: r.team_id,
    idpEntityId: r.idp_entity_id,
    idpSsoUrl: r.idp_sso_url,
    idpSloUrl: r.idp_slo_url ?? null,
    idpCerts: certs,
    metadataUrl: r.metadata_url,
    enabled: r.enabled === 1,
    enforce: r.enforce === 1,
    updatedAt: r.updated_at,
    updatedBy: r.updated_by,
  };
}

export async function getConnection(teamId: string): Promise<SamlConnection | null> {
  const row = (await getDb().prepare('SELECT * FROM saml_connections WHERE team_id = ?').get(teamId)) as ConnectionRow | undefined;
  return row ? fromRow(row) : null;
}

// ---------- Certificados ----------

/** Tamaño mínimo de clave aceptado para firmar respuestas. */
const MIN_RSA_BITS = 2048;

export interface CertInfo {
  subject: string;
  notAfter: string;
  fingerprint: string;
}

/**
 * Normaliza un certificado (PEM o el base64 de la metadata) y lo valida: X.509 legible, clave
 * RSA de 2048 bits o más (o EC), y vigente. Devuelve el PEM.
 */
export function normalizeCert(raw: string, now = Date.now()): string {
  const body = raw
    .replace(/-----BEGIN CERTIFICATE-----/g, '')
    .replace(/-----END CERTIFICATE-----/g, '')
    .replace(/\s+/g, '');
  if (!body || body.length > 20_000 || !/^[A-Za-z0-9+/=]+$/.test(body)) throw new SamlConfigError('invalid_cert');
  const pem = `-----BEGIN CERTIFICATE-----\n${body.match(/.{1,64}/g)!.join('\n')}\n-----END CERTIFICATE-----\n`;
  let cert: X509Certificate;
  try {
    cert = new X509Certificate(pem);
  } catch {
    throw new SamlConfigError('invalid_cert');
  }
  const key = cert.publicKey;
  if (key.asymmetricKeyType === 'rsa' || key.asymmetricKeyType === 'rsa-pss') {
    const bits = key.asymmetricKeyDetails?.modulusLength ?? 0;
    if (bits < MIN_RSA_BITS) throw new SamlConfigError('weak_cert');
  } else if (key.asymmetricKeyType !== 'ec') {
    throw new SamlConfigError('invalid_cert');
  }
  if (Date.parse(cert.validTo) <= now) throw new SamlConfigError('expired_cert');
  return pem;
}

export function certInfo(pem: string): CertInfo | null {
  try {
    const cert = new X509Certificate(pem);
    return { subject: cert.subject.replace(/\n/g, ', '), notAfter: new Date(cert.validTo).toISOString(), fingerprint: cert.fingerprint256 };
  } catch {
    return null;
  }
}

// ---------- Metadata del IdP ----------

const MD_NS = 'urn:oasis:names:tc:SAML:2.0:metadata';
const DS_NS = 'http://www.w3.org/2000/09/xmldsig#';
const BINDING_REDIRECT = 'urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect';
const BINDING_POST = 'urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST';
export const MAX_METADATA_BYTES = 512 * 1024;

export interface IdpMetadata {
  entityId: string;
  ssoUrl: string;
  /** SingleLogoutService con binding HTTP-Redirect, si la metadata lo trae. */
  sloUrl: string | null;
  certs: string[];
}

/** XML de afuera (metadata o respuesta): sin DOCTYPE ni entidades, con tope de tamaño. */
export function parseUntrustedXml(xml: string, maxBytes: number): Document {
  if (Buffer.byteLength(xml, 'utf8') > maxBytes) throw new SamlConfigError('too_large');
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new SamlConfigError('invalid_xml');
  let failed = false;
  let doc: XmlDocument;
  try {
    doc = new DOMParser({
      onError: (level) => {
        if (level !== 'warning') failed = true;
      },
    }).parseFromString(xml, 'text/xml');
  } catch {
    // xmldom 0.9 corta con ParseError ante un fatalError (antes devolvía un documento a medias).
    throw new SamlConfigError('invalid_xml');
  }
  if (failed || !doc?.documentElement) throw new SamlConfigError('invalid_xml');
  // Los tipos de xmldom 0.9 son propios; el resto del módulo lee el árbol con los del DOM.
  return doc as unknown as Document;
}

function children(el: Element, ns: string, local: string): Element[] {
  const out: Element[] = [];
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && (n as Element).namespaceURI === ns && (n as Element).localName === local) out.push(n as Element);
  }
  return out;
}

export function validHttpsUrl(raw: string): string | null {
  const v = raw.trim();
  if (!v || v.length > 2000) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}

/**
 * URL de SSO del IdP (adonde va el navegador): https. Con SAML_DOMAIN_FAKE=1 (tests y e2e, nunca
 * en un deploy de Vercel) también http://localhost, el IdP simulado del servidor de e2e: así el
 * e2e no depende de un host que no existe. La metadata por URL (que pide el servidor) sigue en https.
 */
export function validIdpSsoUrl(raw: string): string | null {
  const https = validHttpsUrl(raw);
  if (https) return https;
  if (process.env.SAML_DOMAIN_FAKE !== '1' || process.env.VERCEL) return null;
  const v = raw.trim();
  if (!v || v.length > 2000) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== 'http:' || u.username || u.password) return null;
    return u.hostname === 'localhost' || u.hostname === '127.0.0.1' ? u.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Lee la metadata de un IdP (Okta, Entra): entityID, la URL de SSO (HTTP-Redirect, o
 * HTTP-POST si no hay) y los certificados de firma.
 */
export function parseIdpMetadata(xml: string): IdpMetadata {
  const doc = parseUntrustedXml(xml, MAX_METADATA_BYTES);
  let entity: Element = doc.documentElement;
  if (entity.namespaceURI === MD_NS && entity.localName === 'EntitiesDescriptor') {
    const list = children(entity, MD_NS, 'EntityDescriptor').filter((e) => children(e, MD_NS, 'IDPSSODescriptor').length > 0);
    if (list.length !== 1) throw new SamlConfigError('invalid_metadata');
    entity = list[0];
  }
  if (entity.namespaceURI !== MD_NS || entity.localName !== 'EntityDescriptor') throw new SamlConfigError('invalid_metadata');
  const entityId = (entity.getAttribute('entityID') ?? '').trim();
  const idp = children(entity, MD_NS, 'IDPSSODescriptor')[0];
  if (!entityId || !idp) throw new SamlConfigError('invalid_metadata');
  const services = children(idp, MD_NS, 'SingleSignOnService');
  const pick = services.find((s) => s.getAttribute('Binding') === BINDING_REDIRECT) ?? services.find((s) => s.getAttribute('Binding') === BINDING_POST);
  const ssoUrl = validIdpSsoUrl(pick?.getAttribute('Location') ?? '');
  if (!ssoUrl) throw new SamlConfigError('invalid_sso_url');
  // Single logout: mandamos por HTTP-Redirect, así que solo vale ese binding.
  const slo = children(idp, MD_NS, 'SingleLogoutService').find((s) => s.getAttribute('Binding') === BINDING_REDIRECT);
  const sloUrl = slo ? validIdpSsoUrl(slo.getAttribute('Location') ?? '') : null;
  const certs: string[] = [];
  for (const kd of children(idp, MD_NS, 'KeyDescriptor')) {
    const use = kd.getAttribute('use');
    if (use && use !== 'signing') continue;
    for (const ki of children(kd, DS_NS, 'KeyInfo')) {
      for (const xd of children(ki, DS_NS, 'X509Data')) {
        for (const c of children(xd, DS_NS, 'X509Certificate')) {
          const pem = normalizeCert(c.textContent ?? '');
          if (!certs.includes(pem)) certs.push(pem);
        }
      }
    }
  }
  if (certs.length === 0) throw new SamlConfigError('no_cert');
  return { entityId: entityId.slice(0, 1000), ssoUrl, sloUrl, certs: certs.slice(0, 3) };
}

// ---------- Guardar ----------

export interface ConnectionInput {
  idpEntityId: string;
  idpSsoUrl: string;
  idpSloUrl: string | null;
  idpCerts: string[];
  metadataUrl: string | null;
  enabled: boolean;
  enforce: boolean;
}

export async function saveConnection(team: TeamRow, input: ConnectionInput, actorId: string): Promise<SamlConnection> {
  const entityId = input.idpEntityId.trim();
  if (!entityId || entityId.length > 1000) throw new SamlConfigError('invalid_entity_id');
  const ssoUrl = validIdpSsoUrl(input.idpSsoUrl);
  if (!ssoUrl) throw new SamlConfigError('invalid_sso_url');
  const sloUrl = input.idpSloUrl ? validIdpSsoUrl(input.idpSloUrl) : null;
  if (input.idpSloUrl && !sloUrl) throw new SamlConfigError('invalid_slo_url');
  if (input.idpCerts.length === 0) throw new SamlConfigError('no_cert');
  const certs = input.idpCerts.slice(0, 3).map((c) => normalizeCert(c));
  const now = new Date().toISOString();
  await getDb()
    .prepare(
      `INSERT INTO saml_connections (team_id, idp_entity_id, idp_sso_url, idp_slo_url, idp_certs, metadata_url, enabled, enforce, created_at, updated_at, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(team_id) DO UPDATE SET idp_entity_id = excluded.idp_entity_id, idp_sso_url = excluded.idp_sso_url, idp_slo_url = excluded.idp_slo_url,
         idp_certs = excluded.idp_certs, metadata_url = excluded.metadata_url, enabled = excluded.enabled,
         enforce = excluded.enforce, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    )
    .run(team.id, entityId, ssoUrl, sloUrl, JSON.stringify(certs), input.metadataUrl, input.enabled ? 1 : 0, input.enforce && input.enabled ? 1 : 0, now, now, actorId);
  await syncRequiredDomains(team.id);
  return (await getConnection(team.id))!;
}

export async function deleteConnection(teamId: string): Promise<boolean> {
  const res = await getDb().prepare('DELETE FROM saml_connections WHERE team_id = ?').run(teamId);
  await syncRequiredDomains(teamId);
  return res.changes > 0;
}

// ---------- Dominios ----------

export const VERIFY_PREFIX = '_zerosoft-verify';

/** Token del TXT con el que este workspace prueba un dominio. Derivado: no hay que guardarlo. */
export function domainToken(teamId: string, domain: string): string {
  const secret = process.env.NEXTAUTH_SECRET ?? process.env.AUTH_SECRET ?? 'zerosoft-saml';
  return createHmac('sha256', secret).update(`saml-domain|${teamId}|${domain}`).digest('hex').slice(0, 32);
}

export function domainTxt(teamId: string, domain: string): { name: string; value: string } {
  return { name: `${VERIFY_PREFIX}.${domain}`, value: `zerosoft-verify=${domainToken(teamId, domain)}` };
}

export type TxtResolver = (name: string) => Promise<string[][]>;

/**
 * ¿El DNS del dominio tiene el TXT de este workspace? Con SAML_DOMAIN_FAKE=1 (tests y e2e, nunca
 * en un deploy de Vercel), los dominios de ejemplo (.test, .example) cuentan como probados.
 */
export async function provesDomain(teamId: string, domain: string, resolver: TxtResolver = resolveTxt): Promise<boolean> {
  if (process.env.SAML_DOMAIN_FAKE === '1' && !process.env.VERCEL && /\.(test|example)$/.test(domain)) return true;
  const { name, value } = domainTxt(teamId, domain);
  const records = await resolver(name).catch(() => [] as string[][]);
  return records.some((chunks) => chunks.join('').trim() === value);
}

export interface DomainStatus {
  domain: string;
  verified: boolean;
  /** Lo probó otro workspace. */
  elsewhere: boolean;
  txtName: string;
  txtValue: string;
}

export async function domainStatuses(team: TeamRow): Promise<DomainStatus[]> {
  const domains = parseDomains(team.allowed_domains);
  if (domains.length === 0) return [];
  const rows = (await getDb()
    .prepare(`SELECT domain, team_id FROM saml_domains WHERE domain IN (${domains.map(() => '?').join(',')})`)
    .all(...domains)) as Array<{ domain: string; team_id: string }>;
  return domains.map((domain) => {
    const row = rows.find((r) => r.domain === domain);
    const txt = domainTxt(team.id, domain);
    return { domain, verified: row?.team_id === team.id, elsewhere: Boolean(row && row.team_id !== team.id), txtName: txt.name, txtValue: txt.value };
  });
}

/** Prueba un dominio del workspace por DNS. Devuelve el workspace que lo tenía antes (si era otro). */
export async function verifyDomain(team: TeamRow, domain: string, actorId: string, resolver?: TxtResolver): Promise<{ previousTeamId: string | null }> {
  if (!parseDomains(team.allowed_domains).includes(domain)) throw new SamlConfigError('domain_not_in_workspace');
  if (!(await provesDomain(team.id, domain, resolver))) throw new SamlConfigError('txt_not_found');
  const prev = (await getDb().prepare('SELECT team_id FROM saml_domains WHERE domain = ?').get(domain)) as { team_id: string } | undefined;
  await getDb()
    .prepare(
      `INSERT INTO saml_domains (domain, team_id, verified_at, verified_by) VALUES (?, ?, ?, ?)
       ON CONFLICT(domain) DO UPDATE SET team_id = excluded.team_id, verified_at = excluded.verified_at, verified_by = excluded.verified_by`,
    )
    .run(domain, team.id, new Date().toISOString(), actorId);
  await syncRequiredDomains(team.id);
  const previousTeamId = prev && prev.team_id !== team.id ? prev.team_id : null;
  if (previousTeamId) await syncRequiredDomains(previousTeamId);
  return { previousTeamId };
}

/** Dominios del workspace donde vale su SSO: probados por DNS y todavía en Dominios. */
export async function ssoDomains(team: TeamRow): Promise<string[]> {
  const allowed = parseDomains(team.allowed_domains);
  if (allowed.length === 0) return [];
  const rows = (await getDb().prepare('SELECT domain FROM saml_domains WHERE team_id = ?').all(team.id)) as Array<{ domain: string }>;
  return rows.map((r) => r.domain).filter((d) => allowed.includes(d));
}

/** Recalcula teams.sso_required_domains (lo que lee lib/session.ts en cada pedido). */
export async function syncRequiredDomains(teamId: string): Promise<void> {
  const team = (await getDb().prepare('SELECT * FROM teams WHERE id = ?').get(teamId)) as TeamRow | undefined;
  if (!team) return;
  const conn = await getConnection(teamId);
  const domains = conn?.enabled && conn.enforce ? await ssoDomains(team) : [];
  await getDb()
    .prepare('UPDATE teams SET sso_required_domains = ? WHERE id = ?')
    .run(domains.length ? JSON.stringify(domains) : null, teamId);
}

/** El workspace con SSO prendido para el dominio de este email, o null. */
export async function connectionForEmail(email: string): Promise<{ team: TeamRow; conn: SamlConnection } | null> {
  const domain = emailDomain(email);
  if (!domain) return null;
  const row = (await getDb()
    .prepare(
      `SELECT t.* FROM saml_domains d JOIN teams t ON t.id = d.team_id JOIN saml_connections c ON c.team_id = d.team_id
       WHERE d.domain = ? AND c.enabled = 1`,
    )
    .get(domain)) as TeamRow | undefined;
  if (!row || !parseDomains(row.allowed_domains).includes(domain)) return null;
  const conn = await getConnection(row.id);
  return conn?.enabled ? { team: row, conn } : null;
}
