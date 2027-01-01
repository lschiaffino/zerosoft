/**
 * Buscar y reemplazar desde la API pública y el MCP de Docs (como `update_content` de Notion):
 * cambia un texto exacto sin reescribir la página, así los bloques conservan su id, su formato,
 * sus comentarios y el lugar de las bases. Corre en el servidor, sin DOM: recorre el HTML-lite
 * ya saneado (lib/docs-sanitize.ts) como texto y tags.
 *
 * Distinto de la barra de Cmd+F (lib/docs-replace.ts): acá la coincidencia es exacta (mayúsculas
 * y tildes cuentan), porque lo usa un script o un agente que copió el texto de la página.
 */
import type { DocsBlock } from './docs-types';
import { decodeEntities } from './docs-markdown';
import { subtreeEnd } from './docs-blocks';
import { isRichTable } from './docs-table-cells';

/** Bloques cuyo `content` es texto (los mismos que recorre Cmd+F). */
const TEXT_TYPES = new Set<DocsBlock['type']>(['paragraph', 'heading', 'bulleted_list_item', 'numbered_list_item', 'todo', 'quote', 'code', 'toggle', 'callout']);

/** Links a página, fechas, ecuaciones y sugerencias: no se parten. */
const ATOM_ATTR = /\sdata-(?:page|tex|date|sug)\b/;
const TAG_RE = /<\/?[a-zA-Z][^>]*>/g;
const VOID = new Set(['br']);

interface Piece {
  raw: string;
  /** Texto visible (solo texto): entidades decodificadas. */
  text?: string;
  /** Dentro de un átomo, o un <br>: una coincidencia que lo toca no se reemplaza. */
  fixed?: boolean;
}

function pieces(html: string): Piece[] {
  const out: Piece[] = [];
  const stack: boolean[] = [];
  let atom = 0;
  let last = 0;
  const pushText = (raw: string) => {
    if (raw) out.push({ raw, text: decodeEntities(raw), fixed: atom > 0 });
  };
  for (const m of html.matchAll(TAG_RE)) {
    pushText(html.slice(last, m.index));
    last = m.index + m[0].length;
    const tag = m[0];
    const name = /^<\/?([a-zA-Z]+)/.exec(tag)?.[1].toLowerCase() ?? '';
    if (VOID.has(name)) {
      // Un salto de línea cuenta como "\n" y no se puede reemplazar.
      out.push({ raw: tag, text: '\n', fixed: true });
      continue;
    }
    if (tag.startsWith('</')) {
      if (stack.pop()) atom--;
    } else if (!tag.endsWith('/>')) {
      const isAtom = ATOM_ATTR.test(tag);
      stack.push(isAtom);
      if (isAtom) atom++;
    }
    out.push({ raw: tag });
  }
  pushText(html.slice(last));
  return out;
}

const norm = (s: string) => s.replace(/\u00a0/g, ' ');
const escapeText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Posiciones [inicio, fin) de `find` en `text`, sin solaparse. */
function positions(text: string, find: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const hay = norm(text);
  const needle = norm(find);
  if (!needle) return out;
  for (let at = hay.indexOf(needle); at !== -1; at = hay.indexOf(needle, at + needle.length)) out.push([at, at + needle.length]);
  return out;
}

/** Marcas que quedaron vacías (la coincidencia era una negrita entera): afuera. */
function dropEmptyMarks(html: string): string {
  let prev = '';
  let out = html;
  while (out !== prev) {
    prev = out;
    out = out.replace(/<(strong|b|em|i|u|s|strike|del|code|a|span)(?:\s[^>]*)?><\/\1>/g, '');
  }
  return out;
}

/** Coincidencias que se pueden reemplazar en un HTML-lite. */
function htmlMatches(list: Piece[], find: string): Array<[number, number]> {
  const flat = list.map((p) => p.text ?? '').join('');
  return positions(flat, find).filter(([s, e]) => {
    let pos = 0;
    for (const p of list) {
      if (p.text === undefined) continue;
      const from = pos;
      pos += p.text.length;
      if (p.fixed && from < e && pos > s) return false;
    }
    return true;
  });
}

