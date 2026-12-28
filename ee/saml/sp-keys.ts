// SPDX-License-Identifier: LicenseRef-Zerosoft-EE
// Copyright (c) 2026 Zerosoft. Licensed under the Zerosoft Enterprise License (ee/LICENSE).

import { generateKeyPairSync, randomBytes, sign, X509Certificate } from 'crypto';
import { getDb } from '@/lib/db';
import { open, seal } from '@/lib/secret-box';

/**
 * Clave de firma del SP por workspace: RSA 2048 y un certificado X.509 autofirmado (SHA-256,
 * 10 años). Firma los LogoutRequest y LogoutResponse que mandamos al IdP (Okta exige firma en el
 * SLO; Entra la acepta). El certificado va en la metadata del SP y se descarga desde el panel. La
 * privada se guarda cifrada (lib/secret-box) y nunca sale del servidor. Se crea la primera vez
 * que alguien con permiso abre el panel SAML; la metadata pública nunca la crea.
 */

export interface SpKeys {
  privateKeyPem: string;
  certPem: string;
}

// ---------- DER mínimo ----------

function len(n: number): Buffer {
  if (n < 0x80) return Buffer.from([n]);
  const bytes: number[] = [];
  for (let v = n; v > 0; v >>= 8) bytes.unshift(v & 0xff);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
const tlv = (tag: number, body: Buffer) => Buffer.concat([Buffer.from([tag]), len(body.length), body]);
const seq = (...items: Buffer[]) => tlv(0x30, Buffer.concat(items));
const set = (...items: Buffer[]) => tlv(0x31, Buffer.concat(items));
const int = (buf: Buffer) => tlv(0x02, buf[0] & 0x80 ? Buffer.concat([Buffer.from([0]), buf]) : buf);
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
const dn = (cn: string) => seq(set(seq(oid('2.5.4.3'), utf8(cn))));

/** Par RSA y certificado autofirmado para el SP de un workspace. */
export function generateSpKeys(teamId: string, now = Date.now()): SpKeys {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const alg = seq(oid('1.2.840.113549.1.1.11'), Buffer.from([0x05, 0x00]));
  const serial = randomBytes(16);
  serial[0] = (serial[0] & 0x7f) | 0x01;
  const cn = `zerosoft SAML SP ${teamId}`.slice(0, 64);
  const tbs = seq(
    tlv(0xa0, int(Buffer.from([2]))),
    int(serial),
    alg,
    dn(cn),
    seq(utcTime(new Date(now - 86_400_000)), utcTime(new Date(now + 10 * 365 * 86_400_000))),
    dn(cn),
    publicKey.export({ type: 'spki', format: 'der' }),
  );
  const signature = sign('sha256', tbs, privateKey);
  const der = seq(tbs, alg, tlv(0x03, Buffer.concat([Buffer.from([0]), signature])));
  const certPem = `-----BEGIN CERTIFICATE-----\n${der.toString('base64').match(/.{1,64}/g)!.join('\n')}\n-----END CERTIFICATE-----\n`;
  // Que sea un certificado legible y que la firma cierre con su propia clave.
  const cert = new X509Certificate(certPem);
  if (!cert.verify(publicKey)) throw new Error('saml: self-signed certificate does not verify');
  return { privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), certPem };
}

/** Las claves del SP de un workspace, si ya existen. */
export async function getSpKeys(teamId: string): Promise<SpKeys | null> {
  const row = (await getDb().prepare('SELECT private_key, cert FROM saml_sp_keys WHERE team_id = ?').get(teamId)) as
    | { private_key: string; cert: string }
    | undefined;
  if (!row) return null;
  const privateKeyPem = open(row.private_key);
  return privateKeyPem ? { privateKeyPem, certPem: row.cert } : null;
}

/** Solo el certificado (para la metadata pública): no descifra nada. */
export async function getSpCert(teamId: string): Promise<string | null> {
  const row = (await getDb().prepare('SELECT cert FROM saml_sp_keys WHERE team_id = ?').get(teamId)) as { cert: string } | undefined;
  return row?.cert ?? null;
}

/** Crea las claves la primera vez (si dos pedidos compiten, queda la primera). */
export async function ensureSpKeys(teamId: string): Promise<SpKeys> {
  const existing = await getSpKeys(teamId);
  if (existing) return existing;
  const fresh = generateSpKeys(teamId);
  await getDb()
    .prepare('INSERT OR IGNORE INTO saml_sp_keys (team_id, private_key, cert, created_at) VALUES (?, ?, ?, ?)')
    .run(teamId, seal(fresh.privateKeyPem), fresh.certPem, new Date().toISOString());
  return (await getSpKeys(teamId)) ?? fresh;
}
