/**
 * Formatos de la bandeja estilo WhatsApp Web: hora de la lista, separadores
 * de día, color estable por remitente, tamaños y duraciones. Puro (lo usan
 * la interfaz y los tests).
 */
import { parseDbUtc } from '@/lib/utils';
import { inviteLinks } from '@/lib/wa-invite';
import { formatPhone } from '@/components/inbox/wa/util';
import { trimUrlEnd } from '@/lib/wa-url-end';

const DAY = 86_400_000;

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function capitalize(s: string, locale: string): string {
  return s ? s.charAt(0).toLocaleUpperCase(locale) + s.slice(1) : s;
}

/** "hoy" / "ayer" en el idioma, con mayúscula. */
export function relativeDay(offset: 0 | -1, locale: string): string {
  try {
    return capitalize(new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(offset, 'day'), locale);
  } catch {
    return offset === 0 ? 'Today' : 'Yesterday';
  }
}

/**
 * Hora de la lista de chats, como WhatsApp: hoy la hora, ayer "Ayer", esta
 * semana el día, antes la fecha corta.
 */
export function listTime(iso: string | null | undefined, locale: string, now = new Date()): string {
  if (!iso) return '';
  const d = parseDbUtc(iso);
  if (Number.isNaN(d.getTime())) return '';
  const days = Math.round((startOfDay(now) - startOfDay(d)) / DAY);
  if (days <= 0) return d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  if (days === 1) return relativeDay(-1, locale);
  if (days < 7) return capitalize(d.toLocaleDateString(locale, { weekday: 'long' }), locale);
  return d.toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Separador de día en el hilo: Hoy, Ayer, el día de la semana, o la fecha. */
export function dayLabel(iso: string, locale: string, now = new Date()): string {
  const d = parseDbUtc(iso);
  if (Number.isNaN(d.getTime())) return '';
  const days = Math.round((startOfDay(now) - startOfDay(d)) / DAY);
  if (days <= 0) return relativeDay(0, locale);
  if (days === 1) return relativeDay(-1, locale);
  if (days < 7) return capitalize(d.toLocaleDateString(locale, { weekday: 'long' }), locale);
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'long', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}

export type LastSeenKey = 'today' | 'yesterday' | 'on';

/**
 * "últ. vez hoy a las 14:05" / "ayer a las…" / "el 3 dic a las…", como WhatsApp Web (Lines e Inbox). `say` arma la
 * frase con la clave de cada app. Una hora que no se puede leer da ''.
 */
export function lastSeenText(iso: string, locale: string, say: (key: LastSeenKey, values: { time: string; date: string }) => string, now = new Date()): string {
  const d = parseDbUtc(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  const days = Math.round((startOfDay(now) - startOfDay(d)) / DAY);
  if (days <= 0) return say('today', { time, date: '' });
  if (days === 1) return say('yesterday', { time, date: '' });
  const date = d.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  return say('on', { time, date });
}

/** Clave del día local (para agrupar mensajes por día en la zona de quien mira). */
export function localDayKey(iso: string): string {
  const d = parseDbUtc(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/** Color estable (0..11) para un remitente de grupo o un avatar sin foto. */
export function colorIndex(seed: string, n = 12): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return h % n;
}

/** Iniciales para el avatar (sin el "+" de un teléfono). */
export function initials(name: string): string {
  const words = name.replace(/^\+/, '').split(/\s+/).filter(Boolean);
  if (words.length === 0) return '#';
  if (/^\d/.test(words[0])) return '#';
  return words
    .slice(0, 2)
    .map((w) => Array.from(w)[0] ?? '')
    .join('')
    .toLocaleUpperCase();
}

/** 1.2 MB, 340 kB. */
export function fileSize(bytes: number, locale: string): string {
  if (!bytes || bytes < 0) return '';
  const units = ['B', 'kB', 'MB', 'GB'];
  let v = bytes;
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return `${v.toLocaleString(locale, { maximumFractionDigits: v < 10 && i > 0 ? 1 : 0 })} ${units[i]}`;
}

/** 0:07, 1:32. */
export function duration(sec: number): string {
  const s = Math.max(0, Math.round(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Extensión en mayúsculas para la tarjeta de documento ("PDF"). */
export function extensionOf(name: string, type: string): string {
  const m = /\.([a-z0-9]{1,6})$/i.exec(name);
  if (m) return m[1].toUpperCase();
  const t = /\/([a-z0-9.+-]+)$/i.exec(type)?.[1] ?? '';
  return t.replace(/^(x-|vnd\.)/, '').split(/[.+]/)[0].slice(0, 6).toUpperCase();
}

/**
 * Un nombre de archivo en dos partes para cortarlo en el medio con CSS: el
 * principio (que se achica con "…") y el final que siempre se ve (los últimos
 * caracteres con la extensión). Los nombres cortos van enteros en la primera.
 */
export function splitFileName(name: string, tail = 10): [string, string] {
  const chars = [...name];
  if (chars.length <= tail * 2) return [name, ''];
  return [chars.slice(0, -tail).join(''), chars.slice(-tail).join('')];
}

/** Extensiones de archivo que no son un dominio de mail (imágenes retina "@2x", documentos, audio y video). */
const FILE_END = /\.(png|jpe?g|gif|webp|svg|heic|heif|avif|bmp|tiff?|ico|pdf|docx?|xlsx?|pptx?|csv|txt|mp4|m4v|webm|mp3|m4a|wav|ogg|opus|zip|rar|7z)$/i;

/** Texto con links: partes de texto, de URL y de teléfono (sin HTML). */
export function linkify(text: string): Array<{ text: string; href?: string; phone?: string }> {
  const out: Array<{ text: string; href?: string; phone?: string }> = [];
  // Como WhatsApp: links con http(s), los que empiezan con www. y los mails (mailto:). El signo final de la
  // oración (punto, coma, un paréntesis que no es del link) no entra en el link. Los teléfonos también se marcan (phoneIn).
  const re = /\b(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+|[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,})/gi;
  const push = (chunk: string) => {
    for (const p of phoneParts(chunk)) out.push(p);
  };
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const isUrl = /^(https?:\/\/|www\.)/i.test(m[1]);
    const raw = isUrl ? trimUrlEnd(m[1], text.slice(0, m.index)) : m[1];
    // "https://." o "www.," solos no son un link.
    if (isUrl && !/^(https?:\/\/|www\.)./i.test(raw)) continue;
    // Un archivo con "@" ("logo@2x.png") no es un mail: termina en una extensión de archivo, no en un dominio.
    // (con lo que sigue pegado: el mail termina en letras y "clip@1080p.mp4" se cortaba en ".mp").
    if (!isUrl && FILE_END.test(raw + (/^[a-z0-9]*/i.exec(text.slice(m.index + raw.length))?.[0] ?? ''))) continue;
    if (m.index > last) push(text.slice(last, m.index));
    const href = /^https?:\/\//i.test(raw) ? raw : /^www\./i.test(raw) ? `https://${raw}` : `mailto:${raw}`;
    out.push({ text: raw, href });
    last = m.index + raw.length;
  }
  if (last < text.length) push(text.slice(last));
  return out;
}

/**
 * Un teléfono escrito en un mensaje, como lo marca WhatsApp: con "+" y de 8 a 15 dígitos, o sin "+" desde 10
 * dígitos (un número local con característica), con espacios, guiones, puntos o paréntesis entre los grupos.
 * No toma una mención ("@5491155550000"), ni dígitos pegados a letras (un código de pedido "AB1234567890"),
 * ni una fecha, una hora o un importe con separador de miles. `phone` son solo los dígitos.
 * Tampoco un número de pedido con "#" ni lo que tiene la forma de un documento (ID_SHAPES): en un chat de trabajo se
 * escriben todo el tiempo, y WhatsApp no los marca porque no son un teléfono válido.
 */
const PHONE_RE = /(?<![\p{L}\p{N}@+_/.#-])(\+?\(?\d[\d\s().-]{6,22}\d)(?![\p{L}\p{N}@_])/gu;

/** CUIT/CUIL ("20-12345678-9"), CPF ("123.456.789-09") y número de factura ("0003-00012345", punto de venta y número). */
const ID_SHAPES = [/^\d{2}-\d{8}-\d$/, /^\d{3}\.\d{3}\.\d{3}-\d{2}$/, /^\d{4,5}-\d{8}$/];

export function phoneParts(text: string): Array<{ text: string; phone?: string }> {
  const out: Array<{ text: string; phone?: string }> = [];
  let last = 0;
  PHONE_RE.lastIndex = 0;
  for (let m = PHONE_RE.exec(text); m; m = PHONE_RE.exec(text)) {
    const raw = m[1];
    const digits = raw.replace(/\D/g, '');
    const plus = raw.startsWith('+');
    // Separadores de a uno (un "  " o "--" son dos números) y sin saltos de línea.
    const clean = !/[\s().-]{2,}/.test(raw.replace(/\) /g, ')').replace(/ \(/g, '(')) && !/\n/.test(raw);
    // Un importe con separador de miles ("1.234.567.890") no es un teléfono.
    const amount = /^\d{1,3}([.,]\d{3})+$/.test(raw);
    const id = ID_SHAPES.some((re) => re.test(raw));
    if (!clean || amount || id || digits.length > 15 || digits.length < (plus ? 8 : 10)) continue;
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    out.push({ text: raw, phone: digits });
    last = m.index + raw.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out.length ? out : [{ text }];
}

/**
 * Un emoji entero (un grafema): dibujo, bandera (dos letras regionales) o tecla (1️⃣, #️⃣). Un dígito suelto no, ni un
 * símbolo que se ve como texto (© o ™ sin el selector de emoji).
 */
const EMOJI_GRAPHEME = /^(?:(?=.*\p{Extended_Pictographic})(?=.*[\p{Emoji_Presentation}\ufe0f\p{Emoji_Modifier}\u200d\u{e0020}-\u{e007f}])[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Emoji_Component}\u200d\ufe0f\u{e0020}-\u{e007f}]+|\p{Regional_Indicator}{2}|[0-9#*]\ufe0f?\u20e3)$/u;

function graphemes(text: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) return Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), (s) => s.segment);
  return Array.from(text);
}

/**
 * Cuántos emojis tiene un mensaje que es solo emojis (1 a 3), o 0 si tiene otra cosa o más de 3. Como WhatsApp, un
 * emoji compuesto cuenta como uno (👨‍👩‍👧‍👦, 👍🏽, 🇦🇷, 1️⃣): con cuántos son, el tamaño (uno solo, el más grande).
 */
export function emojiCount(text: string): 0 | 1 | 2 | 3 {
  const t = text.trim();
  if (!t || t.length > 80) return 0;
  const parts = graphemes(t.replace(/\s+/g, ''));
  if (parts.length > 3 || !parts.every((g) => EMOJI_GRAPHEME.test(g))) return 0;
  return parts.length as 1 | 2 | 3;
}

/** Solo emojis (1 a 3): WhatsApp los muestra grandes y sin burbuja de color. */
export function onlyEmoji(text: string): boolean {
  return emojiCount(text) > 0;
}

/** URL de un video para mostrar su primer cuadro como miniatura (sin reproducirlo). */
export function posterFrame(url: string): string {
  return `${url}#t=0.1`;
}

/** Barras fijas por mensaje (parecen una onda, sin decodificar el audio). */
export function bars(seed: string, n = 36): number[] {
  const out: number[] = [];
  let h = colorIndex(seed, 9973) + 7;
  for (let i = 0; i < n; i++) {
    h = (h * 1103515245 + 12345) & 0x7fffffff;
    out.push(0.25 + ((h >> 8) % 1000) / 1333);
  }
  return out;
}


/** La forma de onda que manda WhatsApp (0..100) → 36 barras de 0,25 a 1. */
export function waveBars(wave: number[] | undefined, seed: string, n = 36): number[] {
  if (!wave || wave.length < 8) return bars(seed, n);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i * wave.length) / n);
    const b = Math.max(a + 1, Math.floor(((i + 1) * wave.length) / n));
    const slice = wave.slice(a, b);
    const v = slice.reduce((s, x) => s + x, 0) / slice.length / 100;
    out.push(0.18 + Math.min(1, v) * 0.82);
  }
  return out;
}

/** Primer link http(s) de un texto (sin la puntuación del final). */
export function firstUrl(text: string): string {
  const m = /\bhttps?:\/\/[^\s<>"']+/i.exec(text ?? '');
  return m ? trimUrlEnd(m[0], text.slice(0, m.index)) : '';
}

/** El link de la tarjeta del mensaje: la primera invitación a un grupo de WhatsApp si hay, si no el primer link. */
export function previewUrl(text: string): string {
  return inviteLinks(text)[0]?.url ?? firstUrl(text);
}

/** Teléfono con formato, como lo muestra WhatsApp: "+54 9 11 5555-0000" (lo enmascarado queda como vino). */
export function formatWaPhone(phone: string, masked = false): string {
  if (masked) return phone;
  return formatPhone(phone);
}

/**
 * El nombre de un chat de Lines para mostrar. Un 1:1 sin nombre llega del servidor como "+<dígitos>"
 * (chatDisplayName): va con formato, como en Inbox y WhatsApp Web ("+54 9 11 5555-0000"). Un teléfono
 * enmascarado (quien no ve números) no son solo dígitos y queda como vino; un grupo o un nombre, igual.
 */
export function chatLabel(c: { name: string; kind: string; phone?: string | null }): string {
  const phone = c.phone ?? '';
  if (c.kind === 'group' || !/^\d{6,15}$/.test(phone) || c.name !== `+${phone}`) return c.name;
  return formatPhone(phone);
}
