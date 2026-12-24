/**
 * Colores de sintaxis para los bloques de código de Docs. Un tokenizador chico y propio (sin
 * dependencias): reconoce comentarios, textos, números, palabras clave y, según el lenguaje,
 * etiquetas, atributos y claves. No analiza la gramática: alcanza para leer un fragmento con
 * comodidad, que es lo que hace el resaltado de Notion en un bloque de código.
 *
 * Puro (sin DOM): el editor pinta los rangos con la API de resaltados del navegador sin tocar el
 * texto editable, y la vista de lectura arma <span> con `highlightCodeHtml`.
 */

export type CodeTokenType = 'comment' | 'string' | 'number' | 'keyword' | 'literal' | 'tag' | 'attr' | 'key' | 'meta';

export interface CodeToken {
  start: number;
  end: number;
  type: CodeTokenType;
}

/** Tope de texto que se colorea (un bloque más largo queda sin color, no se cuelga el editor). */
export const CODE_HIGHLIGHT_MAX = 20_000;

type Family = 'c' | 'hash' | 'sql' | 'markup' | 'css' | 'json' | 'diff' | 'plain';

interface Lang {
  family: Family;
  keywords?: Set<string>;
  literals?: Set<string>;
  /** Las palabras clave no distinguen mayúsculas (SQL). */
  insensitive?: boolean;
  /** Comentario de línea con `--` (SQL, Lua, Haskell). */
  dashComments?: boolean;
  /** Textos con triple comilla (Python). */
  tripleQuotes?: boolean;
  /** `` ` `` abre un texto (JS, Go, Kotlin no). */
  backticks?: boolean;
  /** `'x'` es un texto (en Rust y Swift es otra cosa). */
  noSingleQuotes?: boolean;
  /** `#` abre un comentario además de `//` (PHP). */
  hashComments?: boolean;
  /** `@nombre` y `#include`: decoradores, anotaciones, directivas. */
  meta?: RegExp;
}

const words = (s: string) => new Set(s.split(' '));

const JS_KEYWORDS = words(
  'abstract as async await break case catch class const continue debugger declare default delete do else enum export extends finally for from function get if implements import in infer instanceof interface is keyof let module namespace new of package private protected public readonly return satisfies set static super switch this throw try type typeof var void while with yield',
);
const C_LITERALS = words('true false null undefined NaN Infinity nil None True False nullptr NULL');

