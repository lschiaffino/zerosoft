/**
 * Dar formato a lo elegido en el campo de un chat de WhatsApp (Lines e Inbox), como la barra que aparece en
 * WhatsApp Web al seleccionar texto y sus atajos: negrita, cursiva, tachado, monoespaciado y código en el texto;
 * viñetas, lista numerada y cita por renglón. Lo que sale es el formato de WhatsApp (*así*, _así_, ~así~, ```así```,
 * `así`, "- ", "1. ", "> "), el mismo que pinta components/groups/wa/RichText.tsx y que el teléfono muestra igual.
 *
 * Puro: recibe el texto y la selección y devuelve qué tramo reemplazar, con qué, y dónde queda la selección. Volver
 * a aplicar lo mismo lo saca (como en WhatsApp).
 */
import { parseWa, type WaNode } from '@/components/groups/wa/rich';

export type WaFormat = 'bold' | 'italic' | 'strike' | 'mono' | 'code' | 'bullets' | 'numbers' | 'quote';

export const WA_FORMATS: readonly WaFormat[] = ['bold', 'italic', 'strike', 'mono', 'code', 'bullets', 'numbers', 'quote'];

const WRAP: Partial<Record<WaFormat, string>> = { bold: '*', italic: '_', strike: '~', mono: '```', code: '`' };

/** Reemplazar [from, to) por `insert`; después, la selección va de selStart a selEnd (en el texto nuevo). */
export interface FormatEdit {
  from: number;
  to: number;
  insert: string;
  selStart: number;
  selEnd: number;
}

/** El texto con la edición aplicada (para tests y para cuando el navegador no puede insertar texto). */
export function applyEdit(text: string, e: FormatEdit): string {
  return text.slice(0, e.from) + e.insert + text.slice(e.to);
}

/**
 * Atajos como los de WhatsApp de escritorio: Ctrl/⌘+B negrita, Ctrl/⌘+I cursiva, Ctrl/⌘+Shift+X tachado y
 * Ctrl/⌘+Shift+M monoespaciado. Nada más: el resto de las teclas sigue su camino.
 */
export function formatForKey(e: { key: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }): WaFormat | null {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return null;
  const k = e.key.toLowerCase();
  if (!e.shiftKey && k === 'b') return 'bold';
  if (!e.shiftKey && k === 'i') return 'italic';
  if (e.shiftKey && k === 'x') return 'strike';
  if (e.shiftKey && k === 'm') return 'mono';
  return null;
}

const LINE_PREFIX: Record<'bullets' | 'numbers' | 'quote', RegExp> = {
  bullets: /^[-*•]\s+/,
  numbers: /^\d{1,3}\.\s+/,
  // Como en WhatsApp, "> " (o un ">" solo en el renglón): ">50" o ">=18" no son una cita.
  quote: /^>( |$)/,
};

/** Formato de la selección [start, end) de `text`. Sin nada elegido, el de texto no hace nada (null). */
export function formatSelection(text: string, start: number, end: number, kind: WaFormat): FormatEdit | null {
  const a = Math.max(0, Math.min(start, end, text.length));
  const b = Math.min(text.length, Math.max(start, end));
  const mark = WRAP[kind];
  if (mark) return wrap(text, a, b, mark, kind === 'mono');
  return lines(text, a, b, kind as 'bullets' | 'numbers' | 'quote');
}

function wrap(text: string, a: number, b: number, mark: string, block: boolean): FormatEdit | null {
  // Los marcadores de WhatsApp no pueden tener espacios del lado de adentro: lo elegido se recorta.
  let s = a;
  let e = b;
  while (s < e && /\s/.test(text[s])) s++;
  while (e > s && /\s/.test(text[e - 1])) e--;
  if (s === e) return null;
  // WhatsApp no pinta media palabra ("hola*mundo*" sale con los asteriscos): si lo elegido empieza o termina
  // adentro de una palabra, toma la palabra entera. El ``` de bloque sí va donde se eligió.
  if (!block) {
    while (s > 0 && WORD.test(text[s - 1])) s--;
    while (e < text.length && WORD.test(text[e])) e++;
  }
  // En un renglón solo (sin saltos) para los de palabras: WhatsApp no los cruza de un renglón a otro.
  const inner = text.slice(s, e);
  if (!block && inner.includes('\n')) return multiline(text, s, e, mark);
  const n = mark.length;
  // Ya tiene el formato (los marcadores justo afuera o justo adentro de lo elegido): se saca.
  if (text.slice(s - n, s) === mark && text.slice(e, e + n) === mark && s - n >= 0) {
    return { from: s - n, to: e + n, insert: inner, selStart: s - n, selEnd: e - n };
  }
  if (inner.length > 2 * n && inner.startsWith(mark) && inner.endsWith(mark)) {
    const bare = inner.slice(n, -n);
    return { from: s, to: e, insert: bare, selStart: s, selEnd: s + bare.length };
  }
  const flat = block ? inner : unwrapSame(inner, mark);
  return { from: s, to: e, insert: `${mark}${flat}${mark}`, selStart: s + n, selEnd: s + n + flat.length };
}

