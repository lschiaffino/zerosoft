/**
 * CRM: quién edita y quién borra registros, aparte de quién los ve. Server-only.
 *
 * Como los permisos de HubSpot (View, Edit y Delete con Everything, Team only,
 * Owned only o None), un admin elige en CRM › Ajustes › Acceso, para los
 * members:
 *   - qué ven (crm_settings.member_visibility, lib/crm-visibility.ts),
 *   - qué editan (member_edit) y
 *   - qué borran (member_delete),
 * con 'all' | 'team' | 'mine' | 'none', y a una persona puede darle otros
 * niveles (lib/crm-member-access.ts). Como los permisos por objeto de HubSpot,
 * cada objeto (contactos, empresas, deals, leads, tickets) puede tener su
 * propio nivel de edición y de borrado para todos los members
 * (crm_member_object_access; NULL = el de todos). Lo que manda, en orden: la
 * excepción de la persona para esa acción, el nivel del objeto y el de todos.
 * Editar y borrar nunca pasan de lo que
 * ve (se toma el menor de los dos niveles) y los pipelines ocultos siguen
 * ocultos. Por defecto 'all': quien ve un registro lo edita y lo borra, como
 * hasta ahora. Owners y admins hacen todo.
 *
 * Vale para contactos, empresas, deals, leads y tickets: sus propiedades, la etapa, el
 * owner, la edición en masa, la combinación (merge) y el borrado, desde la app
 * y desde la API v1 (la key actúa como la persona que la creó).
 */
import { NextResponse } from 'next/server';
import { getDb, type Db } from './db';
import type { TeamRole } from './teams';
import {
  canSeeEntity,
  canSeeOwnedRow,
  getMemberVisibility,
  hiddenPipelineIds,
  makeScope,
  normalizeVisibility,
  seesEverything,
  teammatesOf,
  visibleIds,
  type MemberVisibility,
  type OwnerScope,
  type Viewer,
} from './crm-visibility';
import { getPersonAccessParts } from './crm-member-access';

export const WRITE_LEVELS = ['all', 'team', 'mine', 'none'] as const;
export type WriteLevel = (typeof WRITE_LEVELS)[number];
export type WriteAction = 'edit' | 'delete';
export type WriteEntity = 'contact' | 'company' | 'deal' | 'lead' | 'ticket';

const RANK: Record<WriteLevel, number> = { none: 0, mine: 1, team: 2, all: 3 };

export function normalizeWriteLevel(v: unknown): WriteLevel {
  return typeof v === 'string' && (WRITE_LEVELS as readonly string[]).includes(v) ? (v as WriteLevel) : 'all';
}

/** El nivel que vale: nunca más que lo que ve (editar todo con "ve solo lo suyo" = edita lo suyo). */
export function effectiveWriteLevel(view: MemberVisibility, level: WriteLevel): WriteLevel {
  return RANK[level] <= RANK[view] ? level : view;
}

export const WRITE_ENTITIES: readonly WriteEntity[] = ['contact', 'company', 'deal', 'lead', 'ticket'];

export function isWriteEntity(v: unknown): v is WriteEntity {
  return typeof v === 'string' && (WRITE_ENTITIES as readonly string[]).includes(v);
}

/** Nivel propio de un objeto: null en una acción = el de todos los members. */
export interface ObjectWriteLevels {
  edit: WriteLevel | null;
  delete: WriteLevel | null;
}

export type ObjectAccessMap = Partial<Record<WriteEntity, ObjectWriteLevels>>;

export interface MemberAccess {
  visibility: MemberVisibility;
  edit: WriteLevel;
  delete: WriteLevel;
  /** Objetos con un nivel propio (los que no están usan edit y delete de arriba). */
  objects: ObjectAccessMap;
}

function levelOrNull(v: unknown): WriteLevel | null {
  return typeof v === 'string' && (WRITE_LEVELS as readonly string[]).includes(v) ? (v as WriteLevel) : null;
}

/** Niveles propios por objeto del workspace (vacío si ninguno tiene). */
export async function getObjectWriteLevels(workspaceId: string, db: Db = getDb()): Promise<ObjectAccessMap> {
  let rows: Array<{ entity: string; edit_level: string | null; delete_level: string | null }>;
  try {
    rows = (await db
      .prepare('SELECT entity, edit_level, delete_level FROM crm_member_object_access WHERE user_id = ?')
      .all(workspaceId)) as typeof rows;
  } catch (err) {
    if (/no such table/i.test(String(err))) return {};
    throw err;
  }
  const out: ObjectAccessMap = {};
  for (const r of rows) {
    if (!isWriteEntity(r.entity)) continue;
    const levels = { edit: levelOrNull(r.edit_level), delete: levelOrNull(r.delete_level) };
    if (levels.edit || levels.delete) out[r.entity] = levels;
  }
  return out;
}