const LANGS: Record<string, Lang> = {
  javascript: { family: 'c', keywords: JS_KEYWORDS, literals: C_LITERALS, backticks: true, meta: /^@[\w$.]+/ },
  go: {
    family: 'c',
    keywords: words('break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var'),
    literals: words('true false nil iota'),
    backticks: true,
  },
  java: {
    family: 'c',
    keywords: words(
      'abstract assert break case catch class const continue default do else enum extends final finally for goto if implements import instanceof interface native new package private protected public record return sealed static strictfp super switch synchronized this throw throws transient try var void volatile while yield boolean byte char double float int long short',
    ),
    literals: words('true false null'),
    meta: /^@\w+/,
  },
  c: {
    family: 'c',
    keywords: words(
      'auto break case catch class const constexpr continue default delete do else enum explicit extern for friend goto if inline namespace new noexcept operator private protected public register return sizeof static struct switch template this throw try typedef typename union using virtual void volatile while bool char double float int long short signed unsigned',
    ),
    literals: words('true false nullptr NULL'),
    meta: /^#\s*\w+/,
  },
  csharp: {
    family: 'c',
    keywords: words(
      'abstract as async await base break case catch checked class const continue default delegate do else enum event explicit extern finally fixed for foreach get goto if implicit in init interface internal is lock namespace new operator out override params private protected public readonly record ref return sealed set sizeof static struct switch this throw try typeof unchecked unsafe using var virtual void volatile while yield bool byte char decimal double float int long object short string uint ulong',
    ),
    literals: words('true false null'),
    meta: /^#\s*\w+/,
  },
  rust: {
    family: 'c',
    keywords: words(
      'as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while',
    ),
    literals: words('true false None Some Ok Err'),
    noSingleQuotes: true,
    meta: /^#!?\[[^\]\n]*\]/,
  },
  swift: {
    family: 'c',
    keywords: words(
      'actor as associatedtype async await break case catch class continue default defer deinit do else enum extension fallthrough fileprivate final for func guard if import in init inout internal is lazy let mutating nonisolated open operator override private protocol public repeat rethrows return self Self some static struct subscript super switch throw throws try typealias var weak where while',
    ),
    literals: words('true false nil'),
    noSingleQuotes: true,
    meta: /^@\w+/,
  },
  kotlin: {
    family: 'c',
    keywords: words(
      'abstract as break by catch class companion const constructor continue data do else enum final finally for fun if import in init inline interface internal is lateinit object open operator override package private protected public return sealed super suspend this throw try typealias val var when where while',
    ),
    literals: words('true false null'),
    meta: /^@\w+/,
  },
  php: {
    family: 'c',
    keywords: words(
      'abstract and as break case catch class clone const continue declare default do echo else elseif enum extends final finally fn for foreach function global if implements include instanceof interface match namespace new or print private protected public readonly require return static switch throw trait try use var while yield',
    ),
    literals: words('true false null TRUE FALSE NULL'),
    hashComments: true,
  },
  dart: {
    family: 'c',
    keywords: words(
      'abstract as assert async await break case catch class const continue default do dynamic else enum export extends extension external factory final finally for get if implements import in is late library mixin new on operator part required return set static super switch this throw try typedef var void while with yield',
    ),
    literals: words('true false null'),
    meta: /^@\w+/,
  },
  scala: {
    family: 'c',
    keywords: words(
      'abstract case catch class def do else enum extends final finally for given if implicit import lazy match new object override package private protected return sealed super this throw trait try type using val var while with yield',
    ),
    literals: words('true false null'),
    meta: /^@\w+/,
  },
  graphql: {
    family: 'hash',
    keywords: words('query mutation subscription fragment on type interface union enum input scalar schema extend implements directive'),
    literals: words('true false null'),
    meta: /^@\w+/,
  },
  python: {
    family: 'hash',
    keywords: words(
      'and as assert async await break case class continue def del elif else except finally for from global if import in is lambda match nonlocal not or pass raise return try while with yield',
    ),
    literals: words('True False None self'),
    tripleQuotes: true,
    meta: /^@[\w.]+/,
  },
  ruby: {
    family: 'hash',
    keywords: words(
      'alias and begin break case class def defined do else elsif end ensure for if in module next not or redo require rescue retry return self super then undef unless until when while yield',
    ),
    literals: words('true false nil'),
  },
  shell: {
    family: 'hash',
    keywords: words('if then else elif fi for while until do done case esac in function select return exit export local readonly declare unset source alias echo cd set sudo'),
    literals: words('true false'),
  },
  r: {
    family: 'hash',
    keywords: words('function if else for while repeat break next return in library require'),
    literals: words('TRUE FALSE NULL NA Inf NaN'),
  },
  yaml: { family: 'hash', literals: words('true false null yes no on off True False Null') },
  docker: {
    family: 'hash',
    keywords: words('FROM RUN CMD LABEL MAINTAINER EXPOSE ENV ADD COPY ENTRYPOINT VOLUME USER WORKDIR ARG ONBUILD STOPSIGNAL HEALTHCHECK SHELL AS'),
  },
  sql: {
    family: 'sql',
    insensitive: true,
    dashComments: true,
    keywords: words(
      'add all alter and as asc begin between by case check column commit constraint create cross database default delete desc distinct drop else end exists foreign from full group having if in index inner insert into is join key left like limit not offset on or order outer primary references returning right rollback select set table then transaction union unique update values view when where with',
    ),
    literals: words('true false null'),
  },
  html: { family: 'markup' },
  css: { family: 'css' },
  json: { family: 'json' },
  diff: { family: 'diff' },
};

