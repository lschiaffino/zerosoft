/**
 * Búsqueda de issues por texto (Track › Search): el extracto que se muestra con cada resultado y en qué parte
 * del issue coincidió. Sin imports de servidor: lo usan la página y los tests.
 */

/** Lo que se busca: sin espacios de más y con un largo razonable. Menos de 2 letras no busca. */
export const SEARCH_MIN_LENGTH = 2;
export const SEARCH_MAX_LENGTH = 200;

export function normalizeSearchQuery(raw: string | null | undefined): string {
  return (raw ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, SEARCH_MAX_LENGTH);
}

export function isSearchable(query: string): boolean {
  return query.length >= SEARCH_MIN_LENGTH;
}

/**
 * Letras que la búsqueda trata como la misma: con o sin acento, mayúscula o minúscula. "migracion" encuentra
 * "Migración" y al revés, y "ano" encuentra "año" (como Linear y cualquier buscador en español o portugués).
 */
const ACCENT_VARIANTS: Record<string, string> = {
  a: 'aáàâãäå',
  c: 'cç',
  e: 'eéèêë',
  i: 'iíìîï',
  n: 'nñ',
  o: 'oóòôõö',
  u: 'uúùûü',
  y: 'yýÿ',
};

/** Una letra sin acento y en minúscula. Siempre devuelve un solo carácter, así los índices no se corren. */
function foldChar(c: string): string {
  const bare = c.normalize('NFD').replace(/\p{M}+/gu, '');
  const lower = (bare.length === 1 ? bare : c).toLowerCase();
  return lower.length === 1 ? lower : c;
}

/**
 * El texto sin acentos y en minúscula, con el mismo largo que el original (en forma NFC): una coincidencia en
 * el texto plegado está en la misma posición del texto que se muestra.
 */
export function foldSearchText(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) out += foldChar(text[i]);
  return out;
}

/** El texto en forma compuesta (NFC): "o" + acento suelto pasa a ser "ó". Así se guarda y así se busca. */
export function nfc<T extends string | null | undefined>(text: T): T {
  return (typeof text === 'string' ? text.normalize('NFC') : text) as T;
}

const GLOB_SPECIAL = new Set(['*', '?', '[']);

/** Un carácter de lo buscado como pedazo de un patrón GLOB: la clase con sus variantes, o el carácter tal cual. */
function globUnit(raw: string): string {
  if (GLOB_SPECIAL.has(raw)) return `[${raw}]`;
  const base = raw.length === 1 ? foldChar(raw) : raw;
  const lower = ACCENT_VARIANTS[base] ?? base;
  const upper = lower.toUpperCase();
  // Sin variantes (números, signos, letras sin mayúscula): el carácter tal cual.
  if (lower === upper || upper.length !== lower.length) return raw === ']' || raw === '^' || raw === '-' ? raw : lower;
  return `[${Array.from(new Set([...lower, ...upper])).join('')}]`;
}

/**
 * Patrón GLOB de SQLite que encuentra `term` sin distinguir acentos ni mayúsculas: cada letra es una clase con
 * sus variantes ("[nNñÑ]"). Es una sola pasada sobre el texto, como LIKE: no hay que plegar cada fila.
 * LIKE solo ignora mayúsculas en ASCII y no sabe de acentos.
 */
export function searchGlob(term: string, mode: 'contains' | 'prefix' = 'contains'): string {
  let body = '';
  for (const raw of term.normalize('NFC')) body += globUnit(raw);
  return mode === 'prefix' ? `${body}*` : `*${body}*`;
}

/**
 * Tolerancia a errores de tipeo (como la búsqueda de Linear): una palabra de FUZZY_MIN_LENGTH letras o más
 * también se acepta con un error: una letra cambiada, una que falta, una de más o dos vecinas al revés. Solo
 * palabras (sin números ni signos: un ID o una versión se buscan como están) y nunca una frase entre comillas.
 * La primera letra no se toca: casi nadie se equivoca ahí y deja afuera mucho ruido.
 */
export const FUZZY_MIN_LENGTH = 5;
export const FUZZY_MAX_LENGTH = 24;
/** Cualquier carácter, en las variantes. */
const ANY = '\u0000';

