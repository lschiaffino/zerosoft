/**
 * CRM — carpetas de listas (como las de la página de Listas de HubSpot).
 * Server-only.
 *
 * Una carpeta es del workspace: la ve y la usa todo el que entra a Listas.
 * Cada lista está en una carpeta o en ninguna (crm_lists.folder_id). Las
 * carpetas se anidan como en HubSpot (crm_list_folders.parent_id, NULL =
 * primer nivel) hasta LIST_FOLDER_MAX_DEPTH niveles debajo del primero; una
 * carpeta no puede ir dentro de sí misma ni de una de sus subcarpetas. Los
 * nombres son únicos en el workspace (sin distinguir mayúsculas), así la
 * columna Carpeta de la tabla nunca es ambigua.
 *
 * Borrar una carpeta no borra nada más: sus listas y sus subcarpetas suben a
 * la carpeta que la contenía (o a Sin carpeta y al primer nivel, si era de
 * primer nivel).
 *
 * Privacidad: la carpeta no cambia quién ve qué lista. Mover solo toca las
 * listas que la persona ve (lib/crm-list-access.ts) y los conteos de la
 * pantalla salen de las listas visibles, así una carpeta no delata listas
 * ocultas para quien mira.
 */
import { dbBatch, getDb, type Db } from './db';
import { MAX_FOLDER_DEPTH, canMoveFolder, depthOf } from './inbox/folder-tree';

export const MAX_LIST_FOLDERS = 200;
export const LIST_FOLDER_NAME_MAX = 80;
/** Niveles de subcarpetas debajo de una de primer nivel (0 = primer nivel), los mismos que Inbox. */
export const LIST_FOLDER_MAX_DEPTH = MAX_FOLDER_DEPTH;

export interface ListFolder {
  id: string;
  name: string;
  /** Carpeta que la contiene; null = primer nivel. */
  parent_id: string | null;
  created_at: string;
}

export type ListFolderError = 'missing_name' | 'folder_exists' | 'too_many_folders' | 'not_found' | 'invalid_parent_folder' | 'folder_too_deep';
export type ListFolderResult = { ok: true; row: ListFolder } | { ok: false; error: ListFolderError };

const COLS = 'id, name, parent_id, created_at';

/** Nombre limpio: sin espacios de más y con el tope de largo. Puro. */
export function cleanFolderName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, LIST_FOLDER_NAME_MAX);
}

/** Para las funciones del árbol (lib/inbox/folder-tree.ts): el orden entre hermanas es por nombre. */
function asTree(rows: ListFolder[]) {
  return rows.map((f, i) => ({ id: f.id, parentId: f.parent_id, position: i }));
}

/** Carpetas del workspace por nombre (sin distinguir mayúsculas). */
export async function listFolders(workspaceId: string, db: Db = getDb()): Promise<ListFolder[]> {
  return (await db
    .prepare(`SELECT ${COLS} FROM crm_list_folders WHERE user_id = ? ORDER BY name COLLATE NOCASE ASC, created_at ASC`)
    .all(workspaceId)) as ListFolder[];
}

async function getFolder(workspaceId: string, id: string, db: Db): Promise<ListFolder | null> {
  return ((await db.prepare(`SELECT ${COLS} FROM crm_list_folders WHERE id = ? AND user_id = ?`).get(id, workspaceId)) as ListFolder | undefined) ?? null;
}

/** ¿La carpeta es de este workspace? */
export async function folderExists(workspaceId: string, id: string, db: Db = getDb()): Promise<boolean> {
  return !!(await db.prepare('SELECT 1 FROM crm_list_folders WHERE id = ? AND user_id = ?').get(id, workspaceId));
}

async function nameTaken(workspaceId: string, name: string, exceptId: string | null, db: Db): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 FROM crm_list_folders WHERE user_id = ? AND lower(name) = lower(?) AND id != ?')
    .get(workspaceId, name, exceptId ?? '');
  return !!row;
}

/** Nueva carpeta, en el primer nivel o dentro de `parentId` (una del workspace, sin pasar el tope de niveles). */
export async function createFolder(workspaceId: string, rawName: string, parentId: string | null = null, db: Db = getDb()): Promise<ListFolderResult> {
  const name = cleanFolderName(rawName);
  if (!name) return { ok: false, error: 'missing_name' };
  const all = await listFolders(workspaceId, db);
  if (all.length >= MAX_LIST_FOLDERS) return { ok: false, error: 'too_many_folders' };
  if (parentId !== null) {
    if (!all.some((f) => f.id === parentId)) return { ok: false, error: 'invalid_parent_folder' };
    if (depthOf(asTree(all), parentId) + 1 > LIST_FOLDER_MAX_DEPTH) return { ok: false, error: 'folder_too_deep' };
  }
  if (await nameTaken(workspaceId, name, null, db)) return { ok: false, error: 'folder_exists' };
  const id = crypto.randomUUID();
  await db.prepare('INSERT INTO crm_list_folders (id, user_id, name, parent_id) VALUES (?, ?, ?, ?)').run(id, workspaceId, name, parentId);
  return { ok: true, row: (await getFolder(workspaceId, id, db))! };
}

