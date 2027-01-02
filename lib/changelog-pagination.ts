/**
 * Paginación del changelog público. Con más de mil versiones, la página
 * única pesaba ~5 MB de HTML: lenta para la gente y para los buscadores.
 * Cada página muestra CHANGELOG_PAGE_SIZE versiones, la más nueva primero
 * (así los links #id del launcher, que son las últimas 6, siguen andando).
 */

export const CHANGELOG_PAGE_SIZE = 40;

/** ?page= → número de página. Sin valor = 1; basura o < 1 = null (404). */
export function parseChangelogPage(raw: string | string[] | undefined): number | null {
  if (raw === undefined) return 1;
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!/^[1-9]\d{0,4}$/.test(value ?? '')) return null;
  return Number(value);
}

export function changelogPageCount(total: number, size = CHANGELOG_PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / size));
}

/** Las versiones de una página, o null si la página no existe. */
export function changelogPage<T>(items: T[], page: number, size = CHANGELOG_PAGE_SIZE): { items: T[]; page: number; pages: number } | null {
  const pages = changelogPageCount(items.length, size);
  if (!Number.isInteger(page) || page < 1 || page > pages) return null;
  return { items: items.slice((page - 1) * size, page * size), page, pages };
}

/** Ruta de una página del changelog: la 1 sin parámetro (una sola URL canónica). */
export function changelogPagePath(base: string, page: number, product?: string | null): string {
  const params = new URLSearchParams();
  if (product) params.set('product', product);
  if (page > 1) params.set('page', String(page));
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}
