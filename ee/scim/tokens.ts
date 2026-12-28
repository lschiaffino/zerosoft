// SPDX-License-Identifier: LicenseRef-Zerosoft-EE
// Copyright (c) 2026 Zerosoft. Licensed under the Zerosoft Enterprise License (ee/LICENSE).

import { createHash, randomBytes } from 'crypto';
import { getDb, type TeamRow } from '@/lib/db';
import { getMemberRole, getTeamById, type TeamRole } from '@/lib/teams';

/**
 * Tokens SCIM: uno o varios por workspace, para el IdP (Okta, Entra). Se
 * guardan como sha256 y el texto completo se muestra una sola vez. Solo el
 * owner y los admins los crean y revocan. Un token vale lo que hoy vale quien
 * lo creó: si esa persona dejó de ser admin (o salió), el token deja de
 * entrar hasta que otro admin cree uno nuevo.
 */

export const SCIM_TOKEN_PREFIX = 'zscim_';
/** Tokens vivos por workspace: alcanza para un IdP y su rotación. */
export const MAX_ACTIVE_TOKENS = 5;

export interface ScimTokenDto {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  createdBy: string;
  createdByLabel: string;
  lastUsedAt: string | null;
}

export interface ScimAuth {
  tokenId: string;
  tokenName: string;
  team: TeamRow;
  /** Quien creó el token: las altas y bajas quedan a su nombre (con `via: 'scim'`). */
  actorId: string;
  actorRole: TeamRole;
}

export function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

export async function listScimTokens(teamId: string): Promise<ScimTokenDto[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT t.*, COALESCE(NULLIF(u.name, ''), u.email, '') AS creator FROM scim_tokens t LEFT JOIN users u ON u.id = t.created_by
       WHERE t.team_id = ? AND t.revoked_at IS NULL ORDER BY t.created_at DESC, t.rowid DESC`,
    )
    .all(teamId)) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name ?? ''),
    prefix: String(r.prefix),
    createdAt: String(r.created_at),
    createdBy: String(r.created_by),
    createdByLabel: String(r.creator ?? ''),
    lastUsedAt: (r.last_used_at as string | null) ?? null,
  }));
}

export async function countActiveTokens(teamId: string): Promise<number> {
  const row = (await getDb().prepare('SELECT COUNT(*) AS n FROM scim_tokens WHERE team_id = ? AND revoked_at IS NULL').get(teamId)) as { n: number } | undefined;
  return Number(row?.n ?? 0);
}

/** Crea un token y devuelve el texto completo (la única vez que existe fuera del hash). */
export async function createScimToken(teamId: string, actorId: string, name: string): Promise<{ token: string; dto: ScimTokenDto }> {
  const raw = `${SCIM_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
  const id = `scimtok_${crypto.randomUUID()}`;
  const prefix = raw.slice(0, SCIM_TOKEN_PREFIX.length + 6);
  const now = new Date().toISOString();
  await getDb()
    .prepare('INSERT INTO scim_tokens (id, team_id, name, token_hash, prefix, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, teamId, name, hashToken(raw), prefix, actorId, now);
  return { token: raw, dto: { id, name, prefix, createdAt: now, createdBy: actorId, createdByLabel: '', lastUsedAt: null } };
}

/** Revoca un token del workspace. Devuelve su nombre, o null si no era de este workspace o ya estaba revocado. */
export async function revokeScimToken(teamId: string, tokenId: string, actorId: string): Promise<string | null> {
  const row = (await getDb().prepare('SELECT name FROM scim_tokens WHERE id = ? AND team_id = ? AND revoked_at IS NULL').get(tokenId, teamId)) as
    | { name: string }
    | undefined;
  if (!row) return null;
  const res = await getDb()
    .prepare("UPDATE scim_tokens SET revoked_at = datetime('now'), revoked_by = ? WHERE id = ? AND team_id = ? AND revoked_at IS NULL")
    .run(actorId, tokenId, teamId);
  return res.changes > 0 ? row.name : null;
}

/**
 * El workspace de un token vivo, con quien lo creó. null si no existe, está
 * revocado, o quien lo creó ya no es owner ni admin de ese workspace.
 */
export async function authenticateScimToken(raw: string): Promise<ScimAuth | null> {
  if (!raw.startsWith(SCIM_TOKEN_PREFIX) || raw.length > 200) return null;
  const db = getDb();
  const row = (await db.prepare('SELECT * FROM scim_tokens WHERE token_hash = ? AND revoked_at IS NULL').get(hashToken(raw))) as
    | { id: string; team_id: string; name: string; created_by: string }
    | undefined;
  if (!row) return null;
  const team = await getTeamById(row.team_id);
  if (!team) return null;
  const role = await getMemberRole(team.id, row.created_by);
  if (role !== 'owner' && role !== 'admin') return null;
  await db.prepare("UPDATE scim_tokens SET last_used_at = datetime('now') WHERE id = ?").run(row.id);
  return { tokenId: row.id, tokenName: row.name, team, actorId: row.created_by, actorRole: role };
}
