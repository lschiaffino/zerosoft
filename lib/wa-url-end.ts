/**
 * Dónde termina un link de un mensaje de chat (Lines e Inbox). El mensaje, la tarjeta de vista previa, la pestaña
 * Links de la info del chat y la caché de vistas previas usan la misma regla, así todos abren la misma página. Puro.
 */

/** Los links http(s) de un mensaje, como vinieron (antes de recortarlos). */
const URL_RE = /\bhttps?:\/\/[^\s<>"']+/gi;

/**
 * El final de un link sin lo que es de la oración de alrededor:
 * - el punto, la coma, el "?"... del final;
 * - un ")" o "]" que no cierra uno que abrió adentro del link ("(ver https://x.com/a)" lo deja afuera,
 *   "https://es.wikipedia.org/wiki/Mercurio_(planeta)" lo conserva);
 * - una marca de formato de WhatsApp (*, _, ~) que cierra una que abrió antes del link ("*https://x.com/promo*"
 *   o "_más en https://x.com/a_"). Un link que termina en "_" sin un "_" antes lo conserva.
 * `before`: el texto del mensaje antes del link.
 */
export function trimUrlEnd(url: string, before = ''): string {
  let u = url;
  for (;;) {
    const ch = u.slice(-1);
    if (/[.,;:!?]/.test(ch)) u = u.slice(0, -1);
    else if (ch === ')' && u.split(')').length > u.split('(').length) u = u.slice(0, -1);
    else if (ch === ']' && u.split(']').length > u.split('[').length) u = u.slice(0, -1);
    else if ((ch === '*' || ch === '_' || ch === '~') && before.includes(ch)) u = u.slice(0, -1);
    else return u;
  }
}

/** Los links http(s) de un mensaje, recortados, sin repetir y en orden. */
export function urlsIn(text: string): string[] {
  const out: string[] = [];
  const s = String(text ?? '');
  for (const m of s.matchAll(URL_RE)) {
    const url = trimUrlEnd(m[0], s.slice(0, m.index));
    if (/^https?:\/\/./i.test(url) && !out.includes(url)) out.push(url);
  }
  return out;
}
