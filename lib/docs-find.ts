/**
 * Buscar en la página (Cmd+F en Docs): coincidencias sin mayúsculas ni tildes, como Notion, con las
 * posiciones en el texto original para poder marcarlas en el DOM. Con `matchCase` las mayúsculas
 * cuentan (las tildes se siguen ignorando, como "Coincidir mayúsculas" de Google Docs).
 */

export interface FindOptions {
  matchCase?: boolean;
}

/** Texto plegado (minúsculas, sin tildes) y, por cada carácter plegado, su posición en el original. */
function fold(text: string, matchCase = false): { folded: string; origin: number[] } {
  let folded = '';
  const origin: number[] = [];
  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i) ?? 0;
    const ch = String.fromCodePoint(cp);
    const bare = ch.normalize('NFD').replace(/\p{M}+/gu, '');
    const f = matchCase ? bare : bare.toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '');
    for (let k = 0; k < f.length; k++) origin.push(i);
    folded += f;
    i += ch.length;
  }
  return { folded, origin };
}

/** Plegado de la búsqueda (lo mismo que el texto). */
export function foldQuery(query: string, opts: FindOptions = {}): string {
  return fold(query, opts.matchCase).folded;
}

/**
 * Rangos [inicio, fin) de `query` en `text`, sin superponerse. Una búsqueda vacía o solo de espacios
 * no da nada.
 */
export function findInText(text: string, query: string, opts: FindOptions = {}): Array<[number, number]> {
  const q = foldQuery(query, opts);
  if (!q.trim()) return [];
  const { folded, origin } = fold(text, opts.matchCase);
  const out: Array<[number, number]> = [];
  for (let i = folded.indexOf(q); i >= 0; i = folded.indexOf(q, i + q.length)) {
    const last = origin[i + q.length - 1];
    // El fin incluye las marcas que siguen al último carácter (la tilde suelta de "cafe\u0301").
    let end = last + String.fromCodePoint(text.codePointAt(last) ?? 0).length;
    while (end < text.length && /\p{M}/u.test(text[end])) end++;
    out.push([origin[i], end]);
  }
  return out;
}
