/**
 * Pegar texto con formato en el campo de un chat de WhatsApp (Lines e Inbox) y que llegue con el formato de
 * WhatsApp (*negrita*, _cursiva_, ~tachado~, `código`, ```bloque```, "- ", "1. ", "> ").
 *
 * - Lo que copia el botón de ChatGPT, Claude o Gemini es Markdown: **negrita**, ### títulos, [texto](url). Pegado
 *   tal cual, WhatsApp muestra los ** y los ###.
 * - Lo que se copia de Google Docs, Word, Notion o una página trae la negrita y las listas en el HTML del
 *   portapapeles, y el textarea solo toma el texto plano: se pierde todo.
 *
 * `pasteAsWa` devuelve el texto a insertar, o null si no hay nada que convertir (el navegador pega como siempre).
 * Puro salvo `htmlToWa`, que necesita un DOMParser (el del navegador, o happy-dom en los tests).
 */

/** Más que esto no se convierte: se pega como siempre. */
const MAX_HTML = 400_000;

// ───────────────────────── Markdown ─────────────────────────

// Un "# comentario" o un __init__ solos no alcanzan: un script pegado no es Markdown. Los títulos se convierten
// cuando hay alguno de estos al lado (las respuestas de las IA siempre traen ** también).
const MD_SIGNS: RegExp[] = [
  /\*\*[^*\n]+\*\*/, // **negrita**
  /~~[^~\n]+~~/, // ~~tachado~~
  /\[[^\]\n]+\]\((https?:\/\/|mailto:)[^)\s]+\)/, // [texto](url)
];

/** ¿El texto plano parece Markdown (algo que en WhatsApp se vería con los signos)? */
export function looksLikeMarkdown(text: string): boolean {
  return MD_SIGNS.some((re) => re.test(text));
}

const HOLD = '\u0000';

function mdInline(line: string): string {
  // El código va tal cual: lo de adentro no se toca.
  const codes: string[] = [];
  let s = line.replace(/`[^`\n]+`/g, (m) => {
    codes.push(m);
    return `${HOLD}c${codes.length - 1}${HOLD}`;
  });
  s = s.replace(/!\[([^\]\n]*)\]\(([^)\s]+)\)/g, (_m, _alt: string, url: string) => url);
  s = s.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (_m, label: string, url: string) => {
    const bare = url.replace(/^mailto:/, '');
    return label.trim() === url || label.trim() === bare ? bare : `${label} (${bare})`;
  });
  // **x** es negrita; después, *x* suelto es la cursiva de Markdown (en WhatsApp sería negrita). __x__ queda como
  // está: también es un nombre de Python.
  const bolds: string[] = [];
  const keepBold = (_m: string, inner: string) => {
    bolds.push(inner.trim());
    return `${HOLD}b${bolds.length - 1}${HOLD}`;
  };
  s = s.replace(/\*\*(?=\S)([^\n]*?\S)\*\*/g, keepBold);
  s = s.replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?![\w*])/g, '$1_$2_');
  s = s.replace(/~~(?=\S)([^\n]*?\S)~~/g, '~$1~');
  s = s.replace(/\\([\\`*_{}[\]()#+\-.!~>|])/g, '$1');
  s = s.replace(new RegExp(`${HOLD}b(\\d+)${HOLD}`, 'g'), (_m, i: string) => `*${bolds[Number(i)].replace(/\*/g, '')}*`);
  s = s.replace(new RegExp(`${HOLD}c(\\d+)${HOLD}`, 'g'), (_m, i: string) => codes[Number(i)]);
  return s;
}

/** Markdown → formato de WhatsApp, renglón por renglón (los bloques ``` quedan como están). */
export function markdownToWa(text: string): string {
  const out: string[] = [];
  let fence = false;
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const f = /^\s*(```|~~~)/.exec(raw);
    if (f) {
      fence = !fence;
      out.push('```');
      continue;
    }
    if (fence) {
      out.push(raw);
      continue;
    }
    const h = /^#{1,6}[ \t]+(.*?)[ \t#]*$/.exec(raw);
    if (h) {
      const title = mdInline(h[1]).replace(/\*/g, '').trim();
      out.push(title ? `*${title}*` : '');
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(raw)) {
      out.push('');
      continue;
    }
    const li = /^(\s*)[-*+][ \t]+(.*)$/.exec(raw);
    if (li) {
      out.push(`${li[1]}- ${mdInline(li[2])}`);
      continue;
    }
    out.push(mdInline(raw));
  }
  return tidy(out.join('\n'));
}

// ───────────────────────── HTML ─────────────────────────

type Mark = '*' | '_' | '~';

