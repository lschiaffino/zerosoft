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

/** HTML-lite en línea → Markdown en línea. */
export function inlineHtmlToMd(html: string): string {
  if (!html) return '';
  let out = '';
  const re = /<(\/?)([a-z]+)([^>]*)>|([^<]+)/gi;
  const linkStack: string[] = [];
  // Ecuación en línea: $LaTeX$ (el texto del span es el mismo LaTeX y se saltea).
  let inTex = false;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (m[4] !== undefined) {
      if (!inTex) out += escapeMd(decodeEntities(m[4]));
      continue;
    }
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    if (tag === 'span') {
      const tex = /data-tex="([^"]*)"/i.exec(m[3])?.[1];
      if (!closing && tex !== undefined) {
        out += `$${decodeEntities(tex)}$`;
        inTex = true;
      } else if (closing) inTex = false;
      continue;
    }
    switch (tag) {
      case 'strong':
      case 'b':
        out += '**';
        break;
      case 'em':
      case 'i':
        out += '_';
        break;
      case 's':
      case 'strike':
      case 'del':
        out += '~~';
        break;
      case 'code':
        out += '`';
        break;
      case 'br':
        out += '  \n';
        break;
      case 'a': {
        if (!closing) {
          const href = /href="([^"]*)"/i.exec(m[3])?.[1] ?? '';
          linkStack.push(decodeEntities(href));
          out += '[';
        } else {
          out += `](${linkStack.pop() ?? ''})`;
        }
        break;
      }
      default:
        // <u> y cualquier otra marca: Markdown no la tiene, queda el texto.
        break;
    }
  }
  return out;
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
        text = `- ${inlineHtmlToMd(b.content)}`;
        break;
      case 'numbered_list_item':
        text = `${numbers[i] || 1}. ${inlineHtmlToMd(b.content)}`;
        break;
      case 'todo':
        text = `- [${b.checked ? 'x' : ' '}] ${inlineHtmlToMd(b.content)}`;
        break;
      case 'quote':
        text = inlineHtmlToMd(b.content)
          .split('\n')
          .map((l) => `> ${l}`)
          .join('\n');
        break;
      case 'callout':
        text = inlineHtmlToMd(b.content)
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
        text = inlineHtmlToMd(b.content);
    }
    prevType = b.type;
    if (!text.trim()) return;
    if (pad) text = text.split('\n').map((l) => pad + l).join('\n');
    if (listContinues && parts.length > 0) parts[parts.length - 1] += `\n${text}`;
    else parts.push(text);
  });
  return `${parts.join('\n\n')}\n`;
}
