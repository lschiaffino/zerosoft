// SPDX-License-Identifier: LicenseRef-Zerosoft-EE
// Copyright (c) 2026 Zerosoft. Licensed under the Zerosoft Enterprise License (ee/LICENSE).

import { getDb, getUserByEmail, normalizeEmail, upsertUser, type TeamRow } from '@/lib/db';
import { canManageRole } from '@/lib/roles';
import { addMember, getMemberRole, setMemberApps, setMemberRole } from '@/lib/teams';
import { canUseApp, emailDomain, getMembership, joinSettings, parseDomains, updateWorkspace, workspaceModeOf } from '@/lib/workspace';
import { audit, deactivateMember, forgetDeactivated, getDeactivated, reactivateMember, snapshotMember, transferStuff } from '@/lib/workspace-admin';
import { setPersonGroups } from '@/lib/workspace-groups';
import {
  accountEmailOf,
  applyPatch,
  listResponse,
  pageOf,
  parseFilter,
  ScimError,
  stateFromResource,
  userResource,
  type ScimFilter,
  type ScimState,
  type ScimUserView,
} from './protocol';
import type { ScimAuth } from './tokens';

/**
 * Personas del workspace vistas como SCIM Users.
 *
 * - La ficha SCIM (scim_users) da un id estable al IdP y guarda lo que manda
 *   (userName, externalId, nombres). La membresía sigue en team_members.
 * - `active` = es persona del workspace (owner, admin o member; un guest no).
 * - Alta: solo emails de los dominios del workspace (Ajustes › Workspace ›
 *   Dominios). Crea la cuenta si no existe y la suma como member con las apps
 *   de "unirse por dominio". Nunca da admin.
 * - Baja (`active: false` o DELETE): desactivar, como en Ajustes › Miembros:
 *   corta el acceso y guarda rol, apps y equipos para reactivar. No se borra
 *   nada de lo que la persona hizo. El owner no se puede desactivar.
 * - Cambio de email: la cuenta es la del email (se entra con Google), así que
 *   la ficha pasa a la cuenta del email nuevo: misma membresía, sus issues de
 *   Track y registros del CRM pasan a esa cuenta y la vieja queda desactivada.
 *   Nunca se reescribe el email de una cuenta (podría ser de otra persona en
 *   otro workspace).
 * - Quien creó el token pone el techo: un admin no desactiva ni mueve a otro admin.
 */

interface Row {
  id: string;
  team_id: string;
  user_id: string;
  user_name: string;
  email: string | null;
  external_id: string | null;
  given_name: string | null;
  family_name: string | null;
  display_name: string | null;
  created_at: string;
  updated_at: string;
  account_email: string;
}

const SELECT_ROWS = `SELECT s.*, u.email AS account_email FROM scim_users s JOIN users u ON u.id = s.user_id`;

function now(): string {
  return new Date().toISOString();
}

function newId(): string {
  return crypto.randomUUID();
}

