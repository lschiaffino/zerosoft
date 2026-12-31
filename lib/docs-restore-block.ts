/**
 * Docs: traer de vuelta un solo bloque de una versión vieja, sin pisar el
 * resto de la página (Notion solo restaura la página entera). Puro: lo usa
 * el panel de historial (vista "Comparar con la actual") y los tests.
 *
 * - Bloque cambiado desde esa versión: vuelve su contenido de entonces, en el
 *   lugar y con la sangría que tiene ahora.
 * - Bloque quitado desde esa versión: vuelve con sus hijos que también se
 *   quitaron, después del bloque que lo precedía en la versión (o arriba de
 *   todo), sin quedarse con los hijos de ese bloque.
 */
import type { DocsBlock } from './docs-types';
import { blockIndent, subtreeEnd } from './docs-blocks';
import { stripSyncedChildren } from './docs-synced-refs';

/** Bloques con estructura o contenido compartido: se restauran con la página entera. */
const NOT_ALONE = new Set<DocsBlock['type']>(['synced', 'columns', 'column']);

/** Ids de la versión que se pueden traer solos (fuera de los sincronizados y columnas). */
export function restorableIds(version: DocsBlock[]): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < version.length; i++) {
    const b = version[i];
    if (b.type === 'synced') {
      // Los hijos de un sincronizado son su contenido compartido.
      i = subtreeEnd(version, i);
      continue;
    }
    if (!NOT_ALONE.has(b.type)) out.add(b.id);
  }
  return out;
}

/**
 * Página actual con el bloque `blockId` como estaba en `version`.
 * null si no se puede (el bloque no está en la versión, es de los que no van
 * solos, o es igual al actual).
 */
export function restoreBlock(current: DocsBlock[], version: DocsBlock[], blockId: string): DocsBlock[] | null {
  if (!restorableIds(version).has(blockId)) return null;
  const vi = version.findIndex((b) => b.id === blockId);
  const old = version[vi];
  const ci = current.findIndex((b) => b.id === blockId);

  if (ci >= 0) {
    const now = current[ci];
    const next: DocsBlock = { ...old };
    if (blockIndent(now) > 0) next.indent = blockIndent(now);
    else delete next.indent;
    if (JSON.stringify(next) === JSON.stringify(now)) return null;
    const out = current.slice();
    out[ci] = next;
    return out;
  }

  // Quitado: vuelve con los hijos que tampoco están (los que siguen se dejan donde están).
  const have = new Set(current.map((b) => b.id));
  // Un sincronizado adentro vuelve como referencia, igual que al restaurar la página.
  const subtree = stripSyncedChildren(version.slice(vi, subtreeEnd(version, vi) + 1)).filter((b, k) => k === 0 || !have.has(b.id));
  // Dónde: después del bloque más cercano de arriba en la versión que sigue en la página.
  let at = 0;
  for (let k = vi - 1; k >= 0; k--) {
    const p = current.findIndex((b) => b.id === version[k].id);
    if (p >= 0) {
      at = p + 1;
      break;
    }
  }
  const want = blockIndent(old);
  // Los hijos del bloque de arriba (más hondos que el restaurado) siguen siendo suyos.
  while (at < current.length && at > 0 && blockIndent(current[at]) > want) at++;
  // La sangría no puede pasar en más de uno a la del bloque de arriba.
  const max = at > 0 ? blockIndent(current[at - 1]) + 1 : 0;
  const shift = Math.min(want, max) - want;
  const back = subtree.map((b) => {
    const d = Math.max(0, blockIndent(b) + shift);
    const copy: DocsBlock = { ...b };
    if (d > 0) copy.indent = d;
    else delete copy.indent;
    return copy;
  });
  return [...current.slice(0, at), ...back, ...current.slice(at)];
}

/**
 * Después de restaurar un bloque desde el historial: `from` es la página de antes, `to` la que se le
 * pasó al editor y `seen` la que el editor pintó (null hasta verla). Hasta que el editor la pinta se
 * muestra `to`; después, la página en vivo. El aviso "Bloque restaurado" queda mientras la página sea
 * la que se pintó: con ⌘Z o cualquier otra edición se va y la comparación vuelve a ser la actual.
 */
export interface RestoredBlockState {
  from: DocsBlock[];
  to: DocsBlock[];
  seen: DocsBlock[] | null;
}

export function restoredView(
  restored: RestoredBlockState | null,
  live: DocsBlock[] | null,
): { after: DocsBlock[] | null; note: boolean } {
  if (!restored) return { after: live, note: false };
  if (restored.seen === null) return { after: live === null || live === restored.from ? restored.to : live, note: true };
  return { after: live, note: live === restored.seen };
}
