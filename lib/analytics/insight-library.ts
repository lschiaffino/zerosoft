/**
 * Filtros de la lista de insights guardados (como la de PostHog: buscar, tipo y
 * autor). Puro, sin base: lo usa la página en el navegador y lo prueban los tests.
 */
export interface LibraryRow {
  id: string;
  name: string;
  kind: string;
  createdBy: string | null;
  creatorName: string | null;
}

export interface LibraryFilter {
  /** Texto a buscar en el nombre, sin distinguir mayúsculas ni tildes. */
  q: string;
  /** Tipo de insight, o '' para todos. */
  kind: string;
  /** Id de quien lo creó, o '' para cualquiera. */
  creator: string;
}

export const EMPTY_LIBRARY_FILTER: LibraryFilter = { q: '', kind: '', creator: '' };

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export function isFiltered(f: LibraryFilter): boolean {
  return Boolean(fold(f.q) || f.kind || f.creator);
}

export function filterLibrary<T extends LibraryRow>(rows: readonly T[], f: LibraryFilter): T[] {
  const q = fold(f.q);
  return rows.filter((r) => (!q || fold(r.name).includes(q)) && (!f.kind || r.kind === f.kind) && (!f.creator || r.createdBy === f.creator));
}

/**
 * Autores para el selector: quien mira primero (si creó alguno), después el
 * resto por nombre. Un autor sin nombre (usuario borrado) no se lista.
 */
export function libraryCreators(rows: readonly LibraryRow[], me: string): Array<{ id: string; name: string; isMe: boolean }> {
  const seen = new Map<string, string>();
  for (const r of rows) if (r.createdBy && r.creatorName && !seen.has(r.createdBy)) seen.set(r.createdBy, r.creatorName);
  return [...seen]
    .map(([id, name]) => ({ id, name, isMe: id === me }))
    .sort((a, b) => Number(b.isMe) - Number(a.isMe) || a.name.localeCompare(b.name));
}

/** Tipos presentes en la lista, en el orden en que los muestra el editor. */
export function libraryKinds(rows: readonly LibraryRow[], order: readonly string[]): string[] {
  const present = new Set(rows.map((r) => r.kind));
  return order.filter((k) => present.has(k));
}