const ALIASES: Record<string, string> = {
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  node: 'javascript',
  typescript: 'javascript',
  ts: 'javascript',
  tsx: 'javascript',
  golang: 'go',
  'c++': 'c',
  cpp: 'c',
  h: 'c',
  'objective-c': 'c',
  'c#': 'csharp',
  cs: 'csharp',
  rs: 'rust',
  kt: 'kotlin',
  py: 'python',
  rb: 'ruby',
  bash: 'shell',
  sh: 'shell',
  zsh: 'shell',
  console: 'shell',
  terminal: 'shell',
  yml: 'yaml',
  toml: 'yaml',
  dockerfile: 'docker',
  postgres: 'sql',
  postgresql: 'sql',
  mysql: 'sql',
  sqlite: 'sql',
  xml: 'html',
  svg: 'html',
  vue: 'html',
  scss: 'css',
  less: 'css',
  jsonc: 'json',
  json5: 'json',
  patch: 'diff',
};

/** Lenguaje sin nombre (o que no conocemos): se adivina poco y con lo más seguro. */
const GENERIC: Lang = {
  family: 'c',
  keywords: words(
    'function const let var return if else for while do switch case break continue import from export default class extends new try catch finally throw async await def elif lambda pass func package struct interface type enum public private protected static void fn impl use match',
  ),
  literals: C_LITERALS,
  backticks: true,
  hashComments: true,
};

/** Clave interna del lenguaje que la persona escribió ("TypeScript", "c++", "Shell"), o null si no lo conocemos. */
export function codeLanguageKey(language: string | null | undefined): string | null {
  const raw = (language ?? '').trim().toLowerCase();
  if (!raw) return null;
  if (LANGS[raw]) return raw;
  return ALIASES[raw] ?? null;
}

/** Sin color a propósito: texto plano, Markdown y Mermaid (que se dibuja como diagrama). */
function isPlainLanguage(language: string | null | undefined): boolean {
  const raw = (language ?? '').trim().toLowerCase();
  return raw === 'plain text' || raw === 'plain' || raw === 'text' || raw === 'txt' || raw === 'markdown' || raw === 'md' || raw === 'mermaid';
}

