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

/** Aviso de la lista al chat abierto: ir a un mensaje (detail: { chatId, id }). */
export const LINES_JUMP_EVENT = 'zs:lines-jump';
