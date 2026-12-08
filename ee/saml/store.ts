// SPDX-License-Identifier: LicenseRef-Zerosoft-EE
// Copyright (c) 2026 Zerosoft. Licensed under the Zerosoft Enterprise License (ee/LICENSE).

import { createHash, randomBytes } from 'crypto';
import type { CacheItem, CacheProvider } from '@node-saml/node-saml';
import { getDb } from '@/lib/db';

/**
 * Estado del login SAML en la base (en serverless no hay memoria compartida):
 *
 * - saml_requests: cada AuthnRequest (kind 'login') o LogoutRequest (kind 'logout') que mandamos, con el hash del nonce de la cookie del navegador
 *   que lo empezó. Una respuesta solo vale una vez (compare-and-set sobre consumed_at_ms), dentro
 *   de SAML_REQUEST_TTL_MS, para el mismo workspace y en el mismo navegador.
 * - saml_assertions: ids de assertions ya aceptadas hasta que vencen (anti-replay; INSERT OR IGNORE).
 * - saml_tickets: el ACS no puede emitir la sesión de NextAuth; deja un ticket de un solo uso en una
 *   cookie httpOnly y la página /auth/sso/done lo canjea con signIn('saml'). Se guarda su sha256.
 */

export const SAML_REQUEST_TTL_MS = 10 * 60_000;
export const SAML_TICKET_TTL_MS = 2 * 60_000;

export const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

export function newNonce(): string {
  return randomBytes(32).toString('base64url');
}

/** Id de un AuthnRequest: empieza con letra (xs:ID) y no se adivina. */
export function newRequestId(): string {
  return `_zs${randomBytes(20).toString('hex')}`;
}

export type RequestKind = 'login' | 'logout';

export interface PendingRequest {
  id: string;
  kind: RequestKind;
  teamId: string;
  browserHash: string;
  returnTo: string | null;
  locale: string;
  createdAtMs: number;
  consumedAtMs: number | null;
}

export async function getRequest(id: string): Promise<PendingRequest | null> {
  if (!id || id.length > 100) return null;
  const r = (await getDb().prepare('SELECT * FROM saml_requests WHERE id = ?').get(id)) as Record<string, unknown> | undefined;
  if (!r) return null;
  return {
    id: String(r.id),
    kind: r.kind === 'logout' ? 'logout' : 'login',
    teamId: String(r.team_id),
    browserHash: String(r.browser_hash),
    returnTo: (r.return_to as string | null) ?? null,
    locale: String(r.locale ?? 'en'),
    createdAtMs: Number(r.created_at_ms),
    consumedAtMs: r.consumed_at_ms == null ? null : Number(r.consumed_at_ms),
  };
}

/**
 * El CacheProvider de node-saml para un workspace y un tipo de pedido (login o logout).
 * `saveAsync` guarda el pedido que se está por mandar (con el navegador y la vuelta); el resto lo
 * usa la validación de la respuesta, siempre dentro del mismo workspace y del mismo tipo: el id de
 * un LogoutRequest nunca contesta un login, ni al revés.
 */
