import type { DocsBlock } from './docs-types';
import { blockIndent, listNumbers } from './docs-blocks';
import { databaseTable } from './docs-database';
import { flattenContainers } from './docs-columns';
import { isRichTable } from './docs-table-cells';

/**
 * Bloques de Docs → Markdown (export). Puro, sin DB ni DOM: el contenido de
 * los bloques es HTML-lite ya sanitizado (strong/em/u/s/code/a/br), así que
 * alcanza con un reemplazo de tags acotado.
 */

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&#x27;': "'",
  '&nbsp;': ' ',
};

export function decodeEntities(text: string): string {
  return text
    .replace(/&(amp|lt|gt|quot|nbsp|#39|#x27);/g, (m) => ENTITIES[m] ?? m)
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)));
}

/** HTML-lite en línea → texto plano. */
export function inlineHtmlToText(html: string): string {
  return decodeEntities(html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ''));
}

function escapeMd(text: string): string {
  return text.replace(/([\\`*_[\]])/g, '\\$1');
}

/** Código en línea: el texto tal cual (sin escapes, que adentro no valen) y un cerco más largo que cualquier ` del texto. */
function codeSpan(text: string): string {
  if (!text) return '';
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((r) => r.length));
  const fence = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

type InlineTok = { kind: 'text'; s: string } | { kind: 'open' | 'close'; mark: string };

/**
 * Markdown no abre ni cierra una marca junto a un espacio (`**hola **` se ve
 * con asteriscos): los espacios del borde pasan afuera y las marcas que quedan
 * vacías se van.
 */
function tidyMarks(toks: InlineTok[]): string {
  let changed = true;
  for (let pass = 0; changed && pass < 50; pass++) {
    changed = false;
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      const next = toks[i + 1];
      const prev = toks[i - 1];
      if (t.kind === 'open' && next?.kind === 'text') {
        const ws = /^\s+/.exec(next.s)?.[0];
        if (ws) {
          next.s = next.s.slice(ws.length);
          toks.splice(i, 0, { kind: 'text', s: ws });
          changed = true;
          i++;
        }
      } else if (t.kind === 'close' && prev?.kind === 'text') {
        const ws = /\s+$/.exec(prev.s)?.[0];
        if (ws) {
          prev.s = prev.s.slice(0, -ws.length);
          toks.splice(i + 1, 0, { kind: 'text', s: ws });
          changed = true;
        }
      }
    }
    // Texto vacío entre medio y marcas sin nada adentro.
    for (let i = toks.length - 1; i >= 0; i--) {
      const t = toks[i];
      if (t.kind === 'text' && !t.s) {
        toks.splice(i, 1);
        changed = true;
      }
    }
    for (let i = 0; i < toks.length - 1; i++) {
      const a = toks[i];
      const b = toks[i + 1];
      if (a.kind === 'open' && b.kind === 'close' && a.mark === b.mark) {
        toks.splice(i, 2);
        changed = true;
        i = Math.max(-1, i - 2);
      }
    }
  }
  return toks.map((t) => (t.kind === 'text' ? t.s : t.mark)).join('');
}

const MARKS: Record<string, string> = { strong: '**', b: '**', em: '*', i: '*', s: '~~', strike: '~~', del: '~~' };

/** HTML-lite en línea → Markdown en línea. */
export function inlineHtmlToMd(html: string): string {
  if (!html) return '';
  const toks: InlineTok[] = [];
  const text = (s: string) => {
    const last = toks[toks.length - 1];
    if (last?.kind === 'text') last.s += s;
    else toks.push({ kind: 'text', s });
  };
  const re = /<(\/?)([a-z]+)([^>]*)>|([^<]+)/gi;
  const linkStack: string[] = [];
  // Ecuación en línea: $LaTeX$ (el texto del span es el mismo LaTeX y se saltea).
  let inTex = false;
  // Código en línea: se junta el texto y sale entero al cerrar.
  let code: string | null = null;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (m[4] !== undefined) {
      if (code !== null) code += decodeEntities(m[4]);
      else if (!inTex) text(escapeMd(decodeEntities(m[4])));
      continue;
    }
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    if (code !== null) {
      // Un código en línea no tiene renglones: el salto queda como espacio.
      if (tag === 'br') code += ' ';
      else if (tag === 'code' && closing) {
        text(codeSpan(code));
        code = null;
      }
      continue;
    }
    if (tag === 'span') {
      const tex = /data-tex="([^"]*)"/i.exec(m[3])?.[1];
      if (!closing && tex !== undefined) {
        text(`$${decodeEntities(tex)}$`);
        inTex = true;
      } else if (closing) inTex = false;
      continue;
    }
    const mark = MARKS[tag];
    if (mark) {
      toks.push({ kind: closing ? 'close' : 'open', mark });
      continue;
    }
    switch (tag) {
      case 'code':
        if (!closing) code = '';
        break;
      case 'br':
        text('  \n');
        break;
      case 'a': {
        if (!closing) {
          const href = /href="([^"]*)"/i.exec(m[3])?.[1] ?? '';
          linkStack.push(decodeEntities(href));
          text('[');
        } else {
          text(`](${linkStack.pop() ?? ''})`);
        }
        break;
      }
      default:
        // <u> y cualquier otra marca: Markdown no la tiene, queda el texto.
        break;
    }
  }
  if (code !== null) text(codeSpan(code));
  return tidyMarks(toks);
}

