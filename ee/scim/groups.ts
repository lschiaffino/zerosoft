// SPDX-License-Identifier: LicenseRef-Zerosoft-EE
// Copyright (c) 2026 Zerosoft. Licensed under the Zerosoft Enterprise License (ee/LICENSE).

import { getDb, type TeamRow } from '@/lib/db';
import { addProjectAccess, removeProjectAccess } from '@/lib/track-access';
import { recordAudit } from '@/lib/track-audit';
import { createProject, updateProject } from '@/lib/track-data';
import { removeFromPrivateTeam } from '@/lib/track-team-roles';
import {
  applyGroupPatch,
  groupFromResource,
  groupResource,
  parseGroupFilter,
  wantsMembers,
  type ScimGroupFilter,
  type ScimGroupState,
  type ScimGroupView,
} from './group-protocol';
import { pageOf, ScimError, SCIM_LIST_SCHEMA } from './protocol';
import type { ScimAuth } from './tokens';
import { adoptMembers } from './users';

/**
 * SCIM Groups como teams de Track del workspace.
 *
 * - El id SCIM del grupo es el id del team. scim_groups marca qué teams maneja
 *   el IdP (y su externalId); /Groups lista solo esos.
 * - Crear: si ya hay un team activo del workspace con ese nombre que el IdP
 *   todavía no maneja, se vincula ese (así se migra sin duplicar). Si no, se
 *   crea un team privado: la pertenencia que manda el IdP es la que decide
 *   quién lo ve. Un team existente que se vincula conserva su visibilidad.
 * - Miembros: track_project_access, con ids SCIM de Users de este workspace.
 *   Solo entran personas activas del workspace (no guests); ids de otro
 *   workspace o desconocidos se ignoran.
 * - Borrar el grupo: el team queda con sus issues y sus miembros, solo deja de
 *   estar vinculado al IdP (y sale de /Groups). Se puede volver a vincular con
 *   un POST del mismo nombre.
 * - Cada cambio queda en el audit log de Track con `via: 'scim'`, a nombre de
 *   quien creó el token.
 */

interface GroupRow {
  project_id: string;
  team_id: string;
  external_id: string | null;
  created_at: string;
  updated_at: string;
  name: string;
  visibility: string | null;
}

const SELECT_GROUPS = `SELECT g.project_id, g.team_id, g.external_id, g.created_at, g.updated_at, p.name, p.visibility
  FROM scim_groups g JOIN track_projects p ON p.id = g.project_id AND p.team_id = g.team_id`;

function now(): string {
  return new Date().toISOString();
}

async function groupRows(team: TeamRow): Promise<GroupRow[]> {
  return (await getDb().prepare(`${SELECT_GROUPS} WHERE g.team_id = ? ORDER BY g.created_at, g.rowid`).all(team.id)) as GroupRow[];
}

async function groupRow(team: TeamRow, id: string): Promise<GroupRow | null> {
  return ((await getDb().prepare(`${SELECT_GROUPS} WHERE g.team_id = ? AND g.project_id = ?`).get(team.id, id)) as GroupRow | undefined) ?? null;
}

/** Miembros de los teams (ids SCIM de User y email), solo personas con ficha SCIM en este workspace. */
async function membersOf(team: TeamRow, projectIds: string[]): Promise<Map<string, Array<{ id: string; display: string; userId: string }>>> {
  const out = new Map<string, Array<{ id: string; display: string; userId: string }>>();
  for (const id of projectIds) out.set(id, []);
  if (!projectIds.length) return out;
  const rows = (await getDb()
    .prepare(
      `SELECT a.project_id, s.id AS scim_id, u.id AS user_id, u.email FROM track_project_access a
       JOIN scim_users s ON s.user_id = a.user_id AND s.team_id = ?
       JOIN users u ON u.id = a.user_id
       WHERE a.project_id IN (${projectIds.map(() => '?').join(', ')})
       ORDER BY u.email`,
    )
    .all(team.id, ...projectIds)) as Array<{ project_id: string; scim_id: string; user_id: string; email: string }>;
  for (const r of rows) out.get(r.project_id)?.push({ id: r.scim_id, display: r.email, userId: r.user_id });
  return out;
}