/** Reemplaza en un HTML-lite. `limit`: cuántas como máximo (desde la primera). */
export function replaceInHtml(html: string, find: string, text: string, limit = Infinity): { html: string; count: number } {
  const list = pieces(html);
  const found = htmlMatches(list, find).slice(0, limit);
  if (!found.length) return { html, count: 0 };
  // De atrás para adelante: los offsets de las anteriores siguen valiendo.
  for (let i = found.length - 1; i >= 0; i--) {
    const [s, e] = found[i];
    let pos = 0;
    let first = true;
    for (const p of list) {
      if (p.text === undefined) continue;
      const from = pos;
      pos += p.text.length;
      if (pos <= s || from >= e) continue;
      const a = Math.max(s, from) - from;
      const b = Math.min(e, pos) - from;
      p.text = p.text.slice(0, a) + (first ? text : '') + p.text.slice(b);
      p.raw = escapeText(p.text);
      first = false;
    }
  }
  return { html: dropEmptyMarks(list.map((p) => p.raw).join('')), count: found.length };
}

export function countInHtml(html: string, find: string): number {
  return htmlMatches(pieces(html), find).length;
}

function replaceInPlain(value: string, find: string, text: string, limit = Infinity): { text: string; count: number } {
  const found = positions(value, find).slice(0, limit);
  let out = value;
  for (let i = found.length - 1; i >= 0; i--) out = out.slice(0, found[i][0]) + text + out.slice(found[i][1]);
  return { text: out, count: found.length };
}

/** Bloques que no se pueden cambiar: los de adentro de un sincronizado sin permiso de edición. */
function lockedIndexes(blocks: DocsBlock[]): boolean[] {
  const out = new Array<boolean>(blocks.length).fill(false);
  blocks.forEach((b, i) => {
    if (b.type !== 'synced' || !(b.no_edit || b.no_access)) return;
    for (let j = i + 1; j <= subtreeEnd(blocks, i); j++) out[j] = true;
  });
  return out;
}

export interface TextEdit {
  find: string;
  with: string;
  /** Todas las coincidencias. Sin esto, `find` tiene que aparecer una sola vez. */
  all?: boolean;
}

export type TextEditResult = { ok: true; blocks: DocsBlock[]; count: number } | { ok: false; error: 'no_match' | 'multiple_matches'; index: number; matches: number };

/** Cambia `limit` coincidencias de cada campo de texto, en orden; `count`: cuántas cambió. */
function applyOne(blocks: DocsBlock[], edit: TextEdit, limit: number, locked: boolean[]): { blocks: DocsBlock[]; count: number } {
  let left = limit;
  let count = 0;
  const next = blocks.map((block, i) => {
    if (locked[i] || left <= 0) return block;
    let out = block;
    const html = (field: 'content' | 'caption') => {
      const value = out[field];
      if (!value || left <= 0) return;
      const r = replaceInHtml(value, edit.find, edit.with, left);
      if (r.count) {
        out = { ...out, [field]: r.html };
        left -= r.count;
        count += r.count;
      }
    };
    if (TEXT_TYPES.has(block.type)) html('content');
    html('caption');
    if (block.type === 'table' && block.rows?.length && left > 0) {
      const rich = isRichTable(block);
      let n = 0;
      const rows = block.rows.map((row) =>
        row.map((cell) => {
          if (left <= 0) return cell;
          const r = rich ? replaceInHtml(cell, edit.find, edit.with, left) : (({ text: t, count: c }) => ({ html: t, count: c }))(replaceInPlain(cell, edit.find, edit.with, left));
          left -= r.count;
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
  return { blocks: count ? next : blocks, count };
}

function countAll(blocks: DocsBlock[], find: string, locked: boolean[]): number {
  let n = 0;
  blocks.forEach((block, i) => {
    if (locked[i]) return;
    if (TEXT_TYPES.has(block.type) && block.content) n += countInHtml(block.content, find);
    if (block.caption) n += countInHtml(block.caption, find);
    if (block.type === 'table') {
      const rich = isRichTable(block);
      for (const row of block.rows ?? []) for (const cell of row) n += rich ? countInHtml(cell, find) : positions(cell, find).length;
    }
  });
  return n;
}

/**
 * Aplica los cambios en orden (cada uno sobre el resultado del anterior). Si uno no encuentra
 * su texto, o lo encuentra más de una vez sin `all`, no se aplica ninguno.
 */
export function applyTextEdits(blocks: DocsBlock[], edits: TextEdit[]): TextEditResult {
  const locked = lockedIndexes(blocks);
  let current = blocks;
  let total = 0;
  for (let index = 0; index < edits.length; index++) {
    const edit = edits[index];
    const matches = countAll(current, edit.find, locked);
    if (matches === 0) return { ok: false, error: 'no_match', index, matches };
    if (matches > 1 && !edit.all) return { ok: false, error: 'multiple_matches', index, matches };
    const r = applyOne(current, edit, edit.all ? Infinity : 1, locked);
    current = r.blocks;
    total += r.count;
  }
  return { ok: true, blocks: current, count: total };
}