const BLOCK = new Set(['div', 'section', 'article', 'header', 'footer', 'aside', 'main', 'nav', 'figure', 'figcaption', 'table', 'tbody', 'thead', 'tfoot', 'tr', 'dl', 'dt', 'dd', 'address', 'center', 'form', 'fieldset', 'details', 'summary']);
const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const SKIP = new Set(['script', 'style', 'head', 'title', 'meta', 'link', 'template', 'noscript', 'svg', 'button', 'select', 'option', 'textarea', 'input', 'img', 'video', 'audio', 'iframe', 'object']);

function styleOf(el: Element): string {
  return (el.getAttribute('style') ?? '').toLowerCase();
}

function styleProp(style: string, prop: string): string | null {
  const m = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`).exec(style);
  return m ? m[1].trim() : null;
}

/** Las marcas que pone este elemento (por etiqueta o por estilo en línea, como Google Docs). `null`: saca la negrita. */
function marksOf(el: Element): { add: Mark[]; unbold: boolean } {
  const tag = el.tagName.toLowerCase();
  const add: Mark[] = [];
  const st = styleOf(el);
  const weight = styleProp(st, 'font-weight');
  const unbold = weight !== null && /^(normal|[1-5]00|lighter)/.test(weight);
  if (!unbold && (tag === 'b' || tag === 'strong' || (weight !== null && /^(bold|bolder|[6-9]00)/.test(weight)))) add.push('*');
  const fs = styleProp(st, 'font-style');
  if (tag === 'i' || tag === 'em' || tag === 'cite' || (fs !== null && /^(italic|oblique)/.test(fs))) add.push('_');
  const td = styleProp(st, 'text-decoration') ?? styleProp(st, 'text-decoration-line');
  if (tag === 's' || tag === 'del' || tag === 'strike' || (td !== null && td.includes('line-through'))) add.push('~');
  return { add, unbold };
}

/** ¿El HTML tiene algo de formato que el texto plano perdería? (Solo links no cuenta: el menú de una página no.) */
function hasFormat(root: Element): boolean {
  // Una tabla (Sheets, Excel) se pega como siempre: el texto plano ya trae las columnas separadas.
  if (root.querySelector('table')) return false;
  if (root.querySelector('b, strong, i, em, s, del, strike, code, pre, li, blockquote, h1, h2, h3, h4, h5, h6')) {
    // El envoltorio de Google Docs es un <b style="font-weight:normal">: no cuenta.
    for (const el of Array.from(root.querySelectorAll('b, strong, i, em, s, del, strike, code, pre, li, blockquote, h1, h2, h3, h4, h5, h6'))) {
      const tag = el.tagName.toLowerCase();
      if ((tag === 'b' || tag === 'strong') && marksOf(el).unbold) continue;
      if ((el.textContent ?? '').trim()) return true;
    }
  }
  for (const el of Array.from(root.querySelectorAll('[style]'))) {
    if (marksOf(el).add.length && (el.textContent ?? '').trim()) return true;
  }
  return false;
}

/** Pone la marca alrededor del texto sin tomar los espacios de las puntas (WhatsApp no pinta "* así *"). */
function wrap(text: string, mark: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  if (!m || !m[2]) return text;
  return `${m[1]}${mark}${m[2]}${mark}${m[3]}`;
}

interface Walk {
  open: Set<Mark>;
  pre: boolean;
}

function inline(node: Node, w: Walk): string {
  if (node.nodeType === 3) {
    const t = node.textContent ?? '';
    return w.pre ? t : t.replace(/[ \t\r\n\f]+/g, ' ');
  }
  if (node.nodeType !== 1) return '';
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (SKIP.has(tag)) return '';
  if (tag === 'br') return '\n';
  if (tag === 'pre') return `${ONE}\`\`\`\n${(el.textContent ?? '').replace(/\n+$/, '')}\n\`\`\`${ONE}`;
  if (tag === 'code') {
    const c = (el.textContent ?? '').replace(/\s+/g, ' ');
    return c.trim() ? wrap(c, '`') : c;
  }
  if (tag === 'ul' || tag === 'ol') return `${ONE}${list(el, w)}${ONE}`;
  if (tag === 'blockquote') {
    const body = tidy(children(el, w)).trim();
    return body ? `${ONE}${body.split('\n').map((l) => (l.trim() ? `> ${l}` : '>')).join('\n')}${ONE}` : '';
  }
  if (HEADINGS.has(tag)) {
    const body = children(el, { ...w, open: new Set([...w.open, '*']) }).replace(/\s+/g, ' ').trim();
    return body ? `${ONE}${w.open.has('*') ? body : `*${body.replace(/\*/g, '')}*`}${ONE}` : ONE;
  }
  const { add, unbold } = marksOf(el);
  const fresh = add.filter((m) => !w.open.has(m));
  const open = new Set(w.open);
  if (unbold) open.delete('*');
  for (const m of fresh) open.add(m);
  let body = children(el, { ...w, open });
  if (tag === 'a') {
    const href = (el.getAttribute('href') ?? '').trim();
    const label = body.replace(/\s+/g, ' ').trim();
    if (/^(https?:|mailto:)/i.test(href)) {
      const bare = href.replace(/^mailto:/i, '');
      if (!label) body = bare;
      else if (label !== href && label !== bare && !label.includes(bare)) body = `${body} (${bare})`;
    }
  }
  // Las marcas no cruzan renglones: WhatsApp no pinta *a\nb*.
  for (const m of fresh.reverse()) body = body.replace(/[^\n\u0001\u0002]+/g, (seg) => wrap(seg, m));
  if (tag === 'p') return `${gap(el)}${body}${gap(el)}`;
  if (BLOCK.has(tag) || tag === 'li') return `${ONE}${body}${ONE}`;
  return body;
}

