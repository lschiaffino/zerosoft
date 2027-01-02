/**
 * Reemplazar en la página (la barra de Cmd+F de Docs), como Notion: mismas coincidencias que
 * buscar (sin mayúsculas ni tildes). El texto nuevo toma las marcas del primer carácter que
 * reemplaza (negrita, color, comentario). Los átomos (link a página, mención de fecha, ecuación) y
 * las sugerencias pendientes no se tocan: esa coincidencia se saltea. Necesita el DOM (DOMParser).
 */
import type { DocsBlock } from './docs-types';
import { findInText, type FindOptions } from './docs-find';
import { htmlToFlatText, sanitizeHtml } from './docs-richtext';
import { isRichTable } from './docs-table-cells';

/** Dónde está el texto de una coincidencia: el título, el texto de un bloque, su leyenda o una celda. */
export type DocsReplaceField =
  | { kind: 'title' }
  | { kind: 'content'; blockId: string }
  | { kind: 'caption'; blockId: string }
  | { kind: 'cell'; blockId: string; row: number; col: number };

/** Bloques cuyo `content` se ve como texto editable (los mismos que encuentra Cmd+F). */
const TEXT_TYPES = new Set<DocsBlock['type']>([
  'paragraph',
  'heading',
  'bulleted_list_item',
  'numbered_list_item',
  'todo',
  'quote',
  'code',
  'toggle',
  'callout',
]);

const ATOM = '[data-page], [data-tex], [data-date], [data-sug]';

function parse(html: string): HTMLElement {
  const doc = new DOMParser().parseFromString(`<!DOCTYPE html><body>${sanitizeHtml(html)}`, 'text/html');
  return doc.body;
}

/**
 * Cambia el rango [start, end) de texto plano por `text`. null si el rango toca un átomo o una
 * sugerencia, o si queda fuera del texto.
 */
export function replaceHtmlRange(html: string, start: number, end: number, text: string): string | null {
  if (end <= start) return null;
  const host = parse(html);
  const walker = host.ownerDocument.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  const hit: Array<{ node: Text; from: number; to: number }> = [];
  let pos = 0;
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    const len = n.nodeValue?.length ?? 0;
    const from = Math.max(start, pos);
    const to = Math.min(end, pos + len);
    if (from < to) hit.push({ node: n, from: from - pos, to: to - pos });
    pos += len;
  }
  if (!hit.length || hit.reduce((s, h) => s + h.to - h.from, 0) !== end - start) return null;
  if (hit.some((h) => h.node.parentElement?.closest(ATOM))) return null;
  hit.forEach((h, i) => {
    const v = h.node.nodeValue ?? '';
    h.node.nodeValue = v.slice(0, h.from) + (i === 0 ? text : '') + v.slice(h.to);
  });
  // Marcas que quedaron vacías (la coincidencia cruzaba una negrita entera): afuera.
  for (const h of hit) {
    let el: Element | null = h.node.parentElement;
    if (!h.node.nodeValue) h.node.remove();
    while (el && el !== host && !el.textContent && !el.querySelector('br')) {
      const up: Element | null = el.parentElement;
      el.remove();
      el = up;
    }
  }
  return sanitizeHtml(host.innerHTML);
}

/** Reemplaza todas las coincidencias de un HTML-lite; `count` dice cuántas cambiaron. */
export function replaceAllInHtml(html: string, query: string, text: string, opts: FindOptions = {}): { html: string; count: number } {
  const flat = htmlToFlatText(html);
  const found = findInText(flat, query, opts);
  let out = html;
  let count = 0;
  // De atrás para adelante: los offsets de las anteriores siguen valiendo.
  for (let i = found.length - 1; i >= 0; i--) {
    const next = replaceHtmlRange(out, found[i][0], found[i][1], text);
    if (next === null) continue;
    out = next;
    count++;
  }
  return { html: out, count };
}

/** Lo mismo para texto plano (el título, celdas de tablas viejas). */
export function replaceAllInText(value: string, query: string, text: string, opts: FindOptions = {}): { text: string; count: number } {
  const found = findInText(value, query, opts);
  let out = value;
  for (let i = found.length - 1; i >= 0; i--) out = out.slice(0, found[i][0]) + text + out.slice(found[i][1]);
  return { text: out, count: found.length };
}

