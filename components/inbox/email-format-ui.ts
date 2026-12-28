/**
 * Inbox, campo de un correo: dar formato a lo seleccionado (negrita, cursiva, subrayado, tachado, link, lista, cita) con las marcas que
 * entiende lib/inbox/email-format.ts. Puro: recibe el texto y la selección, devuelve el texto nuevo y dónde queda la
 * selección (lo usan los botones y ⌘B / ⌘I).
 */
export type EmailFormat = 'bold' | 'italic' | 'underline' | 'strike' | 'link' | 'list' | 'quote';

export interface FormatResult {
  text: string;
  start: number;
  end: number;
}

const MARK: Record<'bold' | 'italic' | 'underline' | 'strike', string> = { bold: '**', italic: '*', underline: '++', strike: '~~' };
/** Lo que va al principio de cada renglón: lista o cita. */
const PREFIX: Record<'list' | 'quote', string> = { list: '- ', quote: '> ' };

export function applyEmailFormat(text: string, start: number, end: number, kind: EmailFormat): FormatResult {
  const a = Math.max(0, Math.min(start, end, text.length));
  const b = Math.max(a, Math.min(Math.max(start, end), text.length));
  const sel = text.slice(a, b);
  if (kind === 'bold' || kind === 'italic' || kind === 'underline' || kind === 'strike') {
    const m = MARK[kind];
    // Ya está marcado (las marcas justo afuera de la selección): se sacan.
    if (text.slice(a - m.length, a) === m && text.slice(b, b + m.length) === m && !(kind === 'italic' && text.slice(a - 2, a) === '**')) {
      return { text: text.slice(0, a - m.length) + sel + text.slice(b + m.length), start: a - m.length, end: b - m.length };
    }
    return { text: text.slice(0, a) + m + sel + m + text.slice(b), start: a + m.length, end: b + m.length };
  }
  if (kind === 'link') {
    // [lo seleccionado](https://): queda seleccionada la URL para escribirla.
    const label = sel || 'link';
    const before = `${text.slice(0, a)}[${label}](`;
    const url = 'https://';
    return { text: `${before}${url})${text.slice(b)}`, start: before.length, end: before.length + url.length };
  }
  // Lista o cita: cada renglón de la selección (o el renglón del cursor) empieza con "- " o "> "; si ya todos lo
  // tienen, se saca.
  const p = PREFIX[kind];
  const lineStart = text.lastIndexOf('\n', a - 1) + 1;
  const nl = text.indexOf('\n', b);
  const lineEnd = nl === -1 ? text.length : nl;
  const lines = text.slice(lineStart, lineEnd).split('\n');
  const all = lines.every((l) => l.startsWith(p));
  const next = lines.map((l) => (all ? l.slice(p.length) : `${p}${l}`)).join('\n');
  return { text: text.slice(0, lineStart) + next + text.slice(lineEnd), start: lineStart, end: lineStart + next.length };
}

/** Imágenes que pueden ir dentro de un correo (lo mismo que acepta el servidor, verificado por los bytes). */
export const INLINE_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
/** Hasta este tamaño una imagen va dentro del correo (lib/inbox/gmail.ts EMAIL_INLINE_IMAGE_MAX_BYTES). */
export const INLINE_IMAGE_UPLOAD_MAX = 3 * 1024 * 1024 - 64 * 1024;

/** La marca de una imagen dentro del correo: ![nombre](url), sin corchetes ni saltos en el nombre. */
export function inlineImageMarker(name: string, url: string): string {
  const alt = name.replace(/[[\]\r\n]+/g, ' ').trim().slice(0, 120) || 'image';
  return `![${alt}](${url})`;
}
