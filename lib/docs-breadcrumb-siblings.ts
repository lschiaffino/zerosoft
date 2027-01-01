/**
 * El menú de hermanas del breadcrumb de Docs: las páginas que cuelgan de una parte del camino, en el
 * orden del sidebar, con la que se está marcada. Una lista enorme se corta (el sidebar tiene el resto).
 */

/** Lo que devuelve GET /api/docs/pages?parent=… por página (lo que usa el menú). */
export interface SiblingRow {
  id: string;
  title: string;
  icon: string | null;
}

export interface SiblingItem extends SiblingRow {
  current: boolean;
}

/** Tope de páginas en el menú. */
export const SIBLINGS_MAX = 200;

/**
 * Las filas como ítems del menú: sin título → `untitled`, `current` en la de `currentId`. Si la actual
 * queda después del tope, se agrega al final para que el menú siempre diga dónde se está.
 */
export function siblingItems(rows: SiblingRow[], currentId: string, untitled: string): SiblingItem[] {
  const item = (r: SiblingRow): SiblingItem => ({ id: r.id, title: (r.title ?? '').trim() || untitled, icon: r.icon ?? null, current: r.id === currentId });
  const out = rows.slice(0, SIBLINGS_MAX).map(item);
  if (!out.some((r) => r.current)) {
    const cur = rows.find((r) => r.id === currentId);
    if (cur) out.push(item(cur));
  }
  return out;
}