function children(el: Element, w: Walk): string {
  let s = '';
  for (const c of Array.from(el.childNodes)) s += inline(c, w);
  return s;
}

function list(el: Element, w: Walk, depth = 0): string {
  const ordered = el.tagName.toLowerCase() === 'ol';
  let n = Number(el.getAttribute('start') ?? '1') || 1;
  const lines: string[] = [];
  const pad = '  '.repeat(depth);
  for (const li of Array.from(el.children)) {
    if (li.tagName.toLowerCase() !== 'li') continue;
    let own = '';
    const nested: string[] = [];
    for (const c of Array.from(li.childNodes)) {
      const tag = c.nodeType === 1 ? (c as Element).tagName.toLowerCase() : '';
      if (tag === 'ul' || tag === 'ol') nested.push(list(c as Element, w, depth + 1));
      else own += inline(c, w);
    }
    const text = tidy(own).trim().replace(/\n+/g, ' ');
    lines.push(`${pad}${ordered ? `${n}.` : '-'} ${text}`);
    n += 1;
    lines.push(...nested.filter(Boolean));
  }
  return lines.join('\n');
}

// Saltos que pide un bloque, como innerText: un renglón nuevo (ONE) o, después de un párrafo con margen, uno en
// blanco (TWO). Los pedidos seguidos no se suman (se queda el mayor); los <br> sí se suman.
const ONE = '\u0001';
const TWO = '\u0002';

/** Un <p> de Google Docs viene con margin-top:0 y margin-bottom:0: renglón nuevo y no renglón en blanco. */
function gap(el: Element): string {
  const st = styleOf(el);
  const zero = (v: string | null) => v !== null && /^0(\.0+)?(pt|px|em|rem|cm|in)?$/.test(v);
  return zero(styleProp(st, 'margin-top')) && zero(styleProp(st, 'margin-bottom')) ? ONE : TWO;
}

function breaks(s: string): string {
  return s
    .replace(/^[\n\u0001\u0002]*[\u0001\u0002][\n\u0001\u0002]*|[\n\u0001\u0002]*[\u0001\u0002][\n\u0001\u0002]*$/g, '')
    .replace(/[\n\u0001\u0002]*[\u0001\u0002][\n\u0001\u0002]*/g, (run) => {
      const n = (run.match(/\n/g) ?? []).length;
      return '\n'.repeat(n + (run.includes(TWO) ? 2 : 1));
    });
}

/** Espacios de más: en las puntas de cada renglón, y nunca más de un renglón en blanco seguido. */
function tidy(s: string): string {
  return breaks(s)
    .split('\n')
    .map((l) => l.replace(/[ \t\u00a0]+$/g, '').replace(/^ (?=\S)/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+|\n+$/g, '');
}

/** HTML del portapapeles → formato de WhatsApp, o null si no trae formato. */
export function htmlToWa(html: string, parser: DOMParser): string | null {
  if (!html || html.length > MAX_HTML) return null;
  const doc = parser.parseFromString(html, 'text/html');
  const root = doc.body;
  if (!root || !hasFormat(root)) return null;
  const out = tidy(children(root, { open: new Set(), pre: false }).replace(/\u00a0/g, ' '));
  return out.trim() ? out : null;
}

// ───────────────────────── Entrada ─────────────────────────

/**
 * Qué insertar al pegar. Primero el Markdown del texto plano (los botones de copiar de las IA lo ponen ahí, junto a
 * un HTML), después el HTML con formato (Docs, Word, páginas). null: no hay nada que convertir.
 */
export function pasteAsWa(data: { text: string; html: string }, parser?: DOMParser | null): string | null {
  const text = data.text ?? '';
  if (text && looksLikeMarkdown(text)) {
    const md = markdownToWa(text);
    return md !== text ? md : null;
  }
  if (!parser || !data.html) return null;
  const out = htmlToWa(data.html, parser);
  if (out === null) return null;
  return out === text.replace(/\r\n?/g, '\n').trim() ? null : out;
}
