/**
 * Inbox: formato liviano de los correos que se mandan, como en Gmail pero escrito: **negrita**, *cursiva* (o
 * _cursiva_), ++subrayado++, ~~tachado~~, [texto](https://link), listas con "- " o "1. " al principio del renglón,
 * citas con "> " al principio del renglón, links sueltos e imágenes dentro del correo: ![nombre](/api/files/…), un
 * archivo subido por la persona (pegado o arrastrado en el campo) que sale como imagen del correo (cid:, ver
 * inlineImagesIn) y en el texto plano como [nombre]. El correo sale
 * con dos partes (text/plain y text/html): el texto plano sin las marcas, el HTML con el formato. Todo lo que escribe
 * la persona se escapa antes de dar formato: nada de HTML propio. Puro (lo usan el servidor y la pantalla).
 *
 * La firma de la cuenta (inbox_accounts.signature) va al final, después de "-- " (el separador de firmas de los
 * correos), con el mismo formato.
 */

const MAX_SIGNATURE = 2000;

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Solo links http(s) y mailto: nada de javascript: ni data:. */
function safeHref(raw: string): string | null {
  const v = raw.trim();
  return /^(https?:\/\/[^\s<>"']+|mailto:[^\s<>"']+)$/i.test(v) ? v : null;
}

// [texto](url), con un nivel de paréntesis adentro de la URL (Foo_(bar)).
const MD_LINK = /\[([^\]\n]{1,200})\]\(((?:[^()\s]|\([^()\s]{0,200}\)){1,2000})\)/g;
// Un link suelto en el texto ya escapado: termina antes de un espacio, de comillas o de < > escapados.
const BARE_LINK_ESCAPED = /(^|[\s(]|&quot;|&#39;)(https?:\/\/(?:(?!&quot;|&#39;|&lt;|&gt;)[^\s<\u0000])+?)(?=[.,;:!?)\]]*(?:\s|$|&quot;|&#39;|&lt;|&gt;|<))/g;
// Un link suelto en el texto sin escapar (para el texto plano).
const BARE_LINK = /https?:\/\/[^\s<>"']+/g;
// **negrita** como palabra: no dentro de "2**3".
const BOLD = /(^|[^*\w])\*\*(?=\S)([^*\n]{1,500}?\S)\*\*(?![*\w])/g;
// ++subrayado++ y ~~tachado~~, también como palabra ("C++ y C++" no cambia).
const UNDERLINE = /(^|[^+\w])\+\+(?=\S)([^+\n]{1,500}?\S)\+\+(?![+\w])/g;
const STRIKE = /(^|[^~\w])~~(?=\S)([^~\n]{1,500}?\S)~~(?![~\w])/g;
// Una imagen subida: ![nombre](/api/files/<id>/<nombre seguro>) (lib/files/url.ts). Solo esas: nunca una URL de afuera.
const IMAGE = /!\[([^\]\n]{0,200})\]\((\/api\/files\/[A-Za-z0-9_-]{22}\/[A-Za-z0-9._-]{1,80})\)/g;
// Un renglón citado: "> " al principio (en el texto ya escapado, "&gt; ").
const QUOTE = /^\s{0,3}>\s?/;
const QUOTE_ESCAPED = /^\s{0,3}&gt;\s?/;

/** Hasta tantas imágenes dentro de un correo; las demás quedan como [nombre]. */
export const EMAIL_INLINE_IMAGES_MAX = 10;

/** Una imagen dentro del correo: el archivo subido, su nombre y el Content-ID con que la usa el HTML (src="cid:…"). */
export interface InlineImageRef {
  url: string;
  alt: string;
  cid: string;
}

/**
 * Las imágenes del texto, en orden y sin repetir (la misma imagen dos veces usa el mismo Content-ID), hasta
 * EMAIL_INLINE_IMAGES_MAX. El Content-ID sale de la posición: el mismo texto da siempre el mismo HTML.
 */
export function inlineImagesIn(text: string): InlineImageRef[] {
  const out: InlineImageRef[] = [];
  for (const m of text.matchAll(IMAGE)) {
    if (out.some((i) => i.url === m[2])) continue;
    if (out.length >= EMAIL_INLINE_IMAGES_MAX) break;
    out.push({ url: m[2], alt: m[1].trim(), cid: `image${out.length + 1}.zs@zerosoft` });
  }
  return out;
}

/** El nombre que queda de una imagen en el texto plano (y en el HTML, si ya no entra). */
const imageLabel = (alt: string) => `[${alt.trim() || 'image'}]`;

/** Negrita, cursiva, subrayado, tachado, imágenes y links de un renglón ya escapado. */
function inlineOf(escaped: string, images: InlineImageRef[] = []): string {
  // Los links se arman aparte y se dejan como marcas (\u0000n\u0000): ni un link dentro de otro, ni negrita o cursiva
  // dentro de una URL.
  const links: string[] = [];
  const keep = (html: string) => `\u0000${links.push(html) - 1}\u0000`;
  let s = escaped;
  // Imágenes primero (su "[nombre](…)" no es un link). La URL no cambia al escapar (solo letras, números, . _ - /).
  s = s.replace(IMAGE, (_all, alt: string, url: string) => {
    const img = images.find((i) => i.url === url);
    return img ? keep(`<img src="cid:${img.cid}" alt="${alt}" style="max-width:100%;height:auto">`) : keep(imageLabel(alt));
  });
  // [texto](url): la URL ya viene escapada (& → &amp;); se desescapa para validarla y se vuelve a escapar.
  s = s.replace(MD_LINK, (all, text: string, url: string) => {
    const href = safeHref(url.replace(/&amp;/g, '&'));
    return href ? keep(`<a href="${escapeHtml(href)}">${text}</a>`) : all;
  });
  // Links sueltos.
  s = s.replace(BARE_LINK_ESCAPED, (all, pre: string, url: string) => {
    const href = safeHref(url.replace(/&amp;/g, '&'));
    return href ? `${pre}${keep(`<a href="${escapeHtml(href)}">${url}</a>`)}` : all;
  });
  s = s.replace(BOLD, '$1<strong>$2</strong>');
  s = s.replace(UNDERLINE, '$1<u>$2</u>');
  s = s.replace(STRIKE, '$1<s>$2</s>');
  s = s.replace(/(^|[^*\w])\*(?=\S)([^*\n]{1,500}?\S)\*(?![*\w])/g, '$1<em>$2</em>');
  s = s.replace(/(^|[^_\w])_(?=\S)([^_\n]{1,500}?\S)_(?![_\w])/g, '$1<em>$2</em>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i: string) => links[Number(i)] ?? '');
}

/** El estilo de una cita, como la de Gmail (sin estilos, muchos programas de correo no la marcan). */
const BLOCKQUOTE = '<blockquote style="margin:0 0 0 0.8ex;border-left:2px solid #ccc;padding-left:1ex;color:#555">';

/** El texto con formato como HTML (párrafos, renglones, listas, citas e imágenes, src="cid:…" de inlineImagesIn). */
export function emailHtml(text: string): string {
  const clean = text.replace(/\r\n?/g, '\n').replace(/\u0000/g, '');
  const images = inlineImagesIn(clean);
  const inline = (line: string) => inlineOf(line, images);
  // Sin la marca interna de los links (un \u0000 escrito no puede inyectar uno).
  const lines = escapeHtml(clean).split('\n');
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  const close = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push(`<p>${para.join('<br>')}</p>`);
    para = [];
  };
  let quote = null as string[] | null;
  const closeQuote = () => {
    if (quote) out.push(`${BLOCKQUOTE}${quote.join('<br>')}</blockquote>`);
    quote = null;
  };
  for (const line of lines) {
    if (QUOTE_ESCAPED.test(line)) {
      flush();
      close();
      (quote ??= []).push(inline(line.replace(QUOTE_ESCAPED, '')));
      continue;
    }
    closeQuote();
    const ul = /^\s*[-•*]\s+(.*)$/.exec(line);
    const ol = /^\s*\d{1,3}[.)]\s+(.*)$/.exec(line);
    if (ul || ol) {
      flush();
      const kind = ul ? 'ul' : 'ol';
      if (list !== kind) {
        close();
        out.push(`<${kind}>`);
        list = kind;
      }
      out.push(`<li>${inline((ul ?? ol)![1])}</li>`);
      continue;
    }
    close();
    if (!line.trim()) flush();
    else para.push(inline(line));
  }
  flush();
  close();
  closeQuote();
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5">${out.join('')}</div>`;
}

/** El texto plano: sin las marcas de formato; un link con texto queda "texto (url)". */
export function emailPlain(text: string): string {
  // Las URLs quedan como están (un "_" o "*" de una URL no es formato): se apartan y se vuelven a poner al final.
  const urls: string[] = [];
  const keep = (u: string) => `\u0000${urls.push(u) - 1}\u0000`;
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .replace(IMAGE, (_all, alt: string) => imageLabel(alt))
    .replace(MD_LINK, (all, t: string, url: string) => (safeHref(url) ? `${t} (${keep(url)})` : all))
    .replace(BARE_LINK, (u) => keep(u))
    .replace(BOLD, '$1$2')
    .replace(UNDERLINE, '$1$2')
    .replace(STRIKE, '$1$2')
    .replace(/(^|[^*\w])\*(?=\S)([^*\n]{1,500}?\S)\*(?![*\w])/g, '$1$2')
    .replace(/(^|[^_\w])_(?=\S)([^_\n]{1,500}?\S)_(?![_\w])/g, '$1$2')
    .replace(/\u0000(\d+)\u0000/g, (_, i: string) => urls[Number(i)] ?? '');
}

/** ¿Tiene algo de formato? Sin formato ni firma, el correo sale solo como texto, como antes. */
export function hasFormatting(text: string): boolean {
  return emailPlain(text) !== text.replace(/\r\n?/g, '\n') || /^\s*([-•*]|\d{1,3}[.)])\s+/m.test(text) || /https?:\/\//.test(text) || text.split('\n').some((l) => QUOTE.test(l));
}

/** La firma limpia para guardar: hasta 2000 caracteres, sin espacios de más al final. */
export function cleanSignature(raw: unknown): string {
  // Primero se corta (un texto enorme no llega a las expresiones), después se limpia el final.
  return typeof raw === 'string' ? raw.slice(0, MAX_SIGNATURE + 100).replace(/\r\n?/g, '\n').trimEnd().slice(0, MAX_SIGNATURE) : '';
}

/** El cuerpo con la firma al final, después del separador "-- " (si hay firma). */
export function withSignature(text: string, signature: string): string {
  const sig = cleanSignature(signature);
  return sig ? `${text.trimEnd()}\n\n-- \n${sig}` : text;
}

/**
 * Las dos partes del correo: texto plano y, si hace falta, HTML. `html`: con HTML aunque no tenga formato (la
 * confirmación de lectura necesita la parte HTML para el pixel).
 */
export function emailParts(text: string, signature = '', html = false): { text: string; html?: string; images: InlineImageRef[] } {
  const full = withSignature(text, signature);
  if (!html && !hasFormatting(full) && !cleanSignature(signature)) return { text: full, images: [] };
  return { text: emailPlain(full), html: emailHtml(full), images: inlineImagesIn(full.replace(/\r\n?/g, '\n').replace(/\u0000/g, '')) };
}

/** Un reenvío: la nota propia y el bloque del original, en texto y en HTML (lib/inbox/forward-text.ts). */
export interface ForwardBody {
  note: string;
  quotedText: string;
  quotedHtml: string;
}

/**
 * Las partes de un reenvío, como Gmail: la nota (con su formato, sus imágenes y la firma de la cuenta) y debajo el
 * bloque del original; siempre con HTML (el original va con su formato).
 */
export function forwardEmailParts(fwd: ForwardBody, signature = ''): { text: string; html: string; images: InlineImageRef[] } {
  const sig = cleanSignature(signature);
  const top = fwd.note.replace(/\r\n?/g, '\n').replace(/\u0000/g, '').trim();
  const note = top ? withSignature(top, sig) : sig ? `-- \n${sig}` : '';
  const text = [note ? emailPlain(note) : '', fwd.quotedText].filter(Boolean).join('\n\n');
  return { text, html: `${note ? emailHtml(note) : ''}<br>${fwd.quotedHtml}`, images: note ? inlineImagesIn(note) : [] };
}
