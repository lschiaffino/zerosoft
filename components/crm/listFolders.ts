/**
 * Carpetas de listas en la pantalla (puro, sin React): qué carpeta está
 * abierta según la URL, qué listas entran, cuántas hay en cada carpeta y el
 * árbol de subcarpetas (orden, ruta, qué destinos valen al mover una carpeta).
 * Los conteos salen de las listas que la persona ve.
 */
import { MAX_FOLDER_DEPTH, canMoveFolder, depthOf, descendantIds, flattenTree, type TreeRow } from '@/lib/inbox/folder-tree';

/** "Todas las listas". */
export const ALL_FOLDERS = 'all';
/** "Listas sin carpeta". */
export const UNFILED = 'none';
/** Niveles de subcarpetas debajo de una de primer nivel (lib/crm-list-folders.ts). */
export const LIST_FOLDER_MAX_DEPTH = MAX_FOLDER_DEPTH;

/** 'all', 'none' o el id de una carpeta. */
export type FolderKey = string;

export interface FolderNode {
  id: string;
  name: string;
  parentId: string | null;
}

/** La carpeta de ?folder=: una que existe, Sin carpeta o, si no, Todas. */
export function resolveFolderKey(param: string | null, folders: ReadonlyArray<{ id: string }>): FolderKey {
  if (param === UNFILED) return UNFILED;
  if (param && folders.some((f) => f.id === param)) return param;
  return ALL_FOLDERS;
}

export function rowsInFolder<R extends { folderId: string | null }>(rows: R[], key: FolderKey): R[] {
  if (key === ALL_FOLDERS) return rows;
  if (key === UNFILED) return rows.filter((r) => !r.folderId);
  return rows.filter((r) => r.folderId === key);
}

/** Listas por carpeta (null = sin carpeta). */
export function folderCounts(rows: ReadonlyArray<{ folderId: string | null }>): Map<string | null, number> {
  const out = new Map<string | null, number>();
  for (const r of rows) out.set(r.folderId ?? null, (out.get(r.folderId ?? null) ?? 0) + 1);
  return out;
}

/** Para lib/inbox/folder-tree: entre hermanas, el orden es el de la lista (por nombre). */
function asTree<F extends FolderNode>(folders: readonly F[]): Array<F & { position: number }> {
  return folders.map((f, i) => ({ ...f, position: i }));
}

/** Orden por nombre, sin distinguir mayúsculas (como el server). */
export function sortFolders<F extends { name: string }>(folders: F[]): F[] {
  return [...folders].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

/** Filas del árbol en orden de lectura; las de `collapsed` no muestran sus subcarpetas. */
export function folderTree<F extends FolderNode>(folders: readonly F[], collapsed: ReadonlySet<string> = new Set()): Array<TreeRow<F & { position: number }>> {
  return flattenTree(asTree(folders), collapsed);
}

/** Subcarpetas directas de una carpeta (null = las de primer nivel), por nombre. */
export function childFolders<F extends FolderNode>(folders: readonly F[], parentId: string | null): F[] {
  const ids = new Set(folders.map((f) => f.id));
  return folders.filter((f) => (f.parentId && ids.has(f.parentId) ? f.parentId : null) === parentId && f.id !== parentId);
}

/** Ruta desde el primer nivel hasta la carpeta (incluida). Un ciclo (dato roto) se corta. */
export function folderPath<F extends FolderNode>(folders: readonly F[], id: string): F[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const out: F[] = [];
  const seen = new Set<string>();
  let cur = byId.get(id);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    out.unshift(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return out;
}

/** Ids de las carpetas por encima (padre, abuelo...). */
export function ancestorIds(folders: readonly FolderNode[], id: string): string[] {
  return folderPath(folders, id)
    .slice(0, -1)
    .map((f) => f.id);
}

/** Listas de la carpeta y de todas sus subcarpetas (lo que se ve con la carpeta plegada). */
export function rollupCounts(folders: readonly FolderNode[], counts: ReadonlyMap<string | null, number>): Map<string, number> {
  const tree = asTree(folders);
  const out = new Map<string, number>();
  for (const f of folders) {
    let n = counts.get(f.id) ?? 0;
    for (const d of descendantIds(tree, f.id)) n += counts.get(d) ?? 0;
    out.set(f.id, n);
  }
  return out;
}

/** ¿Se puede crear una subcarpeta dentro de esta sin pasar el tope de niveles? */
export function canNestIn(folders: readonly FolderNode[], id: string): boolean {
  return depthOf(asTree(folders), id) + 1 <= LIST_FOLDER_MAX_DEPTH;
}

/** Carpetas donde puede ir `id` (ni ella, ni sus subcarpetas, ni una que deje su rama demasiado honda). */
export function moveTargets<F extends FolderNode>(folders: readonly F[], id: string): F[] {
  const tree = asTree(folders);
  return folders.filter((f) => canMoveFolder(tree, id, f.id) === 'ok');
}
