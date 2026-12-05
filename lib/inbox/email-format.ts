/**
 * Inbox: formato liviano de los correos que se mandan, como en Gmail pero escrito: **negrita**, *cursiva* (o
 * _cursiva_), [texto](https://link), listas con "- " o "1. " al principio del renglón, y links sueltos. El correo sale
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

/** Negrita, cursiva y links de un renglón ya escapado. */
function inline(escaped: string): string {
  // Los links se arman aparte y se dejan como marcas (\u0000n\u0000): ni un link dentro de otro, ni negrita o cursiva
  // dentro de una URL.
  const links: string[] = [];
  const keep = (html: string) => `\u0000${links.push(html) - 1}\u0000`;
  let s = escaped;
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
  s = s.replace(/(^|[^*\w])\*(?=\S)([^*\n]{1,500}?\S)\*(?![*\w])/g, '$1<em>$2</em>');
  s = s.replace(/(^|[^_\w])_(?=\S)([^_\n]{1,500}?\S)_(?![_\w])/g, '$1<em>$2</em>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i: string) => links[Number(i)] ?? '');
}

/** El texto con formato como HTML (párrafos, renglones, listas). */
export function emailHtml(text: string): string {
  // Sin la marca interna de los links (un \u0000 escrito no puede inyectar uno).
  const lines = escapeHtml(text.replace(/\r\n?/g, '\n').replace(/\u0000/g, '')).split('\n');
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
  for (const line of lines) {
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
    .replace(MD_LINK, (all, t: string, url: string) => (safeHref(url) ? `${t} (${keep(url)})` : all))
    .replace(BARE_LINK, (u) => keep(u))
    .replace(BOLD, '$1$2')
    .replace(/(^|[^*\w])\*(?=\S)([^*\n]{1,500}?\S)\*(?![*\w])/g, '$1$2')
    .replace(/(^|[^_\w])_(?=\S)([^_\n]{1,500}?\S)_(?![_\w])/g, '$1$2')
    .replace(/\u0000(\d+)\u0000/g, (_, i: string) => urls[Number(i)] ?? '');
}

/** ¿Tiene algo de formato? Sin formato ni firma, el correo sale solo como texto, como antes. */
export function hasFormatting(text: string): boolean {
  return emailPlain(text) !== text.replace(/\r\n?/g, '\n') || /^\s*([-•*]|\d{1,3}[.)])\s+/m.test(text) || /https?:\/\//.test(text);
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
export function emailParts(text: string, signature = '', html = false): { text: string; html?: string } {
  const full = withSignature(text, signature);
  if (!html && !hasFormatting(full) && !cleanSignature(signature)) return { text: full };
  return { text: emailPlain(full), html: emailHtml(full) };
}
