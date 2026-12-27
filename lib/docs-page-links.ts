/**
 * Links a otra página de Docs (`[[` en el editor), estilo mención de Notion.
 *
 * Forma canónica guardada en el HTML-lite de un bloque:
 *   <a href="/app/docs/<id>" data-page="<id>">Título</a>
 * El href se arma siempre desde el id (los sanitizadores lo reescriben), así
 * que un data-page con otra cosa que un id interno no sobrevive. Al servir,
 * `resolvePageLinks` reemplaza cada link por el título actual y el href del
 * contexto (editor, lectura con locale, centro de ayuda) o lo deja en texto
 * plano si la página no se puede mostrar ahí. Puro: sin DB ni DOM.
 */
import type { DocsBlock } from './docs-types';

/** Ids de página (UUID o ids cortos de seeds): nada de '/', ':' ni comillas. */
export const PAGE_LINK_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function isPageLinkId(id: unknown): id is string {
  return typeof id === 'string' && PAGE_LINK_ID_RE.test(id);
}

/**
 * Href canónico (sin locale: el middleware de next-intl lo agrega). Con `row`,
 * una fila de una base de esa página abierta como página completa.
 */
export function pageLinkHref(id: string, row?: string | null): string {
  return row && isPageLinkId(row) ? `/app/docs/${id}?row=${row}` : `/app/docs/${id}`;
}

function escapeText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttr(text: string): string {
  return escapeText(text).replace(/"/g, '&quot;');
}

/** HTML canónico de un link a página, o a una fila de una base (el título se escapa). */
export function pageLinkHtml(id: string, title: string, row?: string | null): string {
  const rowAttr = row && isPageLinkId(row) ? ` data-row="${row}"` : '';
  return `<a href="${pageLinkHref(id, row)}" data-page="${id}"${rowAttr}>${escapeText(title)}</a>`;
}

const ANCHOR_RE = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
const DATA_PAGE_RE = /\bdata-page="([^"]*)"/i;
const DATA_ROW_RE = /\bdata-row="([^"]*)"/i;

