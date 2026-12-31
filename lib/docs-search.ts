import { withDatabaseBodies, type DocsBlock } from './docs-types';
import { inlineHtmlToText } from './docs-markdown';
import { databaseSearchText } from './docs-database';
import { textRows } from './docs-table-cells';

/**
 * Búsqueda de Docs por título y por contenido de los bloques. Puro: lo usa
 * searchDocPagesContent (lib/docs.ts) después de un prefiltro en SQL, y el
 * switcher Cmd+P para resaltar el fragmento.
 */

/** Ir a un bloque de la página que ya está abierta (el editor lo escucha: baja hasta ahí y lo marca). */
export const DOCS_GOTO_BLOCK_EVENT = 'zs:docs-goto-block';

export interface DocsSearchHit {
  id: string;
  title: string;
  icon: string | null;
  parent_id: string | null;
  updated_at: string;
  created_at?: string;
  /** Dónde matcheó: el título gana sobre el contenido al ordenar. */
  match: 'title' | 'content';
  /** Fragmento del texto alrededor del match (null si matcheó solo el título). */
  snippet: string | null;
  /** Hit de una fila de una base: id de la fila (se abre con ?row=) y título de su página. */
  row_id?: string | null;
  page_title?: string | null;
  /** Wiki: página verificada (o vencida), para el check en la búsqueda. */
  verified?: 'verified' | 'expired' | null;
  /** Bloque donde mejor aparece lo buscado: abrir el resultado lleva ahí (#<id>). */
  block_id?: string | null;
  /** Las palabras aparecen juntas y en ese orden (la frase tal cual): va antes que las sueltas. */
  phrase?: boolean;
}

/** Minúsculas y sin tildes: "Canción" y "cancion" matchean igual. */
export function normalizeSearch(text: string): string {
  return text.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
}

/** Palabras de la query (todas tienen que aparecer). */
export function searchTokens(query: string): string[] {
  return normalizeSearch(query)
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean)
    .slice(0, 8);
}

/**
 * Término para el prefiltro SQL (LIKE): la palabra más larga hecha solo de
 * letras y números ASCII. El contenido se guarda como JSON de HTML-lite, así
 * que comillas, "&" o "<" quedan escapados y no sirven para un LIKE; con tildes
 * el LIKE de SQLite no matchea sin acento. Sin un término así no hay prefiltro.
 */
export function prefilterTerm(query: string): string | null {
  const words = query.split(/[^A-Za-z0-9]+/).filter((w) => w.length >= 2);
  if (words.length === 0) return null;
  return words.reduce((a, b) => (b.length > a.length ? b : a));
}

/** Texto plano de un bloque (incluye celdas, columnas y nombres de archivo). */
export function blockSearchText(block: DocsBlock): string {
  switch (block.type) {
    case 'table':
      return textRows(block).map((r) => r.join(' ')).join(' ');
    case 'database':
      return databaseSearchText(block);
    case 'image':
    case 'file':
    case 'video':
    case 'audio':
    case 'pdf':
      return [block.name ?? '', inlineHtmlToText(block.caption ?? '')].join(' ');
    case 'bookmark':
    case 'embed':
      return block.link ? [block.link.title, block.link.description, block.link.url].filter(Boolean).join(' ') : '';
    case 'button':
      return block.button?.label ?? '';
    case 'divider':
    case 'board':
    case 'design':
    case 'columns':
    case 'column':
    case 'synced':
    case 'toc':
    case 'breadcrumb':
      return '';
    default:
      return inlineHtmlToText(block.content ?? '');
  }
}

/** Texto corrido de la página, acotado (alcanza para buscar y armar el snippet). */
export function pageSearchText(blocks: DocsBlock[], maxChars = 50_000): string {
  const out: string[] = [];
  let len = 0;
  for (const b of withDatabaseBodies(blocks)) {
    const text = blockSearchText(b).replace(/\s+/g, ' ').trim();
    if (!text) continue;
    out.push(text);
    len += text.length + 1;
    if (len >= maxChars) break;
  }
  return out.join(' ').slice(0, maxChars);
}

/** true si todas las palabras aparecen en el texto (normalizado). */
export function matchesAll(text: string, tokens: string[]): boolean {
  if (tokens.length === 0) return false;
  const hay = normalizeSearch(text);
  return tokens.every((t) => hay.includes(t));
}

/** La consulta como frase (minúsculas, sin tildes, un espacio entre palabras), o null si es una sola palabra. */
export function searchPhrase(query: string): string | null {
  const words = normalizeSearch(query).split(/\s+/).filter(Boolean);
  return words.length > 1 ? words.join(' ') : null;
}

