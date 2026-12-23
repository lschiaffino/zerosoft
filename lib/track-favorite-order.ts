/**
 * Orden de Favoritos en el sidebar de Track (como Linear: se arrastran para
 * reordenarlos). Los favoritos vienen de tres tablas (issues, vistas y
 * projects/initiatives/cycles) y las vistas personales; acá se guarda, por
 * persona, una sola lista de claves `<tipo>:<id>` con el orden elegido.
 *
 * Lo que no está en la lista guardada (un favorito nuevo) va al final, en su
 * orden de siempre, como en Linear.
 */
export const FAVORITE_ORDER_MAX = 250;
/**
 * `issue:<id>`, `plan:<id>`, `initiative:<id>`, `cycle:<id>`, `label:<id>`, `doc:<id>`, `view:<id>`, `pview:<id>`
 * o `folder:<id>` (una carpeta de Favoritos, lib/track-favorite-folders.ts).
 */
export const FAVORITE_KEY_RE = /^(issue|plan|initiative|cycle|label|doc|view|pview|folder):[\w.:-]{1,120}$/;

/**
 * Ordena `keys` (el orden de siempre) según `saved`: primero las que están
 * guardadas, en ese orden, y después las nuevas en el orden de siempre.
 */
export function applyFavoriteOrder(keys: string[], saved: string[]): string[] {
  const rank = new Map<string, number>();
  saved.forEach((k, i) => {
    if (!rank.has(k)) rank.set(k, i);
  });
  const known = keys.filter((k) => rank.has(k)).sort((a, b) => rank.get(a)! - rank.get(b)!);
  const fresh = keys.filter((k) => !rank.has(k));
  return [...known, ...fresh];
}

/** Mueve la clave `key` al lugar de `target` (arrastrar una fila sobre otra). Sin cambios si alguna falta. */
export function moveFavorite(keys: string[], key: string, target: string): string[] {
  const from = keys.indexOf(key);
  const to = keys.indexOf(target);
  if (from < 0 || to < 0 || from === to) return keys;
  const next = [...keys];
  next.splice(to, 0, next.splice(from, 1)[0]);
  return next;
}