/**
 * Cambia el nivel propio de un objeto: las acciones que vienen se guardan
 * (null = volver al de todos), las que no quedan como estaban. Si quedan las
 * dos en null se borra la fila.
 */
export async function setObjectWriteLevels(
  workspaceId: string,
  entity: WriteEntity,
  patch: Partial<ObjectWriteLevels>,
  db: Db = getDb(),
): Promise<ObjectWriteLevels | null> {
  const current = (await getObjectWriteLevels(workspaceId, db))[entity];
  const next: ObjectWriteLevels = {
    edit: patch.edit !== undefined ? levelOrNull(patch.edit) : (current?.edit ?? null),
    delete: patch.delete !== undefined ? levelOrNull(patch.delete) : (current?.delete ?? null),
  };
  if (!next.edit && !next.delete) {
    await db.prepare('DELETE FROM crm_member_object_access WHERE user_id = ? AND entity = ?').run(workspaceId, entity);
    return null;
  }
  await db
    .prepare(
      `INSERT INTO crm_member_object_access (user_id, entity, edit_level, delete_level, updated_at)
       VALUES (?, ?, ?, ?, datetime('now'))
       ON CONFLICT(user_id, entity) DO UPDATE SET edit_level = excluded.edit_level, delete_level = excluded.delete_level,
         updated_at = excluded.updated_at`,
    )
    .run(workspaceId, entity, next.edit, next.delete);
  return next;
}

/**
 * Nivel que vale para una acción sobre un objeto, sin topar por lo que ve:
 * la excepción de la persona, el nivel del objeto o el de todos, en ese orden.
 */
export function resolveWriteLevel(input: {
  personLevel: WriteLevel | null;
  objectLevel: WriteLevel | null;
  memberLevel: WriteLevel;
}): WriteLevel {
  return input.personLevel ?? input.objectLevel ?? input.memberLevel;
}

export async function getMemberAccess(workspaceId: string, db: Db = getDb()): Promise<MemberAccess> {
  const row = (await db
    .prepare('SELECT member_visibility, member_edit, member_delete FROM crm_settings WHERE user_id = ?')
    .get(workspaceId)) as { member_visibility: string; member_edit: string; member_delete: string } | undefined;
  return {
    visibility: normalizeVisibility(row?.member_visibility),
    edit: normalizeWriteLevel(row?.member_edit),
    delete: normalizeWriteLevel(row?.member_delete),
    objects: await getObjectWriteLevels(workspaceId, db),
  };
}

/** Guarda el nivel de edición o de borrado de los members (los que no vienen quedan como estaban). */
export async function setMemberWriteLevels(
  workspaceId: string,
  levels: { edit?: WriteLevel; delete?: WriteLevel },
  db: Db = getDb(),
): Promise<MemberAccess> {
  await db
    .prepare("INSERT INTO crm_settings (user_id, updated_at) VALUES (?, datetime('now')) ON CONFLICT(user_id) DO NOTHING")
    .run(workspaceId);
  if (levels.edit !== undefined) {
    await db
      .prepare("UPDATE crm_settings SET member_edit = ?, updated_at = datetime('now') WHERE user_id = ?")
      .run(normalizeWriteLevel(levels.edit), workspaceId);
  }
  if (levels.delete !== undefined) {
    await db
      .prepare("UPDATE crm_settings SET member_delete = ?, updated_at = datetime('now') WHERE user_id = ?")
      .run(normalizeWriteLevel(levels.delete), workspaceId);
  }
  return getMemberAccess(workspaceId, db);
}

/**
 * Alcance para editar o borrar (mismo formato que ownerScopeFor: null = todo).
 * 'none' arma un alcance sin owners: no toca ningún registro. Con `entity`
 * cuenta el nivel propio de ese objeto; sin él, el de todos los members.
 */