/**
 * Dónde centrar el fragmento: la frase tal cual si aparece; si no, el lugar donde hay más palabras
 * distintas de la búsqueda juntas (una ventana de `span` caracteres), y a igualdad el primero.
 */
function snippetAnchor(hay: string, tokens: string[], span: number, phrase: string | null): { at: number; len: number } | null {
  if (phrase) {
    const i = hay.indexOf(phrase);
    if (i !== -1) return { at: i, len: phrase.length };
  }
  // Apariciones de cada palabra (acotadas: una palabra muy común no hace el trabajo cuadrático).
  const found: Array<{ at: number; len: number; token: number }> = [];
  tokens.forEach((t, token) => {
    if (!t) return;
    let i = hay.indexOf(t);
    for (let n = 0; i !== -1 && n < 60; n++) {
      found.push({ at: i, len: t.length, token });
      i = hay.indexOf(t, i + t.length);
    }
  });
  if (!found.length) return null;
  found.sort((x, y) => x.at - y.at);
  let best = found[0];
  let bestCount = 0;
  for (let i = 0; i < found.length; i++) {
    const seen = new Set<number>();
    for (let j = i; j < found.length && found[j].at - found[i].at <= span; j++) seen.add(found[j].token);
    if (seen.size > bestCount) {
      bestCount = seen.size;
      best = found[i];
    }
  }
  return { at: best.at, len: best.len };
}

/**
 * Fragmento de ~`radius` caracteres a cada lado de donde está lo buscado (la frase, o el lugar con
 * más palabras de la búsqueda juntas), cortado en espacios, con "…" si se recortó. La normalización
 * no cambia largos para texto latino común (NFD + quitar marcas deja 1 a 1 las letras), así que los
 * índices sirven sobre el original; si no coinciden, se busca en minúsculas como respaldo.
 */
export function buildSnippet(text: string, tokens: string[], radius = 60, phrase: string | null = null): string | null {
  if (!text || tokens.length === 0) return null;
  const norm = normalizeSearch(text);
  const sameLength = norm.length === text.length;
  const hay = sameLength ? norm : text.toLowerCase();
  const anchor = snippetAnchor(hay, tokens, radius * 2, phrase);
  if (!anchor) return null;
  const { at, len } = anchor;
  // Un poco menos de texto antes que después: lo buscado queda a la vista aunque el renglón se corte.
  let start = Math.max(0, at - Math.round(radius / 2));
  let end = Math.min(text.length, at + len + radius + Math.round(radius / 2));
  if (start > 0) {
    const sp = text.indexOf(' ', start);
    if (sp !== -1 && sp < at) start = sp + 1;
  }
  if (end < text.length) {
    const sp = text.lastIndexOf(' ', end);
    if (sp > at + len) end = sp;
  }
  return `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`;
}

export interface BlockMatch {
  /** Id del bloque (el ancla #<id> del editor). */
  blockId: string;
  /** Texto plano del bloque, para el fragmento. */
  text: string;
  /** La frase aparece tal cual en el bloque. */
  phrase: boolean;
  /** Cuántas palabras distintas de la búsqueda tiene el bloque. */
  count: number;
}

/**
 * El bloque de la página donde mejor aparece lo buscado: el primero que tiene la frase tal cual; si
 * ninguno, el que tiene más palabras de la búsqueda. null si ningún bloque tiene alguna (el match
 * viene de otro lado: un sincronizado, el título).
 */
export function bestBlockMatch(blocks: DocsBlock[], tokens: string[], phrase: string | null): BlockMatch | null {
  let best: BlockMatch | null = null;
  for (const b of blocks) {
    if (!b.id) continue;
    const text = blockSearchText(b).replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const hay = normalizeSearch(text);
    const count = tokens.reduce((n, t) => (t && hay.includes(t) ? n + 1 : n), 0);
    if (!count) continue;
    const hasPhrase = Boolean(phrase && hay.includes(phrase));
    if (hasPhrase) return { blockId: b.id, text, phrase: true, count };
    if (!best || count > best.count) best = { blockId: b.id, text, phrase: false, count };
  }
  return best;
}

/**
 * Partes del texto para resaltar las palabras buscadas sin innerHTML:
 * [{ text, hit }]. Mismo criterio de normalización que la búsqueda.
 */
export function highlightParts(text: string, tokens: string[]): Array<{ text: string; hit: boolean }> {
  if (!text) return [];
  const norm = normalizeSearch(text);
  const hay = norm.length === text.length ? norm : text.toLowerCase();
  const marks = new Array<boolean>(text.length).fill(false);
  for (const t of tokens) {
    if (!t) continue;
    let i = hay.indexOf(t);
    while (i !== -1) {
      for (let k = i; k < i + t.length && k < text.length; k++) marks[k] = true;
      i = hay.indexOf(t, i + t.length);
    }
  }
  const parts: Array<{ text: string; hit: boolean }> = [];
  for (let i = 0; i < text.length; i++) {
    const last = parts[parts.length - 1];
    if (last && last.hit === marks[i]) last.text += text[i];
    else parts.push({ text: text[i], hit: marks[i] });
  }
  return parts;
}

