/**
 * Arrastrar una página (la fila de una subpágina o una entrada del árbol del costado) a otra página
 * abierta, en esta ventana o en otra: lo que viaja en el dataTransfer. El navegador solo deja leer el
 * contenido al soltar; mientras se arrastra se ve el tipo, y con eso alcanza para mostrar dónde cae.
 *
 * Lo que viaja es el id de la página, la página de donde sale y su título (para la fila nueva). El
 * servidor vuelve a chequear todo al mudarla: quien suelta tiene que poder editar las dos páginas.
 */
import { isPageLinkId } from './docs-page-links';

export const DOCS_PAGE_DRAG_TYPE = 'application/x-zerosoft-docs-page';

export interface DocsPageDrag {
  id: string;
  /** Página donde estaba la fila (o la madre en el árbol); null si estaba en la raíz. */
  from: string | null;
  title: string;
}

export function encodePageDrag(d: DocsPageDrag): string {
  return JSON.stringify({ id: d.id, from: d.from, title: d.title.slice(0, 500) });
}

export function parsePageDrag(raw: string | null | undefined): DocsPageDrag | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    if (typeof v.id !== 'string' || !isPageLinkId(v.id)) return null;
    const from = typeof v.from === 'string' && isPageLinkId(v.from) ? v.from : null;
    const title = typeof v.title === 'string' ? v.title.slice(0, 500) : '';
    return { id: v.id, from, title };
  } catch {
    return null;
  }
}

/** ¿Lo que se arrastra es una página de Docs? (se puede preguntar durante el arrastre). */
export function isPageDrag(types: readonly string[] | DOMStringList | null | undefined): boolean {
  if (!types) return false;
  return Array.from(types as ArrayLike<string>).includes(DOCS_PAGE_DRAG_TYPE);
}