export async function writeScopeFor(
  viewer: Viewer,
  action: WriteAction,
  entity?: WriteEntity,
  db: Db = getDb(),
): Promise<OwnerScope> {
  if (seesEverything(viewer)) return null;
  // Lo que ve la persona y su excepción (lib/crm-member-access.ts), y el nivel propio del objeto.
  const [access, objects] = await Promise.all([
    getPersonAccessParts(viewer.workspaceId, viewer.personId, db),
    entity ? getObjectWriteLevels(viewer.workspaceId, db) : Promise.resolve({} as ObjectAccessMap),
  ]);
  const raw = resolveWriteLevel({
    personLevel: access.override[action],
    objectLevel: entity ? (objects[entity]?.[action] ?? null) : null,
    memberLevel: access.member[action],
  });
  const level = effectiveWriteLevel(access.visibility, raw);
  const hidden = await hiddenPipelineIds(viewer, db);
  if (level === 'all') return makeScope('all', hidden);
  if (level === 'none') return makeScope([], hidden);
  if (level === 'mine') return makeScope([viewer.personId], hidden);
  return makeScope(await teammatesOf(viewer.workspaceId, viewer.personId, db), hidden);
}

/** Viewer de la sesión (la persona real cuando entra a un workspace ajeno). */
export function sessionViewer(user: { id: string; role: TeamRole; actingUser?: { id: string } | null }): Viewer {
  return { workspaceId: user.id, personId: user.actingUser?.id ?? user.id, role: user.role };
}

/** Viewer de una API key (actúa como la persona que la creó). */
export function apiViewer(auth: { user: { id: string }; personId: string; role: TeamRole }): Viewer {
  return { workspaceId: auth.user.id, personId: auth.personId, role: auth.role };
}

/** ¿Puede editar o borrar este registro? false también si no existe en el workspace. */
export async function canWriteRecord(viewer: Viewer, action: WriteAction, entity: WriteEntity, id: string): Promise<boolean> {
  const scope = await writeScopeFor(viewer, action, entity);
  if (!scope) return true;
  if (entity === 'lead') return canSeeOwnedRow(viewer.workspaceId, 'crm_leads', id, scope);
  if (entity === 'ticket') return canSeeOwnedRow(viewer.workspaceId, 'crm_tickets', id, scope);
  return canSeeEntity(viewer.workspaceId, entity, id, scope);
}

/** Qué puede hacer con un registro que ya ve (para la ficha: campos de solo lectura, sin "Borrar"). */
export async function recordWriteAccess(
  viewer: Viewer,
  entity: WriteEntity,
  id: string,
): Promise<{ edit: boolean; delete: boolean }> {
  if (seesEverything(viewer)) return { edit: true, delete: true };
  const [edit, del] = await Promise.all([
    canWriteRecord(viewer, 'edit', entity, id),
    canWriteRecord(viewer, 'delete', entity, id),
  ]);
  return { edit, delete: del };
}

type RecordTable = 'crm_contacts' | 'crm_companies' | 'crm_deals';

const ENTITY_OF: Record<RecordTable, WriteEntity> = { crm_contacts: 'contact', crm_companies: 'company', crm_deals: 'deal' };

/** De estos ids (ya visibles), los que puede editar o borrar. Para acciones en lote. */
export async function writableIds(
  viewer: Viewer,
  action: WriteAction,
  table: RecordTable,
  ids: string[],
): Promise<string[]> {
  const scope = await writeScopeFor(viewer, action, ENTITY_OF[table]);
  if (!scope) return ids;
  return visibleIds(viewer.workspaceId, table, ids, scope);
}

export const WRITE_ERROR: Record<WriteAction, 'edit_not_allowed' | 'delete_not_allowed'> = {
  edit: 'edit_not_allowed',
  delete: 'delete_not_allowed',
};

/**
 * Para las rutas: null si puede; si no, 403 con edit_not_allowed o
 * delete_not_allowed. Llamar después del chequeo de visibilidad (un registro
 * que no ve sigue dando 404, para no confirmar que existe).
 */
export async function guardWrite(
  viewer: Viewer,
  action: WriteAction,
  entity: WriteEntity,
  id: string,
  format: 'app' | 'api' = 'app',
): Promise<NextResponse | null> {
  if (await canWriteRecord(viewer, action, entity, id)) return null;
  const code = WRITE_ERROR[action];
  if (format === 'api') {
    const message = action === 'edit' ? 'You can’t edit this record.' : 'You can’t delete this record.';
    return NextResponse.json({ error: { code, message } }, { status: 403 });
  }
  return NextResponse.json({ error: code }, { status: 403 });
}