/** Ids de página linkeados en un HTML-lite (sin repetir, en orden). */
export function pageLinkIds(html: string): string[] {
  const out: string[] = [];
  if (!html || !html.includes('data-page')) return out;
  for (const m of html.matchAll(ANCHOR_RE)) {
    const id = DATA_PAGE_RE.exec(m[1])?.[1];
    if (isPageLinkId(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

/** ¿Las celdas de este bloque son HTML-lite (una tabla con `cells: 'html'`) y alguna puede tener un link a página? */
function hasLinkCells(b: DocsBlock): boolean {
  return b.type === 'table' && b.cells === 'html' && Boolean(b.rows?.some((row) => row.some((cell) => cell.includes('data-page'))));
}

/**
 * Todo el HTML-lite de un bloque donde puede haber un link a página: su content y, en una tabla con
 * formato, sus celdas. Quien busca ids de páginas linkeadas lee esto, así un link en una celda cuenta
 * igual que uno en el texto (permisos, títulos, "Página privada").
 */
export function blockLinkHtml(b: Pick<DocsBlock, 'type' | 'content' | 'rows' | 'cells'>): string {
  const content = b.content ?? '';
  if (!hasLinkCells(b as DocsBlock)) return content;
  return [content, ...(b.rows ?? []).flat().filter((cell) => cell.includes('data-page'))].join(' ');
}

/** Aplica `fix` al content y a las celdas con formato que tengan links a página; el bloque vuelve igual si nada cambia. */
export function mapLinkHtml(b: DocsBlock, fix: (html: string) => string): DocsBlock {
  let out = b.content && b.content.includes('data-page') ? { ...b, content: fix(b.content) } : b;
  if (hasLinkCells(b)) out = { ...out, rows: b.rows!.map((row) => row.map((cell) => (cell.includes('data-page') ? fix(cell) : cell))) };
  return out;
}

/** Ids de página linkeados en una lista de bloques (también en las celdas de una tabla y en el cuerpo de las filas de una base). */
export function blocksPageLinkIds(blocks: DocsBlock[]): Set<string> {
  const out = new Set<string>();
  const walk = (list: DocsBlock[]) => {
    for (const b of list) {
      for (const id of pageLinkIds(blockLinkHtml(b))) out.add(id);
      if (b.type === 'database' && b.db?.rows) for (const r of b.db.rows) if (r.body?.length) walk(r.body);
    }
  };
  walk(blocks);
  return out;
}

/** La página a la que apunta un bloque subpágina (null si su contenido no es un link a una página). */
export function subpageBlockTarget(block: Pick<DocsBlock, 'type' | 'content'>): string | null {
  if (block.type !== 'subpage') return null;
  const ids = pageLinkIds(block.content ?? '');
  return ids.length === 1 ? ids[0] : null;
}

/** Título guardado en un bloque subpágina (texto plano, ya sin escapar). */
export function subpageBlockTitle(block: Pick<DocsBlock, 'content'>): string {
  return (block.content ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

/**
 * Contenido saneado de un bloque subpágina: solo el link canónico a una página, con el título como
 * texto. null si no es eso (el bloque pasa a ser un párrafo común y no se pierde lo escrito).
 */
export function subpageBlockContent(html: string): string | null {
  const ids = pageLinkIds(html);
  if (ids.length !== 1) return null;
  const m = [...html.matchAll(ANCHOR_RE)].find((x) => DATA_PAGE_RE.exec(x[1])?.[1] === ids[0]);
  if (!m) return null;
  const title = m[2].replace(/<[^>]*>/g, '');
  return `<a href="${pageLinkHref(ids[0])}" data-page="${ids[0]}">${title}</a>`;
}

/**
 * Los bloques de una página sin los bloques subpágina que apuntan a `pageId`. Se usa cuando esa
 * subpágina se muda a otra página: su fila se va de la madre vieja (un link escrito en el texto queda).
 */
export function withoutSubpageBlocks(blocks: DocsBlock[], pageId: string): DocsBlock[] {
  const out = blocks.filter((b) => subpageBlockTarget(b) !== pageId);
  return out.length === blocks.length ? blocks : out;
}

/**
 * Los bloques de una página con la fila de la subpágina `pageId` al final (antes de la línea vacía con
 * que termina la página, si la hay). Con `after`, donde se soltó: después de ese bloque, al mismo nivel
 * ('' = arriba de todo); si ese bloque ya no está, al final. Si ya tiene su fila devuelve la misma
 * lista: no hay nada que guardar.
 */
export function withSubpageBlock(blocks: DocsBlock[], pageId: string, title: string, blockId: string, after?: string): DocsBlock[] {
  if (!isPageLinkId(pageId) || blocks.some((b) => subpageBlockTarget(b) === pageId)) return blocks;
  const row: DocsBlock = { id: blockId, type: 'subpage', content: pageLinkHtml(pageId, title) };
  if (after === '') return [row, ...blocks];
  const at = after ? blocks.findIndex((b) => b.id === after) : -1;
  if (at >= 0) {
    // Con hijos debajo, la fila va como el primero de ellos (al nivel del bloque no se los quedaría).
    const here = blocks[at].indent ?? 0;
    const next = blocks[at + 1]?.indent ?? 0;
    const indent = next > here ? next : here;
    const placed: DocsBlock = indent ? { ...row, indent } : row;
    return [...blocks.slice(0, at + 1), placed, ...blocks.slice(at + 1)];
  }
  const last = blocks[blocks.length - 1];
  const emptyTail = last && last.type === 'paragraph' && !(last.content ?? '').trim() && !last.indent;
  return emptyTail ? [...blocks.slice(0, -1), row, last] : [...blocks, row];
}

/**
 * Subpáginas de `parentId` que el cuerpo de la página todavía no linkea: van en
 * la lista "Subpáginas" del pie (las que ya tienen su link en el texto no se repiten).
 */
export function unlinkedSubpages<T extends { id: string; parent_id: string | null }>(pages: T[], parentId: string, blocks: DocsBlock[]): T[] {
  const linked = blocksPageLinkIds(blocks);
  return pages.filter((p) => p.parent_id === parentId && !linked.has(p.id));
}

export interface PageLinkTarget {
  href: string;
  /** Título actual; si falta, queda el guardado. */
  title?: string | null;
  /**
   * Quien lee no puede abrir la página: en vez del título guardado (que es el
   * de una página que no ve) va este texto ("Página privada").
   */
  hiddenLabel?: string;
  /** Con hiddenLabel: texto plano, sin link (export, sitio público, duplicar). */
  plain?: boolean;
  /** false: no se emite data-page, solo class="docs-page-link" (centro de ayuda). */
  keepId?: boolean;
}

/**
 * Reescribe los links a página de un HTML-lite ya sanitizado. `lookup` null →
 * el link se baja a texto plano (sin id ni href: no filtra nada).
 */
export function resolvePageLinks(html: string, lookup: (id: string) => PageLinkTarget | null): string {
  if (!html || !html.includes('data-page')) return html;
  return html.replace(ANCHOR_RE, (whole, attrs: string, inner: string) => {
    const id = DATA_PAGE_RE.exec(attrs)?.[1];
    if (!isPageLinkId(id)) return whole;
    const target = lookup(id);
    // Texto plano: se sacan las marcas internas, el texto ya viene escapado.
    if (!target) return inner.replace(/<[^>]*>/g, '');
    if (target.hiddenLabel !== undefined && target.plain) return escapeText(target.hiddenLabel);
    const row = DATA_ROW_RE.exec(attrs)?.[1];
    const rowId = isPageLinkId(row) ? row : null;
    // Link a una fila: queda el título con que se insertó (el de la página es otro).
    const label =
      target.hiddenLabel !== undefined ? escapeText(target.hiddenLabel) : !rowId && target.title?.trim() ? escapeText(target.title.trim()) : inner;
    // Sin id (centro de ayuda): la clase mantiene el estilo de mención y la fila no se abre.
    if (target.keepId === false) return `<a href="${escapeAttr(target.href)}" class="docs-page-link">${label}</a>`;
    const href = rowId ? `${target.href}${target.href.includes('?') ? '&' : '?'}row=${rowId}` : target.href;
    return `<a href="${escapeAttr(href)}" data-page="${id}"${rowId ? ` data-row="${rowId}"` : ''}>${label}</a>`;
  });
}

/** `resolvePageLinks` sobre el content de cada bloque y del cuerpo de cada fila de sus bases (las celdas son texto plano). */
export function resolveBlocksPageLinks(
  blocks: DocsBlock[],
  lookup: (id: string) => PageLinkTarget | null,
): DocsBlock[] {
  return blocks.map((b) => {
    let out = mapLinkHtml(b, (html) => resolvePageLinks(html, lookup));
    if (b.type === 'database' && b.db?.rows?.some((r) => r.body?.length)) {
      out = {
        ...out,
        db: {
          ...b.db,
          rows: b.db.rows.map((r) => (r.body?.length ? { ...r, body: resolveBlocksPageLinks(r.body, lookup) } : r)),
        },
      };
    }
    return out;
  });
}

/** Resultado del buscador del popover `[[`. */
export interface PageLinkCandidate {
  id: string;
  title: string;
  icon?: string | null;
  /** Fila de una base de la página `id` (el link abre la fila). */
  row_id?: string | null;
  /** Título de la página que tiene la fila (se muestra como contexto). */
  page_title?: string | null;
}

/**
 * De dónde salen los links `[[` del editor cuando no son páginas de Docs
 * (Notes linkea notas): buscador, href (sin locale) y cómo abrir uno.
 */
export interface PageLinkSource {
  search: (query: string) => Promise<PageLinkCandidate[]>;
  href: (id: string) => string;
  /** Abrir sin navegar (Notes abre la nota en su panel). Sin esto, se navega al href. */
  open?: (id: string) => void;
  /**
   * Crear el destino con la query como título (Notes: "Crear nota «x»").
   * null si falló. Con esto el popover ofrece la opción al final de la lista.
   */
  create?: (title: string) => Promise<PageLinkCandidate | null>;
  /** Textos propios del popover: la opción de crear y la lista vacía. */
  labels?: { create: (query: string) => string; empty: string };
  /** Los links pueden apuntar a filas de bases de Docs (data-row): el cuerpo de una fila en Docs. */
  rows?: boolean;
}

/** Texto que ve quien no puede abrir la página linkeada. */
export const HIDDEN_PAGE_LABEL: Record<string, string> = { en: 'Private page', es: 'Página privada', pt: 'Página privada' };

export function hiddenPageLabel(locale: string | null | undefined): string {
  return HIDDEN_PAGE_LABEL[locale ?? ''] ?? HIDDEN_PAGE_LABEL.en;
}

/** Texto guardado de cada link a página (el primero por id), en los bloques y el cuerpo de las filas. */
function storedLinkInner(blocks: DocsBlock[], out = new Map<string, string>()): Map<string, string> {
  for (const b of blocks) {
    const html = blockLinkHtml(b);
    if (html.includes('data-page')) {
      for (const m of html.matchAll(ANCHOR_RE)) {
        const id = DATA_PAGE_RE.exec(m[1])?.[1];
        if (isPageLinkId(id) && !out.has(id)) out.set(id, m[2]);
      }
    }
    if (b.type === 'database') for (const r of b.db?.rows ?? []) if (r.body?.length) storedLinkInner(r.body, out);
  }
  return out;
}

/**
 * Al guardar: un link a una página que quien guarda no puede abrir le llegó
 * con "Página privada" en vez del título; se le devuelve el texto guardado
 * (si no, guardar pisaría el título que puso quien sí la ve).
 */
export function restoreHiddenLinks(incoming: DocsBlock[], stored: DocsBlock[], readable: (id: string) => boolean): DocsBlock[] {
  if (!incoming.some((b) => b.content?.includes('data-page') || b.type === 'database' || hasLinkCells(b))) return incoming;
  const saved = storedLinkInner(stored);
  const fix = (html: string) =>
    html.replace(ANCHOR_RE, (whole, attrs: string, inner: string) => {
      const id = DATA_PAGE_RE.exec(attrs)?.[1];
      if (!isPageLinkId(id) || readable(id)) return whole;
      const prev = saved.get(id);
      return prev !== undefined && prev !== inner ? `<a${attrs}>${prev}</a>` : whole;
    });
  const walk = (list: DocsBlock[]): DocsBlock[] =>
    list.map((b) => {
      let out = mapLinkHtml(b, fix);
      if (b.type === 'database' && b.db?.rows?.some((r) => r.body?.length)) {
        out = { ...out, db: { ...b.db, rows: b.db.rows.map((r) => (r.body?.length ? { ...r, body: walk(r.body) } : r)) } };
      }
      return out;
    });
  return walk(incoming);
}

/**
 * Cambia el texto de los links a páginas ocultas (`isHidden`) por `label`.
 * `plain`: además sin link (export, sitio público, duplicar). Los demás links
 * quedan como están.
 */
export function maskPageLinks(blocks: DocsBlock[], isHidden: (id: string) => boolean, label: string, plain = false): DocsBlock[] {
  const fix = (html: string) =>
    html.replace(ANCHOR_RE, (whole, attrs: string) => {
      const id = DATA_PAGE_RE.exec(attrs)?.[1];
      if (!isPageLinkId(id) || !isHidden(id)) return whole;
      return plain ? escapeText(label) : `<a${attrs}>${escapeText(label)}</a>`;
    });
  return blocks.map((b) => {
    let out = mapLinkHtml(b, fix);
    if (b.type === 'database' && b.db?.rows?.some((r) => r.body?.length)) {
      out = { ...out, db: { ...b.db, rows: b.db.rows.map((r) => (r.body?.length ? { ...r, body: maskPageLinks(r.body, isHidden, label, plain) } : r)) } };
    }
    return out;
  });
}