/**
 * Renombra y/o mueve una carpeta. `parentId` undefined = no se mueve; null =
 * al primer nivel. No puede ir dentro de sí misma ni de una subcarpeta suya
 * (invalid_parent_folder), ni dejar su rama más honda que el tope
 * (folder_too_deep).
 */
export async function updateFolder(
  workspaceId: string,
  id: string,
  patch: { name?: string; parentId?: string | null },
  db: Db = getDb(),
): Promise<ListFolderResult> {
  const current = await getFolder(workspaceId, id, db);
  if (!current) return { ok: false, error: 'not_found' };
  let name: string | undefined;
  if (patch.name !== undefined) {
    name = cleanFolderName(patch.name);
    if (!name) return { ok: false, error: 'missing_name' };
    if (await nameTaken(workspaceId, name, id, db)) return { ok: false, error: 'folder_exists' };
  }
  if (patch.parentId !== undefined && patch.parentId !== current.parent_id) {
    const check = canMoveFolder(asTree(await listFolders(workspaceId, db)), id, patch.parentId);
    if (check !== 'ok') return { ok: false, error: check === 'too_deep' ? 'folder_too_deep' : 'invalid_parent_folder' };
  }
  const sets: string[] = [];
  const args: Array<string | null> = [];
  if (name !== undefined) {
    sets.push('name = ?');
    args.push(name);
  }
  if (patch.parentId !== undefined) {
    sets.push('parent_id = ?');
    args.push(patch.parentId);
  }
  if (sets.length) await db.prepare(`UPDATE crm_list_folders SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`).run(...args, id, workspaceId);
  return { ok: true, row: (await getFolder(workspaceId, id, db))! };
}

/** Renombra (lo de antes de las subcarpetas; igual que updateFolder con solo el nombre). */
export async function renameFolder(workspaceId: string, id: string, rawName: string, db: Db = getDb()): Promise<ListFolderResult> {
  return updateFolder(workspaceId, id, { name: rawName }, db);
}

/**
 * Borra la carpeta. Sus listas (todas, también las que quien borra no ve) y
 * sus subcarpetas pasan a la carpeta que la contenía (o a Sin carpeta y al
 * primer nivel). Todo en una transacción. Devuelve a dónde fueron, o null si
 * la carpeta no existe.
 */
export async function deleteFolder(workspaceId: string, id: string, db: Db = getDb()): Promise<{ parentId: string | null } | null> {
  const folder = await getFolder(workspaceId, id, db);
  if (!folder) return null;
  // Un padre que ya no existe (dato viejo) cuenta como primer nivel.
  const parentId = folder.parent_id && (await folderExists(workspaceId, folder.parent_id, db)) ? folder.parent_id : null;
  await dbBatch([
    { sql: 'UPDATE crm_lists SET folder_id = ? WHERE user_id = ? AND folder_id = ?', args: [parentId, workspaceId, id] },
    { sql: 'UPDATE crm_list_folders SET parent_id = ? WHERE user_id = ? AND parent_id = ?', args: [parentId, workspaceId, id] },
    { sql: 'DELETE FROM crm_list_folders WHERE id = ? AND user_id = ?', args: [id, workspaceId] },
  ]);
  return { parentId };
}

/**
 * Mueve listas del workspace a una carpeta (o a ninguna, con null). Los ids
 * ya vienen filtrados por lo que la persona ve; los de otro workspace se
 * ignoran. Devuelve cuántas se movieron, o null si la carpeta no existe.
 */
export async function moveListsToFolder(workspaceId: string, listIds: string[], folderId: string | null, db: Db = getDb()): Promise<number | null> {
  if (folderId !== null && !(await folderExists(workspaceId, folderId, db))) return null;
  const ids = [...new Set(listIds)];
  if (!ids.length) return 0;
  const res = await db
    .prepare(`UPDATE crm_lists SET folder_id = ? WHERE user_id = ? AND id IN (${ids.map(() => '?').join(', ')})`)
    .run(folderId, workspaceId, ...ids);
  return res.changes;
}
