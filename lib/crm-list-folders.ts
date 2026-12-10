/**
 * CRM — carpetas de listas (como las de la página de Listas de HubSpot).
 * Server-only.
 *
 * Una carpeta es del workspace: la ve y la usa todo el que entra a Listas.
 * Cada lista está en una carpeta o en ninguna (crm_lists.folder_id). Borrar
 * una carpeta no borra listas: quedan sin carpeta. Las carpetas son de un
 * nivel (sin subcarpetas).
 *
 * Privacidad: la carpeta no cambia quién ve qué lista. Mover solo toca las
 * listas que la persona ve (lib/crm-list-access.ts) y los conteos de la
 * pantalla salen de las listas visibles, así una carpeta no delata listas
 * ocultas para quien mira.
 */
import { getDb, type Db } from './db';

export const MAX_LIST_FOLDERS = 200;
export const LIST_FOLDER_NAME_MAX = 80;

export interface ListFolder {
  id: string;
  name: string;
  created_at: string;
}

export type ListFolderError = 'missing_name' | 'folder_exists' | 'too_many_folders' | 'not_found';
export type ListFolderResult = { ok: true; row: ListFolder } | { ok: false; error: ListFolderError };

/** Nombre limpio: sin espacios de más y con el tope de largo. Puro. */
export function cleanFolderName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, LIST_FOLDER_NAME_MAX);
}

/** Carpetas del workspace por nombre (sin distinguir mayúsculas). */
export async function listFolders(workspaceId: string, db: Db = getDb()): Promise<ListFolder[]> {
  return (await db
    .prepare('SELECT id, name, created_at FROM crm_list_folders WHERE user_id = ? ORDER BY name COLLATE NOCASE ASC, created_at ASC')
    .all(workspaceId)) as ListFolder[];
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

export async function createFolder(workspaceId: string, rawName: string, db: Db = getDb()): Promise<ListFolderResult> {
  const name = cleanFolderName(rawName);
  if (!name) return { ok: false, error: 'missing_name' };
  const count = (await db.prepare('SELECT COUNT(*) AS n FROM crm_list_folders WHERE user_id = ?').get(workspaceId)) as { n: number };
  if (count.n >= MAX_LIST_FOLDERS) return { ok: false, error: 'too_many_folders' };
  if (await nameTaken(workspaceId, name, null, db)) return { ok: false, error: 'folder_exists' };
  const id = crypto.randomUUID();
  await db.prepare('INSERT INTO crm_list_folders (id, user_id, name) VALUES (?, ?, ?)').run(id, workspaceId, name);
  return { ok: true, row: (await db.prepare('SELECT id, name, created_at FROM crm_list_folders WHERE id = ?').get(id)) as ListFolder };
}

export async function renameFolder(workspaceId: string, id: string, rawName: string, db: Db = getDb()): Promise<ListFolderResult> {
  const name = cleanFolderName(rawName);
  if (!name) return { ok: false, error: 'missing_name' };
  if (!(await folderExists(workspaceId, id, db))) return { ok: false, error: 'not_found' };
  if (await nameTaken(workspaceId, name, id, db)) return { ok: false, error: 'folder_exists' };
  await db.prepare('UPDATE crm_list_folders SET name = ? WHERE id = ? AND user_id = ?').run(name, id, workspaceId);
  return { ok: true, row: (await db.prepare('SELECT id, name, created_at FROM crm_list_folders WHERE id = ?').get(id)) as ListFolder };
}

/** Borra la carpeta; sus listas (todas, también las que quien borra no ve) quedan sin carpeta. false si no existe. */
export async function deleteFolder(workspaceId: string, id: string, db: Db = getDb()): Promise<boolean> {
  if (!(await folderExists(workspaceId, id, db))) return false;
  await db.prepare('UPDATE crm_lists SET folder_id = NULL WHERE user_id = ? AND folder_id = ?').run(workspaceId, id);
  await db.prepare('DELETE FROM crm_list_folders WHERE id = ? AND user_id = ?').run(id, workspaceId);
  return true;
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