function langFor(language: string | null | undefined, text: string): Lang | null {
  if (isPlainLanguage(language)) return null;
  const key = codeLanguageKey(language);
  if (key) return LANGS[key];
  // Sin lenguaje (o uno desconocido): por la forma del texto.
  const head = text.trimStart();
  if (/^[{[]/.test(head) && /^[\s{}[\]",:\w.+-]*"[^"\n]*"\s*:/.test(head)) return LANGS.json;
  if (/^<(?:!doctype|\/?[a-zA-Z][\w-]*[\s>/])/i.test(head)) return LANGS.html;
  if (/^(?:diff --git|--- |@@ )/.test(head)) return LANGS.diff;
  if (/^\s*(?:\$ |#!\/)/.test(text)) return LANGS.shell;
  return GENERIC;
}

const IDENT_START = /[A-Za-z_$]/;
const IDENT = /[\w$]/;
const NUMBER_RE = /^(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)[a-zA-Z%]*/;

/** Fin de un texto entre comillas que abre en `i` (respeta `\`); un texto de una línea termina en el salto. */
function stringEnd(text: string, i: number, quote: string, multiline: boolean): number {
  let j = i + quote.length;
  while (j < text.length) {
    const ch = text[j];
    if (ch === '\\') {
      j += 2;
      continue;
    }
    if (text.startsWith(quote, j)) return j + quote.length;
    if (ch === '\n' && !multiline) return j;
    j++;
  }
  return text.length;
}

function lineEnd(text: string, i: number): number {
  const j = text.indexOf('\n', i);
  return j === -1 ? text.length : j;
}

function tokenizeGeneral(text: string, lang: Lang): CodeToken[] {
  const out: CodeToken[] = [];
  const push = (start: number, end: number, type: CodeTokenType) => {
    if (end > start) out.push({ start, end, type });
  };
  const hash = lang.family === 'hash' || lang.hashComments;
  const slash = lang.family === 'c' || lang.family === 'sql';
  let i = 0;
  // Principio de línea (solo espacios antes): ahí valen las directivas y, en YAML, las claves.
  let lineStart = true;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\n') {
      lineStart = true;
      i++;
      continue;
    }
    if (ch === ' ' || ch === '\t') {
      i++;
      continue;
    }
    const wasLineStart = lineStart;
    lineStart = false;
    // Directivas y decoradores (#include, @Override, #[derive]): antes que los comentarios con `#`.
    if (lang.meta && (ch === '@' || ch === '#') && (ch === '@' || wasLineStart)) {
      const m = lang.meta.exec(text.slice(i, i + 200));
      if (m) {
        push(i, i + m[0].length, 'meta');
        i += m[0].length;
        continue;
      }
    }
    // Comentarios.
    if (slash && ch === '/' && text[i + 1] === '/' && lang.family === 'c') {
      const end = lineEnd(text, i);
      push(i, end, 'comment');
      i = end;
      continue;
    }
    if (slash && ch === '/' && text[i + 1] === '*') {
      const close = text.indexOf('*/', i + 2);
      const end = close === -1 ? text.length : close + 2;
      push(i, end, 'comment');
      i = end;
      continue;
    }
    if (hash && ch === '#' && (i === 0 || /\s/.test(text[i - 1]))) {
      const end = lineEnd(text, i);
      push(i, end, 'comment');
      i = end;
      continue;
    }
    if (lang.dashComments && ch === '-' && text[i + 1] === '-') {
      const end = lineEnd(text, i);
      push(i, end, 'comment');
      i = end;
      continue;
    }
    // Textos.
    if (lang.tripleQuotes && (text.startsWith('"""', i) || text.startsWith("'''", i))) {
      const end = stringEnd(text, i, text.slice(i, i + 3), true);
      push(i, end, 'string');
      i = end;
      continue;
    }
    if (ch === '"' || (ch === "'" && !lang.noSingleQuotes) || (ch === '`' && lang.backticks)) {
      const end = stringEnd(text, i, ch, ch === '`');
      push(i, end, 'string');
      i = end;
      continue;
    }
    // Números (no pegados a un identificador: "h1" no es un número).
    if (/\d/.test(ch) && !(i > 0 && IDENT.test(text[i - 1]))) {
      const m = NUMBER_RE.exec(text.slice(i, i + 64));
      if (m) {
        push(i, i + m[0].length, 'number');
        i += m[0].length;
        continue;
      }
    }
    // Palabras.
    if (IDENT_START.test(ch)) {
      let j = i + 1;
      while (j < text.length && IDENT.test(text[j])) j++;
      const word = text.slice(i, j);
      const probe = lang.insensitive ? word.toLowerCase() : word;
      // YAML: `clave:` al principio de la línea (o después de "- ").
      if (lang === LANGS.yaml && text[j] === ':' && (wasLineStart || /-\s+$/.test(text.slice(Math.max(0, i - 3), i)))) push(i, j, 'key');
      else if (lang.keywords?.has(probe)) push(i, j, 'keyword');
      else if (lang.literals?.has(probe)) push(i, j, 'literal');
      i = j;
      continue;
    }
    i++;
  }
  return out;
}

function tokenizeJson(text: string): CodeToken[] {
  const out: CodeToken[] = [];
  const re = /"(?:[^"\\\n]|\\.)*"?|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\b(?:true|false|null)\b|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const start = m.index;
    const end = start + m[0].length;
    const first = m[0][0];
    let type: CodeTokenType;
    if (first === '"') type = /^\s*:/.test(text.slice(end, end + 8)) ? 'key' : 'string';
    else if (first === '/') type = 'comment';
    else if (first === 't' || first === 'f' || first === 'n') type = 'literal';
    else type = 'number';
    out.push({ start, end, type });
  }
  return out;
}

function tokenizeMarkup(text: string): CodeToken[] {
  const out: CodeToken[] = [];
  let i = 0;
  while (i < text.length) {
    const lt = text.indexOf('<', i);
    if (lt === -1) break;
    if (text.startsWith('<!--', lt)) {
      const close = text.indexOf('-->', lt + 4);
      const end = close === -1 ? text.length : close + 3;
      out.push({ start: lt, end, type: 'comment' });
      i = end;
      continue;
    }
    const m = /^<\/?[A-Za-z!?][\w:.-]*/.exec(text.slice(lt, lt + 80));
    if (!m) {
      i = lt + 1;
      continue;
    }
    out.push({ start: lt, end: lt + m[0].length, type: 'tag' });
    // Atributos hasta el `>` de cierre.
    let j = lt + m[0].length;
    while (j < text.length && text[j] !== '>') {
      const ch = text[j];
      if (ch === '"' || ch === "'") {
        const end = stringEnd(text, j, ch, true);
        out.push({ start: j, end, type: 'string' });
        j = end;
        continue;
      }
      if (/[A-Za-z_:@]/.test(ch)) {
        let k = j + 1;
        while (k < text.length && /[\w:.@-]/.test(text[k])) k++;
        out.push({ start: j, end: k, type: 'attr' });
        j = k;
        continue;
      }
      j++;
    }
    if (j < text.length) {
      const start = text[j - 1] === '/' || text[j - 1] === '?' ? j - 1 : j;
      out.push({ start, end: j + 1, type: 'tag' });
      j++;
    }
    i = j;
  }
  return out;
}

function tokenizeCss(text: string): CodeToken[] {
  const out: CodeToken[] = [];
  const re = /\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*|"(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?|@[\w-]+|#[\da-fA-F]{3,8}\b|-?\d*\.?\d+(?:[a-zA-Z%]+)?|--[\w-]+|[A-Za-z-]+(?=\s*:[^:])|![a-z]+/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const tok = m[0];
    const start = m.index;
    const end = start + tok.length;
    let type: CodeTokenType;
    if (tok.startsWith('/*') || tok.startsWith('//')) type = 'comment';
    else if (tok[0] === '"' || tok[0] === "'") type = 'string';
    else if (tok[0] === '@' || tok[0] === '!') type = 'keyword';
    else if (tok[0] === '#' || /^-?[\d.]/.test(tok)) {
      // Un número pegado a un nombre ("h1", "col-2") no es un valor.
      if (start > 0 && /[\w-]/.test(text[start - 1]) && tok[0] !== '#') continue;
      type = 'number';
    } else if (tok.startsWith('--')) type = 'attr';
    else {
      // `propiedad:` dentro de un bloque; `a:hover` (selector) no lleva espacio ni valor después.
      const before = text.lastIndexOf('{', start);
      const closed = text.lastIndexOf('}', start);
      if (before === -1 || closed > before) continue;
      type = 'key';
    }
    out.push({ start, end, type });
  }
  return out;
}

