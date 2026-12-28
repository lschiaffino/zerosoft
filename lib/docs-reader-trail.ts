import { pageLinkHref } from './docs-page-links';

type TrailPage = { id: string; title: string };
export type ReaderTrailItem = { id: string; title: string; href?: string };

/**
 * Ruta del bloque breadcrumb para quien solo lee: los ancestros que esa persona ve en su árbol
 * (con link) y la página actual al final (sin link), como en el editor. Un ancestro que no está
 * en `visible` (teamspace cerrado, otro workspace) no aparece: ni título ni id.
 */
export function readerTrail(
  ancestors: TrailPage[],
  page: TrailPage,
  visible: ReadonlyMap<string, string>,
  locale: string,
  untitled: string,
): ReaderTrailItem[] {
  const trail: ReaderTrailItem[] = ancestors
    .filter((a) => a.id !== page.id && visible.has(a.id))
    .map((a) => ({ id: a.id, title: visible.get(a.id) || untitled, href: `/${locale}${pageLinkHref(a.id)}` }));
  trail.push({ id: page.id, title: page.title || untitled });
  return trail;
}
