/**
 * Lines: los mensajes que encuentra la búsqueda de la bandeja. Antes se veía un solo fragmento por chat; ahora la
 * fila del chat muestra el más nuevo y debajo van los demás, y elegir cualquiera abre el chat en ese mensaje, como
 * en WhatsApp Web. La lista de chats trae los de cada chat (`matches`, lib/groups.ts); acá, marcar lo encontrado.
 * Puro: lo usa components/groups/wa/SearchHits.tsx.
 */

/** Un mensaje encontrado, como llega en `matches` de cada chat de la lista. */
export interface SearchHit {
  id: string;
  /** Fecha del mensaje (ISO). */
  at: string;
  /** Lo mandó la línea. */
  out: boolean;
  /** Es una nota interna del equipo. */
  note: boolean;
  /** Quién lo escribió, en un grupo ('' en un 1:1 y en los propios). */
  sender: string;
  text: string;
}

/** Sin tildes y en minúsculas, con el mismo largo que el original (una letra con tilde sigue siendo una letra). */
function fold(s: string): string {
  let out = '';
  for (const ch of s) {
    const plain = ch.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    out += plain.length === ch.length ? plain : ch;
  }
  return out;
}

/** Las palabras de la búsqueda (las mismas que busca el índice: letras y números, como mucho 8). */
export function searchWords(q: string): string[] {
  return q
    .normalize('NFKC')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 8);
}

export interface TextPart {
  text: string;
  hit: boolean;
}

/**
 * El texto partido en tramos, con los que coinciden con alguna palabra de la búsqueda marcados. Como el índice,
 * cada palabra vale como comienzo de palabra ("fact" marca el "Fact" de "Factura") y no distingue mayúsculas.
 */
export function highlightParts(text: string, q: string): TextPart[] {
  const words = searchWords(q).map(fold).filter(Boolean);
  if (!text || !words.length) return text ? [{ text, hit: false }] : [];
  const hay = fold(text);
  const isWordChar = (ch: string | undefined) => !!ch && /[\p{L}\p{N}]/u.test(ch);
  // Tramos [desde, hasta) de cada coincidencia al comienzo de una palabra.
  const spans: Array<[number, number]> = [];
  for (const w of words) {
    for (let at = hay.indexOf(w); at >= 0; at = hay.indexOf(w, at + 1)) {
      if (!isWordChar(hay[at - 1])) spans.push([at, at + w.length]);
    }
  }
  if (!spans.length) return [{ text, hit: false }];
  spans.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const parts: TextPart[] = [];
  let pos = 0;
  for (const [from, to] of spans) {
    if (to <= pos) continue;
    const start = Math.max(from, pos);
    if (start > pos) parts.push({ text: text.slice(pos, start), hit: false });
    parts.push({ text: text.slice(start, to), hit: true });
    pos = to;
  }
  if (pos < text.length) parts.push({ text: text.slice(pos), hit: false });
  return parts;
}

/** Largo del fragmento de un mensaje largo en la lista (con "…" adelante cuando no empieza al principio). */
const EXCERPT = 160;

/**
 * El tramo de un mensaje largo que muestra la lista: desde el principio si lo encontrado cae en los primeros 100
 * caracteres; si no, unos 40 antes de la primera coincidencia. Busca como el índice (sin tildes, cualquier palabra,
 * al comienzo de una palabra): antes buscaba la primera palabra tal cual, y "credito" (que el índice encuentra en
 * "crédito") o "factura?" no aparecían, el fragmento quedaba en el principio y lo encontrado afuera. Sin partir un emoji.
 */
export function excerptAround(body: string, q: string): string {
  if (body.length <= EXCERPT) return body;
  const hay = fold(body);
  const isWordChar = (ch: string | undefined) => !!ch && /[\p{L}\p{N}]/u.test(ch);
  const words = searchWords(q).map(fold).filter(Boolean);
  let at = -1;
  for (const w of words) {
    for (let i = hay.indexOf(w); i >= 0 && (at < 0 || i < at); i = hay.indexOf(w, i + 1)) {
      if (!isWordChar(hay[i - 1])) {
        at = i;
        break;
      }
    }
  }
  // Sin índice, la búsqueda usa LIKE y encuentra también en medio de una palabra ("tura" en "factura").
  if (at < 0) for (const w of words) if (hay.includes(w) && (at < 0 || hay.indexOf(w) < at)) at = hay.indexOf(w);
  const isLow = (i: number) => /[\uDC00-\uDFFF]/.test(body[i] ?? '');
  const cut = (from: number, to: number) => body.slice(isLow(from) ? from + 1 : from, isLow(to) ? to - 1 : to);
  if (at < 100) return cut(0, EXCERPT);
  const from = Math.max(0, at - 40);
  return `…${cut(from, from + EXCERPT - 1)}`;
}

/** Aviso de la lista al chat abierto: ir a un mensaje (detail: { chatId, id }). */
export const LINES_JUMP_EVENT = 'zs:lines-jump';
