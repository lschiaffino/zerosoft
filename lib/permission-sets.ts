/**
 * Conjuntos de permisos (docs/permissions-model.md): un nombre y una lista de
 * capacidades por app que owner y admins asignan a personas y a equipos del
 * workspace. Las capacidades de un member son las suyas más las de los
 * conjuntos asignados a él o a sus equipos (`getMembership`, lib/workspace.ts),
 * y como todas valen solo mientras usa la app.
 *
 * Reglas (las cuida la ruta, /api/teams/permission-sets):
 * - crear, editar, borrar y asignar: owner y admins.
 * - un admin solo arma, edita, asigna o desasigna conjuntos con capacidades de
 *   apps que puede dar (nadie da más de lo que tiene).
 * - se asignan a members (a un admin no le suman nada; un guest no tiene
 *   capacidades) y a equipos del workspace hechos en Miembros (no a los que
 *   sincroniza una app).
 * - sacar a alguien del workspace le saca sus asignaciones.
 */
import { getDb, type Db } from './db';
import { capabilityDef, parseCapabilities, serializeCapabilities, type Capability } from './capabilities';

export interface PermissionSet {
  id: string;
  name: string;
  caps: Capability[];
  people: string[];
  teams: string[];
  updatedAt: string;
}

export const MAX_SETS = 50;

function missingTable(err: unknown): boolean {
  return /no such table/i.test(String(err));
}

/** Conjuntos del workspace (team id), con a quién están asignados. */
export async function listPermissionSets(teamId: string, db: Db = getDb()): Promise<PermissionSet[]> {
  let sets: Array<{ id: string; name: string; caps: string; updated_at: string }>;
  let members: Array<{ set_id: string; subject_type: string; subject_id: string }>;
  try {
    sets = (await db.prepare('SELECT id, name, caps, updated_at FROM workspace_permission_sets WHERE team_id = ? ORDER BY name COLLATE NOCASE, id').all(teamId)) as typeof sets;
    members = (await db.prepare('SELECT set_id, subject_type, subject_id FROM workspace_permission_set_members WHERE team_id = ?').all(teamId)) as typeof members;
  } catch (err) {
    if (missingTable(err)) return [];
    throw err;
  }
  return sets.map((s) => ({
    id: s.id,
    name: s.name,
    caps: parseCapabilities(s.caps),
    people: members.filter((m) => m.set_id === s.id && m.subject_type === 'person').map((m) => m.subject_id),
    teams: members.filter((m) => m.set_id === s.id && m.subject_type === 'team').map((m) => m.subject_id),
    updatedAt: s.updated_at,
  }));
}

export async function getPermissionSet(teamId: string, id: string, db: Db = getDb()): Promise<PermissionSet | null> {
  return (await listPermissionSets(teamId, db)).find((s) => s.id === id) ?? null;
}

/** Apps de las capacidades de un conjunto (para el tope de quien lo toca). */
export function setApps(caps: readonly Capability[]): string[] {
  return [...new Set(caps.map((c) => capabilityDef(c).app))];
}

export async function createPermissionSet(teamId: string, name: string, caps: readonly string[], actorId: string, db: Db = getDb()): Promise<PermissionSet> {
  const id = `pset_${crypto.randomUUID()}`;
  await db.prepare('INSERT INTO workspace_permission_sets (id, team_id, name, caps, created_by) VALUES (?, ?, ?, ?, ?)').run(id, teamId, name, serializeCapabilities(caps), actorId);
  return (await getPermissionSet(teamId, id, db))!;
}

export async function updatePermissionSet(teamId: string, id: string, patch: { name?: string; caps?: readonly string[] }, db: Db = getDb()): Promise<boolean> {
  const cur = await getPermissionSet(teamId, id, db);
  if (!cur) return false;
  const res = await db
    .prepare("UPDATE workspace_permission_sets SET name = ?, caps = ?, updated_at = datetime('now') WHERE id = ? AND team_id = ?")
    .run(patch.name ?? cur.name, patch.caps ? serializeCapabilities(patch.caps) : serializeCapabilities(cur.caps), id, teamId);
  return res.changes > 0;
}

export async function deletePermissionSet(teamId: string, id: string, db: Db = getDb()): Promise<boolean> {
  await db.prepare('DELETE FROM workspace_permission_set_members WHERE set_id = ? AND team_id = ?').run(id, teamId);
  const res = await db.prepare('DELETE FROM workspace_permission_sets WHERE id = ? AND team_id = ?').run(id, teamId);
  return res.changes > 0;
}

/** Deja la lista de personas y equipos asignados tal cual (ya validada por la ruta). */
export async function setPermissionSetMembers(teamId: string, id: string, people: readonly string[], teams: readonly string[], db: Db = getDb()): Promise<void> {
  await db.prepare('DELETE FROM workspace_permission_set_members WHERE set_id = ? AND team_id = ?').run(id, teamId);
  for (const p of new Set(people)) {
    await db.prepare("INSERT OR IGNORE INTO workspace_permission_set_members (set_id, team_id, subject_type, subject_id) VALUES (?, ?, 'person', ?)").run(id, teamId, p);
  }
  for (const t of new Set(teams)) {
    await db.prepare("INSERT OR IGNORE INTO workspace_permission_set_members (set_id, team_id, subject_type, subject_id) VALUES (?, ?, 'team', ?)").run(id, teamId, t);
  }
  await db.prepare("UPDATE workspace_permission_sets SET updated_at = datetime('now') WHERE id = ? AND team_id = ?").run(id, teamId);
}

/** Saca a la persona de todos los conjuntos del workspace (al sacarla). */
export async function removePersonFromSets(teamId: string, userId: string, db: Db = getDb()): Promise<void> {
  try {
    await db.prepare("DELETE FROM workspace_permission_set_members WHERE team_id = ? AND subject_type = 'person' AND subject_id = ?").run(teamId, userId);
  } catch (err) {
    if (!missingTable(err)) throw err;
  }
}

/**
 * Capacidades que le dan sus conjuntos a una persona: los asignados a ella y
 * a sus equipos de Miembros. Sin las tablas (base vieja en un test), ninguna.
 */
export async function setCapabilitiesOf(team: { id: string; owner_id: string }, userId: string, db: Db = getDb()): Promise<Capability[]> {
  try {
    const rows = (await db
      .prepare(
        `SELECT s.caps FROM workspace_permission_sets s
         WHERE s.team_id = ? AND EXISTS (
           SELECT 1 FROM workspace_permission_set_members a WHERE a.set_id = s.id AND a.team_id = s.team_id AND (
             (a.subject_type = 'person' AND a.subject_id = ?)
             OR (a.subject_type = 'team' AND EXISTS (
               SELECT 1 FROM workspace_group_members m JOIN workspace_groups g ON g.id = m.group_id
               WHERE m.group_id = a.subject_id AND m.user_id = ? AND g.workspace_id = ? AND g.source = 'platform'))))`,
      )
      .all(team.id, userId, userId, team.owner_id)) as Array<{ caps: string }>;
    return parseCapabilities(rows.flatMap((r) => parseCapabilities(r.caps)));
  } catch (err) {
    if (missingTable(err)) return [];
    throw err;
  }
}