/** Un renglón de texto que empieza como lista, título o cita se escapa, para que siga siendo texto. */
function escapeLineStarts(md: string): string {
  return md
    .split('\n')
    .map((l) =>
      l
        // 1. / 1)  → lista numerada
        .replace(/^(\s*)(\d{1,9})([.)])(?=\s|$)/, '$1$2\\$3')
        // - / +  → lista; # … ###### → título; > → cita
        .replace(/^(\s*)(?=[-+](?:\s|$)|#{1,6}(?:\s|$)|>)/, '$1\\')
        // --- o === solos → separador o subrayado de título
        .replace(/^(\s*)(?=(?:=+|-+)\s*$)/, '$1\\'),
    )
    .join('\n');
}

function tableToMd(header: string[], rows: string[][]): string {
  const width = Math.max(header.length, ...rows.map((r) => r.length), 1);
  const cell = (v: string | undefined) => (v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ').trim();
  const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => cell(cells[i])).join(' | ')} |`;
  return [line(header), `| ${Array.from({ length: width }, () => '---').join(' | ')} |`, ...rows.map(line)].join('\n');
}

export interface BlocksToMarkdownOptions {
  /** URL de un bloque image/file (la del proxy con permisos, nunca la del storage). Sin esto se exporta solo el nombre. */
  fileHref?: (blockId: string) => string;
}

export function blocksToMarkdown(input: DocsBlock[], title?: string, opts: BlocksToMarkdownOptions = {}): string {
  // Columnas y sincronizados: su contenido en orden, sin el contenedor.
  const blocks = flattenContainers(input);
  const parts: string[] = [];
  if (title && title.trim()) parts.push(`# ${title.trim()}`);
  const numbers = listNumbers(blocks);
  const LISTISH = new Set(['bulleted_list_item', 'numbered_list_item', 'todo', 'toggle']);
  let prevType: string | null = null;
  // Texto de un bloque: si un renglón empieza como lista o título, se escapa.
  const body = (html: string) => escapeLineStarts(inlineHtmlToMd(html));
  blocks.forEach((b, i) => {
    // Hijos (Tab): dos espacios por nivel, pegados al bloque de arriba.
    const depth = blockIndent(b);
    const pad = '  '.repeat(depth);
    // Ítems seguidos del mismo tipo y los hijos van pegados (sin línea en blanco).
    const listContinues = prevType !== null && ((prevType === b.type && LISTISH.has(b.type)) || depth > 0);
    let text: string;
    switch (b.type) {
      case 'heading': {
        const level = Math.min((b.level ?? 1) + 1, 4);
        text = `${'#'.repeat(level)} ${inlineHtmlToMd(b.content)}`;
        break;
      }
      case 'bulleted_list_item':
      case 'toggle':
        text = `- ${body(b.content)}`;
        break;
      case 'numbered_list_item':
        text = `${numbers[i] || 1}. ${body(b.content)}`;
        break;
      case 'todo':
        text = `- [${b.checked ? 'x' : ' '}] ${body(b.content)}`;
        break;
      case 'quote':
        text = body(b.content)
          .split('\n')
          .map((l) => `> ${l}`)
          .join('\n');
        break;
      case 'callout':
        text = body(b.content)
          .split('\n')
          .map((l, n) => `> ${n === 0 && b.icon ? `${b.icon} ` : ''}${l}`)
          .join('\n');
        break;
      case 'code':
        text = `\`\`\`${b.language ?? ''}\n${inlineHtmlToText(b.content)}\n\`\`\``;
        break;
      case 'divider':
        text = '---';
        break;
      case 'image':
      case 'file':
      case 'video':
      case 'audio':
      case 'pdf': {
        const name = escapeMd(b.name || 'file');
        const href = opts.fileHref?.(b.id);
        text = href ? `${b.type === 'image' ? '!' : ''}[${name}](${href})` : name;
        if (b.caption) text += `\n${inlineHtmlToMd(b.caption)}`;
        break;
      }
      case 'bookmark':
      case 'embed':
        text = b.link ? `[${escapeMd(b.link.title || b.link.url)}](${b.link.url})` : '';
        break;
      case 'equation':
        text = `$$\n${inlineHtmlToText(b.content)}\n$$`;
        break;
      case 'button':
        text = b.button?.action === 'link' && b.button.url ? `[${escapeMd(b.button.label || b.button.url)}](${b.button.url})` : '';
        break;
      case 'toc':
      case 'breadcrumb':
        text = '';
        break;
      case 'board':
        text = b.board_id ? `[Board](/app/board/${b.board_id})` : '';
        break;
      case 'design':
        text = b.design_id ? `[Design](/app/design/${b.design_id})` : '';
        break;
      case 'table': {
        // Con celdas en HTML-lite el formato sale en Markdown (negrita, links); si no, el texto tal cual.
        const rows = isRichTable(b) ? (b.rows ?? []).map((r) => r.map((c) => inlineHtmlToMd(c))) : (b.rows ?? []);
        text = rows.length ? tableToMd(rows[0], rows.slice(1)) : '';
        break;
      }
      case 'database': {
        // La vista activa (filtro, orden y propiedades visibles), como la ve quien la armó.
        const table = databaseTable(b);
        text = tableToMd(table.header, table.rows);
        break;
      }
      default:
        text = body(b.content);
    }
    prevType = b.type;
    if (!text.trim()) return;
    if (pad) text = text.split('\n').map((l) => pad + l).join('\n');
    if (listContinues && parts.length > 0) parts[parts.length - 1] += `\n${text}`;
    else parts.push(text);
  });
  return `${parts.join('\n\n')}\n`;
}
