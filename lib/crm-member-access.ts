/**
 * CRM: excepciones por persona a qué ven, editan y borran los members. Server-only.
 *
 * El admin elige en CRM › Ajustes › Acceso un nivel para todos los members
 * (crm_settings.member_visibility, member_edit, member_delete) y, como los
 * permisos por usuario de HubSpot, puede darle a una persona otro nivel para
 * ver, para editar o para borrar (crm_member_access; NULL = el de todos).
 * Owners y admins siguen viendo y haciendo todo: una excepción solo cuenta
 * mientras la persona es member.
 *
 * Este módulo no importa crm-visibility ni crm-record-access (los dos lo usan),
 * así que repite las dos normalizaciones.
 */
import { getDb, type Db } from './db';

export type AccessVisibility = 'all' | 'team' | 'mine';
export type AccessWriteLevel = 'all' | 'team' | 'mine' | 'none';

export const ACCESS_VISIBILITIES: readonly AccessVisibility[] = ['all', 'team', 'mine'];
export const ACCESS_WRITE_LEVELS: readonly AccessWriteLevel[] = ['all', 'team', 'mine', 'none'];

export interface PersonAccess {
  visibility: AccessVisibility;
  edit: AccessWriteLevel;
  delete: AccessWriteLevel;
}

/** Excepción de una persona: null en un campo = el nivel de todos los members. */
export interface MemberAccessOverride {
  personId: string;
  visibility: AccessVisibility | null;
  edit: AccessWriteLevel | null;
  delete: AccessWriteLevel | null;
}

export type MemberAccessPatch = Partial<Omit<MemberAccessOverride, 'personId'>>;

function visibilityOf(v: unknown): AccessVisibility | null {
  return v === 'all' || v === 'team' || v === 'mine' ? v : null;
}

function writeLevelOf(v: unknown): AccessWriteLevel | null {
  return typeof v === 'string' && (ACCESS_WRITE_LEVELS as readonly string[]).includes(v) ? (v as AccessWriteLevel) : null;
}

interface AccessRow {
  member_visibility: string | null;
  member_edit: string | null;
  member_delete: string | null;
  visibility: string | null;
  edit_level: string | null;
  delete_level: string | null;
}

/** Niveles de una persona por separado: su excepción (null = no tiene) y los de todos los members. */
export interface PersonAccessParts {
  visibility: AccessVisibility;
  override: { edit: AccessWriteLevel | null; delete: AccessWriteLevel | null };
  member: { edit: AccessWriteLevel; delete: AccessWriteLevel };
}

/** Una sola consulta: lo que ve la persona, su excepción para editar y borrar, y el nivel de todos. */
export async function getPersonAccessParts(workspaceId: string, personId: string, db: Db = getDb()): Promise<PersonAccessParts> {
  const row = (await db
    .prepare(
      `SELECT s.member_visibility, s.member_edit, s.member_delete, a.visibility, a.edit_level, a.delete_level
       FROM (SELECT ? AS ws, ? AS person) w
       LEFT JOIN crm_settings s ON s.user_id = w.ws
       LEFT JOIN crm_member_access a ON a.user_id = w.ws AND a.person_id = w.person`,
    )
    .get(workspaceId, personId)) as AccessRow | undefined;
  return {
    visibility: visibilityOf(row?.visibility) ?? visibilityOf(row?.member_visibility) ?? 'all',
    override: { edit: writeLevelOf(row?.edit_level), delete: writeLevelOf(row?.delete_level) },
    member: { edit: writeLevelOf(row?.member_edit) ?? 'all', delete: writeLevelOf(row?.member_delete) ?? 'all' },
  };
}

/**
 * Niveles que valen para esta persona si es member: su excepción o, campo por
 * campo, el de todos. Sin topar editar/borrar por lo que ve (eso lo hace
 * effectiveWriteLevel en lib/crm-record-access.ts) ni mirar el nivel propio de
 * cada objeto (writeScopeFor). Una sola consulta.
 */