export function dbCacheProvider(
  teamId: string,
  pending?: { browserHash: string; returnTo: string | null; locale: string },
  kind: RequestKind = 'login',
): CacheProvider {
  return {
    async saveAsync(key: string, value: string): Promise<CacheItem | null> {
      if (!pending) throw new Error('saml: no pending request to save');
      const createdAt = Date.now();
      await getDb()
        .prepare('INSERT INTO saml_requests (id, kind, team_id, browser_hash, return_to, locale, created_at_ms) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(key, kind, teamId, pending.browserHash, pending.returnTo, pending.locale, createdAt);
      return { value, createdAt };
    },
    async getAsync(key: string): Promise<string | null> {
      const r = await getRequest(key);
      if (!r || r.teamId !== teamId || r.kind !== kind || r.consumedAtMs !== null || Date.now() - r.createdAtMs > SAML_REQUEST_TTL_MS) return null;
      return new Date(r.createdAtMs).toISOString();
    },
    async removeAsync(key: string | null): Promise<string | null> {
      return key ? this.consumeAsync!(key) : null;
    },
    async consumeAsync(key: string): Promise<string | null> {
      const r = await getRequest(key);
      if (!r || r.teamId !== teamId || r.kind !== kind) return null;
      const now = Date.now();
      const res = await getDb()
        .prepare('UPDATE saml_requests SET consumed_at_ms = ? WHERE id = ? AND team_id = ? AND kind = ? AND consumed_at_ms IS NULL AND created_at_ms > ?')
        .run(now, key, teamId, kind, now - SAML_REQUEST_TTL_MS);
      return res.changes > 0 ? new Date(r.createdAtMs).toISOString() : null;
    },
    async saveIfAbsentAsync(key: string, _value: string, expiresAtMs: number): Promise<boolean> {
      const res = await getDb()
        .prepare('INSERT OR IGNORE INTO saml_assertions (key, team_id, expires_at_ms) VALUES (?, ?, ?)')
        .run(sha256(key), teamId, Math.round(expiresAtMs));
      return res.changes > 0;
    },
  };
}

/** Borra lo vencido (a lo sumo de a 500 filas por tabla): pedidos y tickets de más de una hora, assertions ya vencidas. */
export async function purgeExpired(now = Date.now()): Promise<void> {
  const db = getDb();
  await db.prepare('DELETE FROM saml_requests WHERE id IN (SELECT id FROM saml_requests WHERE created_at_ms < ? LIMIT 500)').run(now - 3_600_000);
  await db.prepare('DELETE FROM saml_assertions WHERE key IN (SELECT key FROM saml_assertions WHERE expires_at_ms < ? LIMIT 500)').run(now);
  await db.prepare('DELETE FROM saml_tickets WHERE ticket_hash IN (SELECT ticket_hash FROM saml_tickets WHERE created_at_ms < ? LIMIT 500)').run(now - 3_600_000);
}

// ---------- Tickets (ACS → sesión) ----------

/** Quién es la persona para el IdP: va al LogoutRequest y ubica sus sesiones cuando el IdP cierra. */
export interface SamlSubject {
  nameId: string | null;
  nameIdFormat: string | null;
  sessionIndex: string | null;
}

const clip = (v: string | null | undefined, max = 500) => (v ? v.slice(0, max) : null);

export async function createTicket(teamId: string, userId: string, subject: SamlSubject = { nameId: null, nameIdFormat: null, sessionIndex: null }): Promise<string> {
  const raw = randomBytes(32).toString('base64url');
  await getDb()
    .prepare('INSERT INTO saml_tickets (ticket_hash, team_id, user_id, created_at_ms, name_id, name_id_format, session_index) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(sha256(raw), teamId, userId, Date.now(), clip(subject.nameId), clip(subject.nameIdFormat, 200), clip(subject.sessionIndex, 200));
  return raw;
}

/** Canjea un ticket una sola vez y dentro de SAML_TICKET_TTL_MS. */
export async function redeemTicket(raw: string): Promise<({ teamId: string; userId: string } & SamlSubject) | null> {
  if (!raw || raw.length > 100) return null;
  const hash = sha256(raw);
  const now = Date.now();
  const res = await getDb()
    .prepare('UPDATE saml_tickets SET used_at_ms = ? WHERE ticket_hash = ? AND used_at_ms IS NULL AND created_at_ms > ?')
    .run(now, hash, now - SAML_TICKET_TTL_MS);
  if (res.changes === 0) return null;
  const row = (await getDb()
    .prepare('SELECT team_id, user_id, name_id, name_id_format, session_index FROM saml_tickets WHERE ticket_hash = ?')
    .get(hash)) as { team_id: string; user_id: string; name_id: string | null; name_id_format: string | null; session_index: string | null } | undefined;
  return row
    ? { teamId: row.team_id, userId: row.user_id, nameId: row.name_id ?? null, nameIdFormat: row.name_id_format ?? null, sessionIndex: row.session_index ?? null }
    : null;
}