function tokenizeDiff(text: string): CodeToken[] {
  const out: CodeToken[] = [];
  let i = 0;
  while (i < text.length) {
    const end = lineEnd(text, i);
    const line = text.slice(i, end);
    if (/^(?:\+\+\+|---|diff |index )/.test(line)) out.push({ start: i, end, type: 'meta' });
    else if (line.startsWith('@@')) out.push({ start: i, end, type: 'keyword' });
    else if (line.startsWith('+')) out.push({ start: i, end, type: 'string' });
    else if (line.startsWith('-')) out.push({ start: i, end, type: 'tag' });
    i = end + 1;
  }
  return out;
}

/**
 * Tokens de `text` (offsets sobre el texto plano, en orden y sin superponerse) para el lenguaje que
 * la persona puso en el bloque. Sin lenguaje se adivina por la forma; "Plain text" no se colorea.
 */
export function tokenizeCode(text: string, language?: string | null): CodeToken[] {
  if (!text || text.length > CODE_HIGHLIGHT_MAX) return [];
  const lang = langFor(language, text);
  if (!lang) return [];
  switch (lang.family) {
    case 'json':
      return tokenizeJson(text);
    case 'markup':
      return tokenizeMarkup(text);
    case 'css':
      return tokenizeCss(text);
    case 'diff':
      return tokenizeDiff(text);
    default:
      return tokenizeGeneral(text, lang);
  }
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** HTML del código con un <span class="tok-…"> por token (para la vista de lectura). El texto va escapado. */
export function highlightCodeHtml(text: string, language?: string | null): string {
  const tokens = tokenizeCode(text, language);
  if (!tokens.length) return escapeHtml(text);
  let html = '';
  let at = 0;
  for (const tok of tokens) {
    if (tok.start < at) continue;
    html += escapeHtml(text.slice(at, tok.start));
    html += `<span class="tok-${tok.type}">${escapeHtml(text.slice(tok.start, tok.end))}</span>`;
    at = tok.end;
  }
  return html + escapeHtml(text.slice(at));
}