export async function getPersonAccess(workspaceId: string, personId: string, db: Db = getDb()): Promise<PersonAccess> {
  const parts = await getPersonAccessParts(workspaceId, personId, db);
  return {
    visibility: parts.visibility,
    edit: parts.override.edit ?? parts.member.edit,
    delete: parts.override.delete ?? parts.member.delete,
  };
}

export async function listMemberAccessOverrides(workspaceId: string, db: Db = getDb()): Promise<MemberAccessOverride[]> {
  const rows = (await db
    .prepare('SELECT person_id, visibility, edit_level, delete_level FROM crm_member_access WHERE user_id = ? ORDER BY updated_at, person_id')
    .all(workspaceId)) as Array<{ person_id: string; visibility: string | null; edit_level: string | null; delete_level: string | null }>;
  return rows.map((r) => ({
    personId: r.person_id,
    visibility: visibilityOf(r.visibility),
    edit: writeLevelOf(r.edit_level),
    delete: writeLevelOf(r.delete_level),
  }));
}

export async function getMemberAccessOverride(
  workspaceId: string,
  personId: string,
  db: Db = getDb(),
): Promise<MemberAccessOverride | null> {
  return (await listMemberAccessOverrides(workspaceId, db)).find((o) => o.personId === personId) ?? null;
}

/**
 * Cambia la excepción de una persona: los campos que vienen se guardan (null =
 * volver al de todos), los que no quedan como estaban. Si quedan los tres en
 * null se borra la fila. Devuelve la excepción que quedó, o null.
 * No valida que la persona sea del workspace: eso lo hace la ruta.
 */
export async function setMemberAccessOverride(
  workspaceId: string,
  personId: string,
  patch: MemberAccessPatch,
  db: Db = getDb(),
): Promise<MemberAccessOverride | null> {
  const current = await getMemberAccessOverride(workspaceId, personId, db);
  const next = {
    visibility: patch.visibility !== undefined ? visibilityOf(patch.visibility) : (current?.visibility ?? null),
    edit: patch.edit !== undefined ? writeLevelOf(patch.edit) : (current?.edit ?? null),
    delete: patch.delete !== undefined ? writeLevelOf(patch.delete) : (current?.delete ?? null),
  };
  if (next.visibility === null && next.edit === null && next.delete === null) {
    await clearMemberAccessOverride(workspaceId, personId, db);
    return null;
  }
  await db
    .prepare(
      `INSERT INTO crm_member_access (user_id, person_id, visibility, edit_level, delete_level, updated_at)
       VALUES (?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(user_id, person_id) DO UPDATE SET visibility = excluded.visibility, edit_level = excluded.edit_level,
         delete_level = excluded.delete_level, updated_at = excluded.updated_at`,
    )
    .run(workspaceId, personId, next.visibility, next.edit, next.delete);
  return { personId, ...next };
}

export async function clearMemberAccessOverride(workspaceId: string, personId: string, db: Db = getDb()): Promise<boolean> {
  const res = await db.prepare('DELETE FROM crm_member_access WHERE user_id = ? AND person_id = ?').run(workspaceId, personId);
  return (res.changes ?? 0) > 0;
}

/**
 * ¿Algún member ve menos que todo? (el nivel de todos no es "todos" o una
 * excepción ve solo lo suyo o lo de su equipo). Para lo que arma un texto o un
 * contexto que después lee cualquiera que abre el registro.
 */
export async function anyMemberSeesLess(workspaceId: string, db: Db = getDb()): Promise<boolean> {
  const row = (await db
    .prepare(
      `SELECT
         (SELECT member_visibility FROM crm_settings WHERE user_id = ?) AS def,
         EXISTS (SELECT 1 FROM crm_member_access WHERE user_id = ? AND visibility IN ('mine', 'team')) AS narrowed`,
    )
    .get(workspaceId, workspaceId)) as { def: string | null; narrowed: number } | undefined;
  return (visibilityOf(row?.def) ?? 'all') !== 'all' || !!row?.narrowed;
}