/** Reemplaza solo la coincidencia número `nth` (0 = la primera) del campo; null si no se puede. */
function replaceNth(value: string, html: boolean, query: string, text: string, nth: number, expected: number, opts: FindOptions): string | null {
  const flat = html ? htmlToFlatText(value) : value;
  const found = findInText(flat, query, opts);
  // Lo que se ve en la página no coincide con lo guardado (una ecuación pintada, p. ej.): no se adivina.
  if (found.length !== expected || !found[nth]) return null;
  const [s, e] = found[nth];
  return html ? replaceHtmlRange(value, s, e, text) : value.slice(0, s) + text + value.slice(e);
}

export interface ReplaceResult {
  title: string;
  blocks: DocsBlock[];
  count: number;
}

/**
 * Reemplaza la coincidencia `nth` de un campo (`expected`: cuántas hay en ese campo en la página).
 * `canEdit(i)` dice si se puede editar el bloque i. null si no cambió nada.
 */
export function replaceOne(
  title: string,
  blocks: DocsBlock[],
  field: DocsReplaceField,
  nth: number,
  expected: number,
  query: string,
  text: string,
  canEdit: (index: number) => boolean,
  opts: FindOptions = {},
): ReplaceResult | null {
  if (field.kind === 'title') {
    const next = replaceNth(title, false, query, text, nth, expected, opts);
    return next === null ? null : { title: next, blocks, count: 1 };
  }
  const index = blocks.findIndex((b) => b.id === field.blockId);
  const block = blocks[index];
  if (!block || !canEdit(index)) return null;
  let changed: DocsBlock | null = null;
  if (field.kind === 'content' && TEXT_TYPES.has(block.type)) {
    const next = replaceNth(block.content ?? '', true, query, text, nth, expected, opts);
    if (next !== null) changed = { ...block, content: next };
  } else if (field.kind === 'caption' && block.caption) {
    const next = replaceNth(block.caption, true, query, text, nth, expected, opts);
    if (next !== null) changed = { ...block, caption: next };
  } else if (field.kind === 'cell' && block.type === 'table') {
    const cell = block.rows?.[field.row]?.[field.col];
    if (cell !== undefined) {
      const next = replaceNth(cell, isRichTable(block), query, text, nth, expected, opts);
      if (next !== null) {
        const rows = (block.rows ?? []).map((r, ri) => (ri === field.row ? r.map((c, ci) => (ci === field.col ? next : c)) : r));
        changed = { ...block, rows };
      }
    }
  }
  if (!changed) return null;
  return { title, blocks: blocks.map((b, i) => (i === index ? changed! : b)), count: 1 };
}

/** Reemplaza todas las coincidencias del título, los bloques de texto, las leyendas y las celdas. */
export function replaceAll(
  title: string,
  blocks: DocsBlock[],
  query: string,
  text: string,
  canEdit: (index: number) => boolean,
  opts: FindOptions = {},
): ReplaceResult {
  const t = replaceAllInText(title, query, text, opts);
  let count = t.count;
  const next = blocks.map((block, i) => {
    if (!canEdit(i)) return block;
    let out = block;
    if (TEXT_TYPES.has(block.type) && block.content) {
      const r = replaceAllInHtml(block.content, query, text, opts);
      if (r.count) {
        out = { ...out, content: r.html };
        count += r.count;
      }
    }
    if (block.caption) {
      const r = replaceAllInHtml(block.caption, query, text, opts);
      if (r.count) {
        out = { ...out, caption: r.html };
        count += r.count;
      }
    }
    if (block.type === 'table' && block.rows?.length) {
      const rich = isRichTable(block);
      let n = 0;
      const rows = block.rows.map((row) =>
        row.map((cell) => {
          const r = rich ? replaceAllInHtml(cell, query, text, opts) : (({ text: v, count: c }) => ({ html: v, count: c }))(replaceAllInText(cell, query, text, opts));
          n += r.count;
          return r.count ? r.html : cell;
        }),
      );
      if (n) {
        out = { ...out, rows };
        count += n;
      }
    }
    return out;
  });
  return { title: t.text, blocks: count > t.count ? next : blocks, count };
}
