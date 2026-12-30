/**
 * Buscar por tipo, como los filtros del buscador de WhatsApp: al buscar, la lista de chats ofrece Fotos, Videos,
 * Links, Audio y Documentos, y elegir uno muestra eso de todos los chats, lo más nuevo primero (con lo escrito en el
 * buscador como filtro). La misma pantalla en Lines (lib/groups-search-kind.ts, app/api/groups/search-kind) y en
 * Inbox (la búsqueda de mensajes con has:, lib/inbox/message-search.ts). Puro: lo usan el servidor y
 * components/groups/wa/SearchKinds.tsx.
 */

export const SEARCH_KINDS = ['photos', 'videos', 'links', 'audio', 'docs'] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

export function isSearchKind(v: unknown): v is SearchKind {
  return typeof v === 'string' && (SEARCH_KINDS as readonly string[]).includes(v);
}

/** Cuántos trae cada página de resultados. */
export const SEARCH_KIND_PAGE = 60;

/** Un mensaje de ese tipo, con la misma forma en Lines y en Inbox. */
export interface KindItem {
  id: string;
  chatId: string;
  chatName: string;
  group: boolean;
  fromMe: boolean;
  /** Quién lo mandó en un grupo ('' en un 1:1 y en los propios). */
  senderName: string;
  /** El texto o el pie de la foto (sin cortar formato). */
  body: string;
  /** El nombre del archivo (documentos, audios). */
  name: string;
  /** La miniatura de una foto o un video ('' sin archivo para mostrar). */
  url: string;
  video: boolean;
  /** Links: los que trae el texto (como mucho 3). */
  links?: string[];
  sentAt: string;
}

/** Los links de un texto (http/https), sin el signo de puntuación que los cierra, sin repetir y como mucho `max`. */
export function linksIn(text: string, max = 3): string[] {
  const out: string[] = [];
  for (const m of (text || '').matchAll(/https?:\/\/[^\s<>"']+/gi)) {
    let u = m[0];
    // Un paréntesis que cierra solo queda si el link abrió uno (wikipedia.org/wiki/X_(y)).
    while (/[.,;:!?)\]]$/.test(u) && !(u.endsWith(')') && (u.match(/\(/g)?.length ?? 0) >= (u.match(/\)/g)?.length ?? 0))) u = u.slice(0, -1);
    if (u.length > 10 && !out.includes(u)) out.push(u);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Inbox: la búsqueda de mensajes con el filtro del tipo (has:image, has:link...) y lo escrito. Si lo escrito ya trae
 * un has:, gana el del tipo elegido.
 */
const INBOX_HAS: Record<SearchKind, string> = { photos: 'image', videos: 'video', links: 'link', audio: 'audio', docs: 'document' };
export function inboxKindQuery(kind: SearchKind, q: string): string {
  const rest = q
    .replace(/(^|\s)has:\S*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `has:${INBOX_HAS[kind]}${rest ? ` ${rest}` : ''}`;
}

/** El fragmento del buscador de Inbox sin las marcas de lo encontrado (entre \u0002 y \u0003). */
export function plainSnippet(s: string): string {
  return (s || '').replace(/[\u0002\u0003]/g, '');
}

/** Lines: la condición SQL de cada tipo sobre groups_messages (alias m). Valores fijos: nada del pedido llega acá. */
export function linesKindSql(kind: SearchKind): string {
  const notSticker = "COALESCE(json_extract(CASE WHEN json_valid(m.meta) THEN m.meta END, '$.media.kind'), '') <> 'sticker' AND m.media_type <> 'image/webp'";
  switch (kind) {
    case 'photos':
      return `m.media_type LIKE 'image/%' AND ${notSticker}`;
    case 'videos':
      return "m.media_type LIKE 'video/%'";
    case 'audio':
      return "m.media_type LIKE 'audio/%'";
    case 'docs':
      return "m.media_type <> '' AND m.media_type NOT LIKE 'image/%' AND m.media_type NOT LIKE 'video/%' AND m.media_type NOT LIKE 'audio/%'";
    case 'links':
      return "(m.body LIKE '%http://%' OR m.body LIKE '%https://%')";
  }
}
