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
 *   capacidades). Todavía no a equipos: a un equipo lo cambia cualquier admin
 *   (y algunas apps lo sincronizan), así que un admin con menos apps podría
 *   dar por ahí permisos de apps que no tiene. La tabla ya guarda el tipo
 *   'team' para cuando eso esté cubierto; hoy esas filas no cuentan.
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

/**
 * Cambia nombre y capacidades solo si el conjunto sigue con las capacidades
 * que vio quien lo cambia (`expectCaps`): dos cambios a la vez no se pisan, y
 * el tope que miró la ruta vale para lo que se escribe. false = cambió.
 */
export async function updatePermissionSet(
  teamId: string,
  id: string,
  patch: { name?: string; caps?: readonly string[] },
  expectCaps: readonly Capability[],
  db: Db = getDb(),
): Promise<boolean> {
  const cur = await getPermissionSet(teamId, id, db);
  if (!cur) return false;
  const res = await db
    .prepare("UPDATE workspace_permission_sets SET name = ?, caps = ?, updated_at = datetime('now') WHERE id = ? AND team_id = ? AND caps = ?")
    .run(patch.name ?? cur.name, patch.caps ? serializeCapabilities(patch.caps) : serializeCapabilities(cur.caps), id, teamId, serializeCapabilities(expectCaps));
  return res.changes > 0;
}

/** Borra el conjunto si sigue con las capacidades que vio quien lo borra. */
export async function deletePermissionSet(teamId: string, id: string, expectCaps: readonly Capability[], db: Db = getDb()): Promise<boolean> {
  const res = await db.prepare('DELETE FROM workspace_permission_sets WHERE id = ? AND team_id = ? AND caps = ?').run(id, teamId, serializeCapabilities(expectCaps));
  if (res.changes > 0) await db.prepare('DELETE FROM workspace_permission_set_members WHERE set_id = ? AND team_id = ?').run(id, teamId);
  return res.changes > 0;
}

/**
 * Deja la lista de personas asignadas (ya validada por la ruta). Cada alta se
 * escribe solo si el conjunto sigue con `expectCaps` y la persona sigue siendo
 * member en ese momento: si algo cambió en el medio, no se suma y devuelve false.
 */
export async function setPermissionSetMembers(teamId: string, id: string, people: readonly string[], expectCaps: readonly Capability[], db: Db = getDb()): Promise<boolean> {
  const caps = serializeCapabilities(expectCaps);
  let ok = true;
  const keep = [...new Set(people)];
  const current = (await db.prepare("SELECT subject_id FROM workspace_permission_set_members WHERE set_id = ? AND team_id = ? AND subject_type = 'person'").all(id, teamId)) as Array<{ subject_id: string }>;
  for (const r of current) {
    if (!keep.includes(r.subject_id)) await db.prepare("DELETE FROM workspace_permission_set_members WHERE set_id = ? AND team_id = ? AND subject_type = 'person' AND subject_id = ?").run(id, teamId, r.subject_id);
  }
  // Filas de equipo (de antes o a mano) no se usan: se limpian.
  await db.prepare("DELETE FROM workspace_permission_set_members WHERE set_id = ? AND team_id = ? AND subject_type <> 'person'").run(id, teamId);
  for (const p of keep) {
    const res = await db
      .prepare(
        `INSERT OR IGNORE INTO workspace_permission_set_members (set_id, team_id, subject_type, subject_id)
         SELECT ?, ?, 'person', ?
         WHERE EXISTS (SELECT 1 FROM workspace_permission_sets WHERE id = ? AND team_id = ? AND caps = ?)
           AND EXISTS (SELECT 1 FROM team_members WHERE team_id = ? AND user_id = ? AND role = 'member')`,
      )
      .run(id, teamId, p, id, teamId, caps, teamId, p);
    if (res.changes === 0 && !current.some((r) => r.subject_id === p)) ok = false;
  }
  await db.prepare("UPDATE workspace_permission_sets SET updated_at = datetime('now') WHERE id = ? AND team_id = ?").run(id, teamId);
  return ok;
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
 * Capacidades que le dan sus conjuntos a una persona (los asignados a ella).
 * Sin las tablas (base vieja en un test), ninguna.
 */
export async function setCapabilitiesOf(team: { id: string }, userId: string, db: Db = getDb()): Promise<Capability[]> {
  try {
    const rows = (await db
      .prepare(
        `SELECT s.caps FROM workspace_permission_sets s
         WHERE s.team_id = ? AND EXISTS (
           SELECT 1 FROM workspace_permission_set_members a
           WHERE a.set_id = s.id AND a.team_id = s.team_id AND a.subject_type = 'person' AND a.subject_id = ?)`,
      )
      .all(team.id, userId)) as Array<{ caps: string }>;
    return parseCapabilities(rows.flatMap((r) => parseCapabilities(r.caps)));
  } catch (err) {
    if (missingTable(err)) return [];
    throw err;
  }
}
