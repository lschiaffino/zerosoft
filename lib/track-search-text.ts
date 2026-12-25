/**
 * Búsqueda de issues por texto (Track › Search): el extracto que se muestra con cada resultado y en qué parte
 * del issue coincidió. Sin imports de servidor: lo usan la página y los tests.
 */

/** Lo que se busca: sin espacios de más y con un largo razonable. Menos de 2 letras no busca. */
export const SEARCH_MIN_LENGTH = 2;
export const SEARCH_MAX_LENGTH = 200;

export function normalizeSearchQuery(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, SEARCH_MAX_LENGTH);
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

const GLOB_SPECIAL = new Set(['*', '?', '[']);

/**
 * Patrón GLOB de SQLite que encuentra `term` sin distinguir acentos ni mayúsculas: cada letra es una clase con
 * sus variantes ("[nNñÑ]"). Es una sola pasada sobre el texto, como LIKE: no hay que plegar cada fila.
 * LIKE solo ignora mayúsculas en ASCII y no sabe de acentos.
 */
export function searchGlob(term: string, mode: 'contains' | 'prefix' = 'contains'): string {
  let body = '';
  for (const raw of term.normalize('NFC')) {
    if (GLOB_SPECIAL.has(raw)) {
      body += `[${raw}]`;
      continue;
    }
    const base = raw.length === 1 ? foldChar(raw) : raw;
    const lower = ACCENT_VARIANTS[base] ?? base;
    const upper = lower.toUpperCase();
    // Sin variantes (números, signos, letras sin mayúscula): el carácter tal cual.
    if (lower === upper || upper.length !== lower.length) {
      body += raw === ']' || raw === '^' || raw === '-' ? raw : lower;
      continue;
    }
    const set = Array.from(new Set([...lower, ...upper])).join('');
    body += `[${set}]`;
  }
  return mode === 'prefix' ? `${body}*` : `*${body}*`;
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
 * null si no coincide.
 */
export function excerptAround(text: string, needle: string, radius = 70): Excerpt | null {
  const term = needle.trim();
  if (!term || !text) return null;
  const flat = text.normalize('NFC').replace(/\s+/g, ' ').trim();
  const folded = foldSearchText(term.normalize('NFC'));
  const start = foldSearchText(flat).indexOf(folded);
  if (start < 0) return null;
  const end = start + folded.length;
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
): { where: SearchMatch; excerpt: Excerpt | null; term?: string } | null {
  const terms = (typeof needle === 'string' ? [needle] : [...needle]).map((t) => t.trim()).filter(Boolean);
  if (!terms.length) return null;
  const has = (s: string, term: string) => foldSearchText(s.normalize('NFC')).includes(foldSearchText(term.normalize('NFC')));
  const outside = terms.filter((t) => !has(issue.identifier, t) && !has(issue.title, t));
  if (!outside.length) {
    const inTitle = terms.find((t) => has(issue.title, t));
    if (!inTitle) return { where: 'identifier', excerpt: null };
    // Una sola palabra que también es el ID: gana el ID, como antes.
    if (terms.length === 1 && has(issue.identifier, terms[0])) return { where: 'identifier', excerpt: null };
    return { where: 'title', excerpt: excerptAround(issue.title, inTitle, 200) };
  }
  const text = descriptionPlainText(issue.description);
  for (const term of outside) {
    const body = excerptAround(text, term);
    if (body) return { where: 'description', excerpt: body };
  }
  // Una sola palabra que no está en el issue: el server decide si es un comentario.
  return terms.length === 1 ? null : { where: 'comment', excerpt: null, term: outside[0] };
}