export function isFuzzyTerm(term: string): boolean {
  const chars = Array.from(term.normalize('NFC'));
  return chars.length >= FUZZY_MIN_LENGTH && chars.length <= FUZZY_MAX_LENGTH && /^\p{L}+$/u.test(term);
}

/** Las variantes a un error de una palabra, como listas de caracteres (ANY = cualquiera). Sin la palabra exacta. */
function typoVariants(term: string): string[][] {
  if (!isFuzzyTerm(term)) return [];
  const cs = Array.from(foldSearchText(term.normalize('NFC')));
  const out = new Map<string, string[]>();
  const add = (v: string[]) => {
    const key = v.join('');
    if (key !== cs.join('') && !out.has(key)) out.set(key, v);
  };
  for (let i = 1; i < cs.length; i++) {
    // Una letra cambiada.
    add([...cs.slice(0, i), ANY, ...cs.slice(i + 1)]);
    // Una letra que falta (antes de esta).
    add([...cs.slice(0, i), ANY, ...cs.slice(i)]);
    // Una letra de más.
    add([...cs.slice(0, i), ...cs.slice(i + 1)]);
    // Dos vecinas al revés.
    if (i + 1 < cs.length && cs[i] !== cs[i + 1]) add([...cs.slice(0, i), cs[i + 1], cs[i], ...cs.slice(i + 2)]);
  }
  return Array.from(out.values());
}

/** Los patrones GLOB que encuentran `term` con un error de tipeo (vacío si la palabra no admite errores). */
export function typoGlobs(term: string): string[] {
  return typoVariants(term).map((v) => `*${v.map((c) => (c === ANY ? '?' : globUnit(c))).join('')}*`);
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Dónde está `term` en un texto ya plegado (foldSearchText): tal cual o, con `fuzzy`, a un error de tipeo (la
 * coincidencia que empieza antes y, entre esas, la más larga). Las posiciones valen para el texto original en NFC.
 */
function findTerm(folded: string, term: string, fuzzy: boolean): { start: number; end: number } | null {
  const needle = foldSearchText(term.normalize('NFC'));
  const exact = folded.indexOf(needle);
  if (exact >= 0) return { start: exact, end: exact + needle.length };
  if (!fuzzy) return null;
  let best: { start: number; end: number } | null = null;
  for (const v of typoVariants(term)) {
    const m = new RegExp(v.map((c) => (c === ANY ? '[^\\n]' : escapeRegExp(c))).join('')).exec(folded);
    if (!m) continue;
    const end = m.index + m[0].length;
    // La que empieza antes; a igual comienzo, la más larga (la palabra entera, no un pedazo).
    if (!best || m.index < best.start || (m.index === best.start && end > best.end)) best = { start: m.index, end };
  }
  return best;
}

/** Tope de palabras que se buscan por separado (cada una suma comparaciones a la consulta). */
export const SEARCH_MAX_TERMS = 6;

/**
 * Las palabras de una búsqueda: cada una tiene que estar en el issue, en cualquier orden y en cualquier parte
 * (ID, título, descripción o comentarios), como en Linear. Un texto entre comillas se busca tal cual, con sus
 * espacios. Sin repetidas (sin distinguir mayúsculas ni acentos) y hasta SEARCH_MAX_TERMS: pasado el tope, el resto se
 * busca junto como una frase.
 */
export function searchTerms(raw: string | null | undefined): string[] {
  const query = normalizeSearchQuery(raw);
  if (!query) return [];
  const found: string[] = [];
  const re = /"([^"]+)"|(\S+)/g;
  for (let m = re.exec(query); m; m = re.exec(query)) {
    const term = (m[1] ?? m[2]).replace(/"/g, '').trim();
    if (term) found.push(term);
  }
  const seen = new Set<string>();
  const terms = found.filter((t) => {
    const key = foldSearchText(t.normalize('NFC'));
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (terms.length <= SEARCH_MAX_TERMS) return terms;
  return [...terms.slice(0, SEARCH_MAX_TERMS - 1), terms.slice(SEARCH_MAX_TERMS - 1).join(' ')];
}

/**
 * Texto plano de la descripción de un issue. Se guarda como un array JSON de bloques `{ type, text }`; los datos
 * viejos pueden traer el texto crudo. Lo mismo que mira la búsqueda en SQL (lib/track-views DESCRIPTION_MATCH).
 */
export function descriptionPlainText(raw: string | null | undefined): string {
  if (!raw) return '';
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .map((b) => (b && typeof b === 'object' && typeof (b as { text?: unknown }).text === 'string' ? (b as { text: string }).text : ''))
        .filter(Boolean)
        .join('\n');
    }
    return typeof parsed === 'string' ? parsed : '';
  } catch {
    return raw;
  }
}

