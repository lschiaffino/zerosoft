/**
 * Carpetas de listas en la pantalla (puro, sin React): qué carpeta está
 * abierta según la URL, qué listas entran y cuántas hay en cada carpeta.
 * Los conteos salen de las listas que la persona ve.
 */

/** "Todas las listas". */
export const ALL_FOLDERS = 'all';
/** "Listas sin carpeta". */
export const UNFILED = 'none';

/** 'all', 'none' o el id de una carpeta. */
export type FolderKey = string;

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