/**
 * Título primero, después contenido; en el contenido, las páginas que tienen la frase tal cual antes
 * que las que tienen las palabras sueltas. Dentro de cada grupo, lo más reciente arriba.
 */
export function rankHits(hits: DocsSearchHit[], limit = 20, sort: DocsSearchSort = 'best'): DocsSearchHit[] {
  return [...hits]
    .sort((a, b) => {
      if (sort === 'edited') return b.updated_at.localeCompare(a.updated_at);
      if (sort === 'edited_asc') return a.updated_at.localeCompare(b.updated_at);
      if (sort === 'created') return (b.created_at ?? '').localeCompare(a.created_at ?? '');
      if (a.match !== b.match) return a.match === 'title' ? -1 : 1;
      if (Boolean(a.phrase) !== Boolean(b.phrase)) return a.phrase ? -1 : 1;
      return b.updated_at.localeCompare(a.updated_at);
    })
    .slice(0, limit);
}

/** Orden de los resultados: mejor coincidencia (título, frase, reciente), última edición o creación. */
export const DOCS_SEARCH_SORTS = ['best', 'edited', 'edited_asc', 'created'] as const;
export type DocsSearchSort = (typeof DOCS_SEARCH_SORTS)[number];
/** Ventanas de "editada en": días hacia atrás (0 = cualquier fecha). */
export const DOCS_SEARCH_DAYS = [0, 1, 7, 30, 365] as const;

export interface DocsSearchFilters {
  sort: DocsSearchSort;
  /** Solo páginas editadas en los últimos N días (0 = sin filtro). */
  days: number;
  /** Solo coincidencias en el título. */
  titleOnly: boolean;
  /** Solo un teamspace (su id) o solo lo que está fuera de todos ('none'). null = todo. */
  teamspace: string | null;
  /** Solo las páginas que creó esa persona o donde fue la última en editar el texto (su id). null = todas. */
  person: string | null;
}

export const NO_SEARCH_FILTERS: DocsSearchFilters = { sort: 'best', days: 0, titleOnly: false, teamspace: null, person: null };

/** Una persona para el filtro del buscador: el id y el nombre, nada más. */
export interface DocsSearchPerson {
  id: string;
  name: string;
}

/** Filtros de la URL de /api/docs/search; lo desconocido cae al valor sin filtro. */
export function parseSearchFilters(params: URLSearchParams): DocsSearchFilters {
  const sort = params.get('sort') as DocsSearchSort | null;
  const days = Number(params.get('days'));
  const teamspace = (params.get('teamspace') ?? '').trim().slice(0, 64);
  const person = (params.get('person') ?? '').trim();
  return {
    sort: sort && DOCS_SEARCH_SORTS.includes(sort) ? sort : 'best',
    days: (DOCS_SEARCH_DAYS as readonly number[]).includes(days) ? days : 0,
    titleOnly: params.get('titles') === '1',
    teamspace: teamspace || null,
    // Un id con otra forma no filtra (y nunca llega a la consulta).
    person: /^[A-Za-z0-9_-]{1,64}$/.test(person) ? person : null,
  };
}

/** Los filtros como query string (solo los que no están en su valor sin filtro). */
export function searchFiltersQuery(f: DocsSearchFilters): string {
  const out: string[] = [];
  if (f.sort !== 'best') out.push(`sort=${f.sort}`);
  if (f.days > 0) out.push(`days=${f.days}`);
  if (f.titleOnly) out.push('titles=1');
  if (f.teamspace) out.push(`teamspace=${encodeURIComponent(f.teamspace)}`);
  if (f.person) out.push(`person=${encodeURIComponent(f.person)}`);
  return out.length ? `&${out.join('&')}` : '';
}

export function hasSearchFilters(f: DocsSearchFilters): boolean {
  return f.sort !== 'best' || f.days > 0 || f.titleOnly || Boolean(f.teamspace) || Boolean(f.person);
}

/** Desde cuándo cuenta "editada en los últimos N días" (ISO), o null sin filtro. */
export function searchSince(days: number, now = Date.now()): string | null {
  return days > 0 ? new Date(now - days * 86_400_000).toISOString() : null;
}

/** Atajo del switcher de páginas: Cmd+P / Ctrl+P (sin Shift ni Alt). */
export function isPageSwitcherHotkey(e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>): boolean {
  return (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p';
}
