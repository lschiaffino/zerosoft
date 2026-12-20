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

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * El pedazo de `text` alrededor de la primera coincidencia de `needle` (sin distinguir mayúsculas), en una línea:
 * hasta `radius` caracteres de cada lado, cortado en un espacio cuando se puede, con "…" si quedó texto afuera.
 * null si no coincide.
 */
export function excerptAround(text: string, needle: string, radius = 70): Excerpt | null {
  const term = needle.trim();
  if (!term || !text) return null;
  const flat = text.replace(/\s+/g, ' ').trim();
  const m = new RegExp(escapeRegExp(term), 'i').exec(flat);
  if (!m) return null;
  const start = m.index;
  const end = start + m[0].length;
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
 * un comentario (el texto del comentario lo trae el server aparte).
 */
export function matchIn(issue: { identifier: string; title: string; description: string | null }, needle: string): { where: SearchMatch; excerpt: Excerpt | null } | null {
  const term = needle.trim();
  if (!term) return null;
  const has = (s: string) => new RegExp(escapeRegExp(term), 'i').test(s);
  if (has(issue.identifier)) return { where: 'identifier', excerpt: null };
  const title = excerptAround(issue.title, term, 200);
  if (title) return { where: 'title', excerpt: title };
  const body = excerptAround(descriptionPlainText(issue.description), term);
  if (body) return { where: 'description', excerpt: body };
  return null;
}
