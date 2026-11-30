/**
 * Board: lo que se pega como elementos de Excalidraw (el JSON que deja en el portapapeles otra pizarra, o uno armado
 * a mano). Antes de insertarlo se sacan los iframes y los embebidos (cargarían otra página, para quien pega y, en el
 * caso de un embebido, para todos los que abren la pizarra) y los links que no sean http(s). Los embebidos que crea
 * la persona desde la herramienta de Excalidraw siguen andando: esto mira solo lo pegado.
 */

import { isBoardFileLink } from './board-canvas-tools';

/** Tipos que no entran pegados. */
const BLOCKED_TYPES = new Set(['iframe', 'embeddable']);

/** Un link de un elemento que se puede abrir: http o https, o el de un archivo de la pizarra (relativo). */
export function isSafeElementLink(link: unknown): link is string {
  if (typeof link !== 'string') return false;
  return /^https?:\/\/[^\s]+$/i.test(link.trim()) || isBoardFileLink(link);
}

/**
 * Los elementos pegados sin iframes ni embebidos, y con `link` solo si es http(s). Devuelve el mismo arreglo si no
 * hay nada que cambiar.
 */
export function sanitizePastedElements<T>(elements: readonly T[]): readonly T[] {
  let changed = false;
  const out: T[] = [];
  for (const el of elements) {
    const e = el as unknown as { type?: unknown; link?: unknown } | null;
    if (!e || typeof e !== 'object') {
      changed = true;
      continue;
    }
    if (typeof e.type === 'string' && BLOCKED_TYPES.has(e.type)) {
      changed = true;
      continue;
    }
    if (e.link !== undefined && e.link !== null && !isSafeElementLink(e.link)) {
      changed = true;
      out.push({ ...(el as object), link: null } as T);
      continue;
    }
    out.push(el);
  }
  return changed ? out : elements;
}