/** Toda persona del workspace (owner, admins, members) tiene ficha SCIM: así el IdP la encuentra con `userName eq`. */
export async function adoptMembers(team: TeamRow): Promise<void> {
  const ts = now();
  const people = (await getDb()
    .prepare(
      `SELECT u.id, u.email FROM users u
       WHERE (u.id = ? OR u.id IN (SELECT user_id FROM team_members WHERE team_id = ? AND role != 'guest'))
         AND NOT EXISTS (SELECT 1 FROM scim_users s WHERE s.team_id = ? AND s.user_id = u.id)`,
    )
    .all(team.owner_id, team.id, team.id)) as Array<{ id: string; email: string }>;
  for (const p of people) {
    await getDb()
      .prepare('INSERT OR IGNORE INTO scim_users (id, team_id, user_id, user_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(newId(), team.id, p.id, p.email, ts, ts);
  }
}

async function activeIds(team: TeamRow): Promise<Set<string>> {
  const rows = (await getDb().prepare("SELECT user_id FROM team_members WHERE team_id = ? AND role != 'guest'").all(team.id)) as Array<{ user_id: string }>;
  return new Set([team.owner_id, ...rows.map((r) => r.user_id)]);
}

async function isActive(team: TeamRow, userId: string): Promise<boolean> {
  const role = await getMemberRole(team.id, userId);
  return role !== null && role !== 'guest';
}

function stateOf(row: Row, active: boolean): ScimState {
  return {
    userName: row.user_name,
    email: row.email,
    externalId: row.external_id,
    givenName: row.given_name,
    familyName: row.family_name,
    displayName: row.display_name,
    active,
  };
}

function viewOf(row: Row, active: boolean): ScimUserView {
  return { id: row.id, state: stateOf(row, active), accountEmail: row.account_email, createdAt: row.created_at, updatedAt: row.updated_at };
}

async function rowById(team: TeamRow, id: string): Promise<Row | null> {
  return ((await getDb().prepare(`${SELECT_ROWS} WHERE s.team_id = ? AND s.id = ?`).get(team.id, id)) as Row | undefined) ?? null;
}

async function rowByUser(team: TeamRow, userId: string): Promise<Row | null> {
  return ((await getDb().prepare(`${SELECT_ROWS} WHERE s.team_id = ? AND s.user_id = ?`).get(team.id, userId)) as Row | undefined) ?? null;
}

async function userNameTaken(team: TeamRow, userName: string, exceptId: string | null): Promise<boolean> {
  const row = await getDb()
    .prepare('SELECT 1 AS x FROM scim_users WHERE team_id = ? AND lower(user_name) = lower(?) AND id IS NOT ?')
    .get(team.id, userName, exceptId);
  return Boolean(row);
}

function requireDomain(team: TeamRow, email: string): void {
  const domains = parseDomains(team.allowed_domains);
  if (domains.includes(emailDomain(email))) return;
  throw new ScimError(
    400,
    `Only emails at the workspace's domains can be added (${domains.join(', ') || 'none set'}). Add the domain in Settings, Workspace, Domains.`,
    'invalidValue',
  );
}

function displayOf(s: ScimState): string | null {
  return s.displayName || [s.givenName, s.familyName].filter(Boolean).join(' ') || null;
}

function via(auth: ScimAuth) {
  return { via: 'scim', token: auth.tokenName };
}

async function emailOf(userId: string): Promise<string> {
  const row = (await getDb().prepare('SELECT email FROM users WHERE id = ?').get(userId)) as { email: string } | undefined;
  return row?.email ?? '';
}

/** Suma a la persona (o la reactiva) como parte del workspace. */
async function activate(auth: ScimAuth, userId: string): Promise<void> {
  const { team } = auth;
  const role = await getMemberRole(team.id, userId);
  if (role && role !== 'guest') return;
  const email = await emailOf(userId);
  const apps = joinSettings(team).apps;
  if (role === 'guest') {
    // Un guest que el IdP da de alta pasa a member (con las apps de "unirse por dominio").
    requireDomain(team, email);
    await setMemberRole(team.id, userId, 'member');
    await setMemberApps(team.id, userId, apps);
    await audit({ teamId: team.id, actorId: auth.actorId, targetId: userId, targetLabel: email, action: 'scim.add', after: { role: 'member', apps, from: 'guest', ...via(auth) } });
  } else {
    const snap = await getDeactivated(team.id, userId);
    if (snap && snap.role !== 'guest') {
      if (!canManageRole(auth.actorRole, snap.role)) throw new ScimError(403, 'This token was created by an admin and cannot reactivate another admin.');
      await reactivateMember(team, userId, snap, auth.actorId);
      await audit({ teamId: team.id, actorId: auth.actorId, targetId: userId, targetLabel: email, action: 'member.reactivate', after: { ...snap, ...via(auth) } });
    } else {
      requireDomain(team, email);
      await addMember(team.id, userId, 'member', { apps, invitedBy: auth.actorId });
      if (snap) await forgetDeactivated(team.id, userId);
      await audit({ teamId: team.id, actorId: auth.actorId, targetId: userId, targetLabel: email, action: 'scim.add', after: { role: 'member', apps, ...via(auth) } });
    }
  }
  // Que entre directo a este workspace la primera vez (salvo que ya trabaje en otro).
  await getDb().prepare('UPDATE users SET active_team_id = ? WHERE id = ? AND active_team_id IS NULL').run(team.id, userId);
  if (workspaceModeOf(team) === 'personal') await updateWorkspace(team.id, { mode: 'team' });
}

/** Desactiva (como en Ajustes › Miembros): corta el acceso y guarda la ficha para reactivar. */
async function deactivate(auth: ScimAuth, userId: string): Promise<void> {
  const { team } = auth;
  const role = await getMemberRole(team.id, userId);
  if (!role || role === 'guest') return;
  if (role === 'owner') throw new ScimError(400, "The workspace owner can't be deactivated. Transfer the workspace first.", 'mutability');
  if (!canManageRole(auth.actorRole, role)) throw new ScimError(403, 'This token was created by an admin and cannot deactivate another admin.');
  const snap = await deactivateMember(team, userId, auth.actorId);
  await audit({ teamId: team.id, actorId: auth.actorId, targetId: userId, targetLabel: await emailOf(userId), action: 'member.remove', before: snap ?? { role }, after: via(auth) });
}

/** Pasa la ficha a la cuenta de otro email. Si la persona estaba activa, la cuenta nueva queda con su rol, apps y equipos. */
async function moveToEmail(auth: ScimAuth, row: Row, email: string): Promise<string> {
  const { team } = auth;
  const role = await getMemberRole(team.id, row.user_id);
  if (role === 'owner') throw new ScimError(400, "The workspace owner's email can't change through SCIM.", 'mutability');
  if (role && role !== 'guest' && !canManageRole(auth.actorRole, role)) throw new ScimError(403, 'This token was created by an admin and cannot change another admin.');
  requireDomain(team, email);
  const existing = await getUserByEmail(email);
  if (existing) {
    if (existing.id === team.owner_id || (await rowByUser(team, existing.id)) || (await isActive(team, existing.id))) {
      throw new ScimError(409, 'Another person in this workspace already has that email.', 'uniqueness');
    }
  }
  const target = existing ?? (await upsertUser({ email, name: displayOf(stateOf(row, false)) }));
  const wasActive = role !== null && role !== 'guest';
  if (wasActive) {
    const snap = await snapshotMember(team, row.user_id);
    const m = await getMembership(team, row.user_id);
    if (snap && snap.role !== 'guest') {
      if ((await getMemberRole(team.id, target.id)) === 'guest') {
        await setMemberRole(team.id, target.id, snap.role);
        await setMemberApps(team.id, target.id, snap.apps);
      } else {
        await addMember(team.id, target.id, snap.role, { apps: snap.apps, invitedBy: auth.actorId });
      }
      if (snap.groupIds.length) await setPersonGroups(team.owner_id, target.id, snap.groupIds);
      await forgetDeactivated(team.id, target.id);
      await transferStuff(team, row.user_id, target.id, { track: Boolean(m && canUseApp(m, 'track')), crm: Boolean(m && canUseApp(m, 'crm')) });
      await deactivateMember(team, row.user_id, auth.actorId);
      await getDb().prepare('UPDATE users SET active_team_id = ? WHERE id = ? AND active_team_id IS NULL').run(team.id, target.id);
    }
  }
  await getDb().prepare('UPDATE scim_users SET user_id = ? WHERE id = ? AND team_id = ?').run(target.id, row.id, team.id);
  await audit({
    teamId: team.id,
    actorId: auth.actorId,
    targetId: target.id,
    targetLabel: email,
    action: 'scim.update',
    before: { email: row.account_email, userId: row.user_id },
    after: { email, userId: target.id, ...via(auth) },
  });
  return target.id;
}

/** Lleva a la persona al estado que pide el IdP y guarda la ficha. */
async function applyState(auth: ScimAuth, row: Row, next: ScimState): Promise<Row> {
  const { team } = auth;
  const email = accountEmailOf(next);
  if (!email) throw new ScimError(400, 'userName or emails must hold an email address.', 'invalidValue');
  if (await userNameTaken(team, next.userName, row.id)) throw new ScimError(409, 'Another user already has that userName.', 'uniqueness');
  let userId = row.user_id;
  if (normalizeEmail(email) !== normalizeEmail(row.account_email)) userId = await moveToEmail(auth, row, normalizeEmail(email));
  const active = await isActive(team, userId);
  if (next.active && !active) await activate(auth, userId);
  if (!next.active && active) await deactivate(auth, userId);
  await getDb()
    .prepare(
      `UPDATE scim_users SET user_name = ?, email = ?, external_id = ?, given_name = ?, family_name = ?, display_name = ?, updated_at = ?
       WHERE id = ? AND team_id = ?`,
    )
    .run(next.userName, next.email, next.externalId, next.givenName, next.familyName, next.displayName, now(), row.id, team.id);
  // El nombre de la cuenta solo se completa si está vacío: lo que la persona puso en zerosoft no se pisa.
  const name = displayOf(next);
  if (name) await getDb().prepare("UPDATE users SET name = ? WHERE id = ? AND (name IS NULL OR name = '')").run(name.slice(0, 120), userId);
  return (await rowById(team, row.id))!;
}

// ---------- Operaciones ----------

function matches(row: Row, active: boolean, f: ScimFilter): boolean {
  const eq = (a: string | null | undefined) => (a ?? '').toLowerCase() === f.value.toLowerCase();
  switch (f.attr) {
    case 'userName':
      return eq(row.user_name);
    case 'externalId':
      return (row.external_id ?? '') === f.value;
    case 'id':
      return row.id === f.value;
    case 'email':
      return eq(row.account_email) || eq(row.email);
    case 'displayName':
      return eq(row.display_name) || eq([row.given_name, row.family_name].filter(Boolean).join(' '));
    case 'active':
      return String(active) === f.value;
  }
}

export async function listUsers(auth: ScimAuth, params: URLSearchParams, base: string) {
  const filter = parseFilter(params.get('filter'));
  const { start, count } = pageOf(params);
  await adoptMembers(auth.team);
  const active = await activeIds(auth.team);
  const rows = (await getDb().prepare(`${SELECT_ROWS} WHERE s.team_id = ? ORDER BY s.created_at, s.rowid`).all(auth.team.id)) as Row[];
  const shown = rows.filter((r) => !filter || matches(r, active.has(r.user_id), filter));
  return listResponse(
    shown.map((r) => userResource(viewOf(r, active.has(r.user_id)), base)),
    start,
    count,
  );
}

export async function getUser(auth: ScimAuth, id: string, base: string) {
  await adoptMembers(auth.team);
  const row = await rowById(auth.team, id);
  if (!row) throw new ScimError(404, `User ${id} not found.`);
  return userResource(viewOf(row, await isActive(auth.team, row.user_id)), base);
}

export async function createUser(auth: ScimAuth, body: unknown, base: string) {
  const { team } = auth;
  const next = stateFromResource(body);
  const raw = accountEmailOf(next);
  if (!raw) throw new ScimError(400, 'userName or emails must hold an email address.', 'invalidValue');
  const email = normalizeEmail(raw);
  if (await userNameTaken(team, next.userName, null)) throw new ScimError(409, 'A user with that userName already exists.', 'uniqueness');
  const existing = await getUserByEmail(email);
  if (existing) {
    if ((await rowByUser(team, existing.id)) || (await isActive(team, existing.id))) {
      throw new ScimError(409, 'That person is already in the workspace. Find them with filter=userName eq "…".', 'uniqueness');
    }
  }
  // Reactivar a alguien que ya fue parte no pide el dominio; sumar a alguien nuevo, sí.
  const snap = existing ? await getDeactivated(team.id, existing.id) : null;
  if (!(snap && snap.role !== 'guest')) requireDomain(team, email);
  const account = existing ?? (await upsertUser({ email, name: displayOf(next) }));
  const ts = now();
  const id = newId();
  await getDb()
    .prepare(
      `INSERT INTO scim_users (id, team_id, user_id, user_name, email, external_id, given_name, family_name, display_name, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, team.id, account.id, next.userName, next.email, next.externalId, next.givenName, next.familyName, next.displayName, ts, ts);
  try {
    if (next.active) await activate(auth, account.id);
  } catch (err) {
    // Si no se pudo sumar, la ficha no queda a medias.
    await getDb().prepare('DELETE FROM scim_users WHERE id = ?').run(id);
    throw err;
  }
  const name = displayOf(next);
  if (name) await getDb().prepare("UPDATE users SET name = ? WHERE id = ? AND (name IS NULL OR name = '')").run(name.slice(0, 120), account.id);
  const row = (await rowById(team, id))!;
  return userResource(viewOf(row, await isActive(team, row.user_id)), base);
}

async function existingRow(auth: ScimAuth, id: string): Promise<Row> {
  await adoptMembers(auth.team);
  const row = await rowById(auth.team, id);
  if (!row) throw new ScimError(404, `User ${id} not found.`);
  return row;
}

export async function replaceUser(auth: ScimAuth, id: string, body: unknown, base: string) {
  const row = await existingRow(auth, id);
  const current = stateOf(row, await isActive(auth.team, row.user_id));
  const saved = await applyState(auth, row, stateFromResource(body, current));
  return userResource(viewOf(saved, await isActive(auth.team, saved.user_id)), base);
}

export async function patchUser(auth: ScimAuth, id: string, body: unknown, base: string) {
  const row = await existingRow(auth, id);
  const current = stateOf(row, await isActive(auth.team, row.user_id));
  const saved = await applyState(auth, row, applyPatch(current, body));
  return userResource(viewOf(saved, await isActive(auth.team, saved.user_id)), base);
}

/** DELETE: desactiva y olvida la ficha SCIM. La cuenta y lo que hizo quedan; un admin la puede reactivar desde Miembros. */
export async function deleteUser(auth: ScimAuth, id: string): Promise<void> {
  const row = await existingRow(auth, id);
  await deactivate(auth, row.user_id);
  await getDb().prepare('DELETE FROM scim_users WHERE id = ? AND team_id = ?').run(row.id, auth.team.id);
}