function viewOf(row: GroupRow, members: Array<{ id: string; display: string }>): ScimGroupView {
  return {
    id: row.project_id,
    displayName: row.name,
    externalId: row.external_id,
    members: members.map((m) => ({ id: m.id, display: m.display })),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function matches(row: GroupRow, f: ScimGroupFilter): boolean {
  if (f.attr === 'id') return row.project_id === f.value;
  if (f.attr === 'externalId') return (row.external_id ?? '') === f.value;
  return row.name.toLowerCase() === f.value.toLowerCase();
}

/** Ids SCIM de Users → cuentas activas de este workspace (owner, admin o member). Lo demás se ignora. */
async function resolveMembers(team: TeamRow, scimIds: string[]): Promise<string[]> {
  if (!scimIds.length) return [];
  const rows = (await getDb()
    .prepare(
      `SELECT s.user_id FROM scim_users s
       WHERE s.team_id = ? AND s.id IN (${scimIds.map(() => '?').join(', ')})
         AND (s.user_id = ? OR EXISTS (SELECT 1 FROM team_members m WHERE m.team_id = s.team_id AND m.user_id = s.user_id AND m.role != 'guest'))`,
    )
    .all(team.id, ...scimIds, team.owner_id)) as Array<{ user_id: string }>;
  return [...new Set(rows.map((r) => r.user_id))];
}

function audit(auth: ScimAuth, row: { project_id: string; name: string }, action: string, entityType: 'project' | 'access', entityId: string, data?: Record<string, unknown>) {
  return recordAudit({
    workspaceId: auth.team.id,
    actorId: auth.actorId,
    via: 'scim',
    action,
    entityType,
    entityId,
    entityLabel: row.name,
    projectId: row.project_id,
    data: { ...data, token: auth.tokenName },
  });
}

/** Deja la pertenencia del team igual a la que manda el IdP (solo entre personas con ficha SCIM). */
async function syncMembers(auth: ScimAuth, row: GroupRow, wantedScimIds: string[]): Promise<void> {
  const { team } = auth;
  await adoptMembers(team);
  const wanted = new Set(await resolveMembers(team, wantedScimIds));
  const current = new Set(((await membersOf(team, [row.project_id])).get(row.project_id) ?? []).map((m) => m.userId));
  for (const userId of wanted) {
    if (current.has(userId)) continue;
    await addProjectAccess(row.project_id, userId, auth.actorId);
    await audit(auth, row, 'access.member_added', 'access', userId);
  }
  for (const userId of current) {
    if (wanted.has(userId)) continue;
    await removeProjectAccess(row.project_id, userId);
    // En un team privado, quien sale deja también de ser dueño (como al sacarlo desde Track).
    if (row.visibility === 'private') await removeFromPrivateTeam(row.project_id, userId);
    await audit(auth, row, 'access.member_removed', 'access', userId);
  }
}

async function nameTaken(team: TeamRow, name: string, exceptId: string | null): Promise<boolean> {
  const row = await getDb()
    .prepare(
      `SELECT 1 AS x FROM scim_groups g JOIN track_projects p ON p.id = g.project_id AND p.team_id = g.team_id
       WHERE g.team_id = ? AND lower(p.name) = lower(?) AND g.project_id IS NOT ?`,
    )
    .get(team.id, name, exceptId);
  return Boolean(row);
}

async function viewById(auth: ScimAuth, id: string): Promise<ScimGroupView> {
  const row = await groupRow(auth.team, id);
  if (!row) throw new ScimError(404, `Group ${id} not found.`);
  return viewOf(row, (await membersOf(auth.team, [row.project_id])).get(row.project_id) ?? []);
}

async function existing(auth: ScimAuth, id: string): Promise<GroupRow> {
  const row = await groupRow(auth.team, id);
  if (!row) throw new ScimError(404, `Group ${id} not found.`);
  return row;
}

async function currentState(auth: ScimAuth, row: GroupRow): Promise<ScimGroupState> {
  await adoptMembers(auth.team);
  const members = (await membersOf(auth.team, [row.project_id])).get(row.project_id) ?? [];
  return { displayName: row.name, externalId: row.external_id, members: members.map((m) => m.id) };
}

/** Lleva el team al estado que pide el IdP: nombre, externalId y miembros. */
async function applyState(auth: ScimAuth, row: GroupRow, next: ScimGroupState): Promise<void> {
  const { team } = auth;
  if (next.displayName !== row.name) {
    if (await nameTaken(team, next.displayName, row.project_id)) throw new ScimError(409, 'Another group already has that displayName.', 'uniqueness');
    await updateProject(row.project_id, { name: next.displayName });
    await audit(auth, row, 'project.updated', 'project', row.project_id, { name: { from: row.name, to: next.displayName } });
  }
  await getDb()
    .prepare('UPDATE scim_groups SET external_id = ?, updated_at = ? WHERE project_id = ? AND team_id = ?')
    .run(next.externalId, now(), row.project_id, team.id);
  await syncMembers(auth, { ...row, name: next.displayName }, next.members);
}

// ---------- Operaciones ----------

export async function listGroups(auth: ScimAuth, params: URLSearchParams, base: string) {
  const filter = parseGroupFilter(params.get('filter'));
  const { start, count } = pageOf(params);
  const withMembers = wantsMembers(params);
  await adoptMembers(auth.team);
  const rows = (await groupRows(auth.team)).filter((r) => !filter || matches(r, filter));
  const page = rows.slice(start - 1, start - 1 + count);
  const members = withMembers ? await membersOf(auth.team, page.map((r) => r.project_id)) : new Map();
  const resources = page.map((r) => groupResource(viewOf(r, members.get(r.project_id) ?? []), base, withMembers));
  return { schemas: [SCIM_LIST_SCHEMA], totalResults: rows.length, startIndex: start, itemsPerPage: resources.length, Resources: resources };
}

export async function getGroup(auth: ScimAuth, id: string, params: URLSearchParams, base: string) {
  await adoptMembers(auth.team);
  return groupResource(await viewById(auth, id), base, wantsMembers(params));
}

export async function createGroup(auth: ScimAuth, body: unknown, base: string) {
  const { team } = auth;
  const next = groupFromResource(body);
  if (await nameTaken(team, next.displayName, null)) {
    throw new ScimError(409, 'A group with that displayName already exists. Find it with filter=displayName eq "…".', 'uniqueness');
  }
  // Un team activo del workspace con ese nombre que el IdP todavía no maneja: se vincula.
  const match = (await getDb()
    .prepare(
      `SELECT p.id FROM track_projects p
       WHERE p.team_id = ? AND p.status = 'active' AND lower(p.name) = lower(?)
         AND NOT EXISTS (SELECT 1 FROM scim_groups g WHERE g.project_id = p.id)
       ORDER BY p.created_at, p.rowid LIMIT 1`,
    )
    .get(team.id, next.displayName)) as { id: string } | undefined;
  let projectId: string;
  let linked = false;
  if (match) {
    projectId = match.id;
    linked = true;
  } else {
    const created = await createProject(auth.actorId, team.id, { name: next.displayName });
    // Privado y sin quien creó el token adentro: lo ven las personas del grupo (y los admins, desde Acceso).
    await getDb().prepare("UPDATE track_projects SET visibility = 'private' WHERE id = ?").run(created.id);
    projectId = created.id;
  }
  const ts = now();
  const ins = await getDb()
    .prepare('INSERT OR IGNORE INTO scim_groups (project_id, team_id, external_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run(projectId, team.id, next.externalId, ts, ts);
  if (ins.changes === 0) throw new ScimError(409, 'A group with that displayName already exists.', 'uniqueness');
  const row = (await groupRow(team, projectId))!;
  await audit(auth, row, linked ? 'project.updated' : 'project.created', 'project', projectId, { linked: 'scim', ...(next.externalId ? { externalId: next.externalId } : {}) });
  await syncMembers(auth, row, next.members);
  return groupResource(await viewById(auth, projectId), base);
}

export async function replaceGroup(auth: ScimAuth, id: string, body: unknown, base: string) {
  const row = await existing(auth, id);
  await applyState(auth, row, groupFromResource(body));
  return groupResource(await viewById(auth, id), base);
}

export async function patchGroup(auth: ScimAuth, id: string, body: unknown, base: string) {
  const row = await existing(auth, id);
  await applyState(auth, row, applyGroupPatch(await currentState(auth, row), body));
  return groupResource(await viewById(auth, id), base);
}

/** DELETE: el team, sus issues y sus miembros quedan; solo se desvincula del IdP. */
export async function deleteGroup(auth: ScimAuth, id: string): Promise<void> {
  const row = await existing(auth, id);
  await getDb().prepare('DELETE FROM scim_groups WHERE project_id = ? AND team_id = ?').run(row.project_id, auth.team.id);
  await audit(auth, row, 'project.updated', 'project', row.project_id, { linked: 'none' });
}
