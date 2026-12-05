/**
 * Anidamientos que el parser HTML del navegador no respeta: cierra o mueve
 * elementos y el DOM ya no es el árbol que React mandó, así que al hidratar
 * React no encuentra lo que espera (error #418, "HTML"). Revisa el HTML que
 * sale de renderToString (bien formado: cada etiqueta abierta se cierra),
 * no HTML cualquiera.
 */

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style', 'textarea', 'title']);

/** Abrir uno de estos dentro de un <p> lo cierra (el contenido queda afuera). */
const CLOSES_P = new Set([
  'address', 'article', 'aside', 'blockquote', 'details', 'dialog', 'div', 'dl', 'fieldset', 'figcaption', 'figure',
  'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hgroup', 'hr', 'main', 'menu', 'nav', 'ol', 'p',
  'pre', 'section', 'table', 'ul',
]);
const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const TABLE_SECTIONS = new Set(['thead', 'tbody', 'tfoot']);
const TABLE_CHILDREN = new Set(['caption', 'colgroup', 'thead', 'tbody', 'tfoot']);

export function htmlNestingProblems(html: string): string[] {
  const problems: string[] = [];
  const stack: string[] = [];
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)([^>]*)>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (!m[2]) continue; // comentario (React marca texto y boundaries así)
    const tag = m[2].toLowerCase();
    if (m[1]) {
      const i = stack.lastIndexOf(tag);
      if (i >= 0) stack.length = i;
      continue;
    }
    const parent = stack[stack.length - 1];
    const where = `${[...stack.slice(-4), tag].join(' > ')}`;
    if (CLOSES_P.has(tag) && stack.includes('p')) problems.push(`<${tag}> dentro de <p>: ${where}`);
    if (tag === 'a' && stack.includes('a')) problems.push(`<a> dentro de <a>: ${where}`);
    if (tag === 'form' && stack.includes('form')) problems.push(`<form> dentro de <form>: ${where}`);
    if (tag === 'button' && stack.includes('button')) problems.push(`<button> dentro de <button>: ${where}`);
    if (HEADINGS.has(tag) && parent && HEADINGS.has(parent)) problems.push(`<${tag}> dentro de <${parent}>: ${where}`);
    if (tag === 'tr' && !(parent && TABLE_SECTIONS.has(parent))) problems.push(`<tr> sin thead/tbody/tfoot: ${where}`);
    if ((tag === 'td' || tag === 'th') && parent !== 'tr') problems.push(`<${tag}> fuera de <tr>: ${where}`);
    if (parent === 'table' && tag !== 'tr' && !TABLE_CHILDREN.has(tag)) problems.push(`<${tag}> suelto en <table>: ${where}`);
    if (parent && (parent === 'ul' || parent === 'ol') && tag !== 'li' && tag !== 'script' && tag !== 'template') problems.push(`<${tag}> suelto en <${parent}>: ${where}`);
    if (VOID.has(tag) || m[3].trimEnd().endsWith('/')) continue;
    if (RAW.has(tag)) {
      const close = html.indexOf(`</${tag}`, re.lastIndex);
      re.lastIndex = close < 0 ? html.length : close;
    }
    stack.push(tag);
  }
  return problems;
}

/** Medio par sustituto (medio emoji): el HTML en UTF-8 lo escribe como "�" y el texto del cliente no coincide. */
export function hasLoneSurrogate(s: string): boolean {
  return /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);
}