/** Letra, número o acento combinado: lo que WhatsApp toma como parte de una palabra al lado de un marcador. */
const WORD = /[\p{L}\p{N}\p{M}]/u;

const MARK_OF: Record<Exclude<WaNode, string>['kind'], string> = { b: '*', i: '_', s: '~', code: '`', pre: '```' };

/**
 * Lo elegido sin los tramos que ya tienen este mismo formato ("hola *mundo* chau" → "hola mundo chau"): WhatsApp
 * no anida una negrita adentro de otra, y "*hola *mundo* chau*" salía con asteriscos sueltos. Los otros formatos
 * quedan como estaban.
 */
function unwrapSame(inner: string, mark: string): string {
  const nodes = parseWa(inner);
  const has = (list: WaNode[]): boolean =>
    list.some((x) => typeof x !== 'string' && (MARK_OF[x.kind] === mark || (x.kind !== 'code' && x.kind !== 'pre' && has(x.children))));
  // Sin un tramo de este formato, el texto tal cual (nada que reescribir).
  if (!has(nodes)) return inner;
  const walk = (list: WaNode[]): string =>
    list
      .map((x) => {
        if (typeof x === 'string') return x;
        const m = MARK_OF[x.kind];
        const body = x.kind === 'code' || x.kind === 'pre' ? (x.children as string[]).join('') : walk(x.children);
        return m === mark ? body : `${m}${body}${m}`;
      })
      .join('');
  return walk(nodes);
}

/** Negrita (o cursiva, tachado, código) en varios renglones: cada renglón con texto por separado, como WhatsApp. */
function multiline(text: string, s: number, e: number, mark: string): FormatEdit {
  const n = mark.length;
  const parts = text.slice(s, e).split('\n');
  const has = (p: string) => {
    const t = p.trim();
    return !t || (t.length > 2 * n && t.startsWith(mark) && t.endsWith(mark));
  };
  const off = parts.every(has);
  const out = parts.map((p) => {
    const lead = /^\s*/.exec(p)?.[0] ?? '';
    const trail = /\s*$/.exec(p)?.[0] ?? '';
    const core = p.slice(lead.length, p.length - trail.length);
    if (!core) return p;
    return lead + (off ? core.slice(n, -n) : `${mark}${core}${mark}`) + trail;
  });
  const insert = out.join('\n');
  return { from: s, to: e, insert, selStart: s, selEnd: s + insert.length };
}

function lines(text: string, a: number, b: number, kind: 'bullets' | 'numbers' | 'quote'): FormatEdit {
  // Los renglones que toca la selección, enteros (con el cursor solo, el renglón donde está).
  const from = text.lastIndexOf('\n', a - 1) + 1;
  // Una selección que termina justo al principio de un renglón no lo incluye.
  const endAt = b > a && text[b - 1] === '\n' ? b - 1 : b;
  const nl = text.indexOf('\n', endAt);
  const to = nl === -1 ? text.length : nl;
  const rows = text.slice(from, to).split('\n');
  const re = LINE_PREFIX[kind];
  const filled = rows.filter((r) => r.trim());
  const off = filled.length > 0 && filled.every((r) => re.test(r));
  let i = 0;
  const out = rows.map((r) => {
    // Sin otro prefijo de lista o cita: pasar de viñetas a números cambia el prefijo, no lo suma.
    const bare = r.replace(LINE_PREFIX.bullets, '').replace(LINE_PREFIX.numbers, '').replace(LINE_PREFIX.quote, '');
    if (off) return r.replace(re, '');
    if (!r.trim() && rows.length > 1) return r;
    i += 1;
    const prefix = kind === 'bullets' ? '- ' : kind === 'numbers' ? `${i}. ` : '> ';
    return prefix + bare;
  });
  const insert = out.join('\n');
  // Un solo renglón con el cursor: queda al final del renglón (para seguir escribiendo después de "- ").
  const collapsed = a === b && rows.length === 1;
  return { from, to, insert, selStart: collapsed ? from + insert.length : from, selEnd: from + insert.length };
}