export interface Excerpt {
  before: string;
  hit: string;
  after: string;
}

/**
 * El pedazo de `text` alrededor de la primera coincidencia de `needle` (sin distinguir mayúsculas ni acentos), en una línea:
 * hasta `radius` caracteres de cada lado, cortado en un espacio cuando se puede, con "…" si quedó texto afuera.
 * null si no coincide. Con `fuzzy` también vale a un error de tipeo (typoGlobs).
 */
export function excerptAround(text: string, needle: string, radius = 70, fuzzy = false): Excerpt | null {
  const term = needle.trim();
  if (!term || !text) return null;
  const flat = text.normalize('NFC').replace(/\s+/g, ' ').trim();
  const found = findTerm(foldSearchText(flat), term, fuzzy);
  if (!found) return null;
  const { start, end } = found;
  let from = Math.max(0, start - radius);
  let to = Math.min(flat.length, end + radius);
  // No cortar una palabra al medio: retrocede o avanza hasta el espacio más cercano dentro del margen.
  if (from > 0) {
    const sp = flat.indexOf(' ', from);
    if (sp >= 0 && sp < start) from = sp + 1;
  }
  if (to < flat.length) {
    const sp = flat.lastIndexOf(' ', to);
    if (sp > end) to = sp;
  }
  return {
    before: `${from > 0 ? '…' : ''}${flat.slice(from, start)}`,
    hit: flat.slice(start, end),
    after: `${flat.slice(end, to)}${to < flat.length ? '…' : ''}`,
  };
}

export type SearchMatch = 'identifier' | 'title' | 'description' | 'comment';

/**
 * Dónde coincidió un issue, en el orden en que lo mostraría Linear: el ID, el título, la descripción y, si no,
 * un comentario (el texto del comentario lo trae el server aparte). Con varias palabras muestra la parte que
 * explica el resultado: si alguna no está ni en el ID ni en el título, el extracto es de donde aparece esa
 * (la descripción, o un comentario: ahí devuelve `term` para que el server busque el comentario).
 */
export function matchIn(
  issue: { identifier: string; title: string; description: string | null },
  needle: string | readonly string[],
  fuzzy = false,
): { where: SearchMatch; excerpt: Excerpt | null; term?: string } | null {
  const terms = (typeof needle === 'string' ? [needle] : [...needle]).map((t) => t.trim()).filter(Boolean);
  if (!terms.length) return null;
  const has = (s: string, term: string) => findTerm(foldSearchText(s.normalize('NFC')), term, fuzzy) !== null;
  // El ID se busca siempre tal cual: un error de tipeo no lo vuelve otro issue.
  const hasId = (term: string) => findTerm(foldSearchText(issue.identifier), term, false) !== null;
  const outside = terms.filter((t) => !hasId(t) && !has(issue.title, t));
  if (!outside.length) {
    const inTitle = terms.find((t) => has(issue.title, t));
    if (!inTitle) return { where: 'identifier', excerpt: null };
    // Una sola palabra que también es el ID: gana el ID, como antes.
    if (terms.length === 1 && hasId(terms[0])) return { where: 'identifier', excerpt: null };
    return { where: 'title', excerpt: excerptAround(issue.title, inTitle, 200, fuzzy) };
  }
  const text = descriptionPlainText(issue.description);
  for (const term of outside) {
    const body = excerptAround(text, term, 70, fuzzy);
    if (body) return { where: 'description', excerpt: body };
  }
  // Una sola palabra que no está en el issue: el server decide si es un comentario.
  return terms.length === 1 ? null : { where: 'comment', excerpt: null, term: outside[0] };
}
