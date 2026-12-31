/**
 * Dónde termina un link de un mensaje de chat (Lines e Inbox). El mensaje, la tarjeta de vista previa, la pestaña
 * Links de la info del chat y la caché de vistas previas usan la misma regla, así todos abren la misma página. Puro.
 */

/** Los links http(s) de un mensaje, como vinieron (antes de recortarlos). */
const URL_RE = /\bhttps?:\/\/[^\s<>"']+/gi;

const QUOTE_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['“', '”'],
  ['‘', '’'],
  ['«', '»'],
  ['‹', '›'],
  ['「', '」'],
  ['『', '』'],
];

/** Una comilla del final que sobra: el link tiene más de esa que de su par (sirve para las que abren y las que cierran). */
function strayQuote(u: string, ch: string): boolean {
  const pair = QUOTE_PAIRS.find(([open, close]) => ch === open || ch === close);
  if (!pair) return false;
  const other = ch === pair[0] ? pair[1] : pair[0];
  return u.split(ch).length > u.split(other).length;
}

/**
 * El final de un link sin lo que es de la oración de alrededor:
 * - el punto, la coma, el "?"... del final;
 * - un ")" o "]" que no cierra uno que abrió adentro del link ("(ver https://x.com/a)" lo deja afuera,
 *   "https://es.wikipedia.org/wiki/Mercurio_(planeta)" lo conserva);
 * - una marca de formato de WhatsApp (*, _, ~) que cierra una que abrió antes del link ("*https://x.com/promo*"
 *   o "_más en https://x.com/a_"). Un link que termina en "_" sin un "_" antes lo conserva;
 * - los tres puntos "…" que pone el teléfono solo;
 * - una comilla tipográfica (“ ” ‘ ’ « » ‹ › 「 」) que no tiene su par adentro del link: el iPhone cambia las comillas
 *   rectas por estas, y "Mirá “https://x.com/promo”" abría "https://x.com/promo”", una página que no existe.
 *
 * - desde el primer emoji: "https://x.com/promo🔥" abría "…/promo%F0%9F%94%A5". Como en WhatsApp, el emoji corta el link
 *   (dibujos, banderas, tonos de piel, el selector de emoji y la unión de los compuestos).
 *
 * `before`: el texto del mensaje antes del link.
 */
const EMOJI = /[\p{Extended_Pictographic}\p{Regional_Indicator}\u{1F3FB}-\u{1F3FF}\uFE0F\u200D\u20E3]/u;

export function trimUrlEnd(url: string, before = ''): string {
  const cut = url.search(EMOJI);
  let u = cut === -1 ? url : url.slice(0, cut);
  for (;;) {
    const ch = u.slice(-1);
    if (/[.,;:!?…]/.test(ch)) u = u.slice(0, -1);
    else if (strayQuote(u, ch)) u = u.slice(0, -1);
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
