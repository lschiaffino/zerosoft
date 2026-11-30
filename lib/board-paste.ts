/**
 * Board: lo que se pega como elementos de Excalidraw (el JSON que deja en el portapapeles otra pizarra, o uno armado
 * a mano). Antes de insertarlo se sacan los iframes y los embebidos (cargarían otra página, para quien pega y, en el
 * caso de un embebido, para todos los que abren la pizarra) y los links que no sean http(s). Los embebidos que crea
 * la persona desde la herramienta de Excalidraw siguen andando: esto mira solo lo que entra de afuera (lo pegado, lo
 * que se suelta sobre la pizarra y lo que entra a la biblioteca de formas).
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

/**
 * Ítems de la biblioteca de formas (Excalidraw: { id, elements, … }) con sus elementos filtrados como lo pegado. Un
 * ítem que se queda sin elementos se saca; uno que no tiene la forma esperada queda igual (lo valida quien guarda).
 * Devuelve el mismo arreglo si no hay nada que cambiar.
 */
export function sanitizeLibraryItems<T>(items: readonly T[]): readonly T[] {
  let changed = false;
  const out: T[] = [];
  for (const item of items) {
    const elements = (item as unknown as { elements?: unknown } | null)?.elements;
    if (!Array.isArray(elements)) {
      out.push(item);
      continue;
    }
    const clean = sanitizePastedElements(elements);
    if (clean === elements) {
      out.push(item);
      continue;
    }
    changed = true;
    if (clean.length) out.push({ ...(item as object), elements: clean } as T);
  }
  return changed ? out : items;
}

/**
 * Formas arrastradas desde una biblioteca (JSON de Excalidraw: `libraryItems`, o `library` en el formato viejo),
 * filtradas. Si no se puede leer, vuelve vacío: Excalidraw no inserta nada. Vuelve el mismo texto si no hay nada que cambiar.
 */
export function cleanLibraryJson(json: string): string {
  let data: { libraryItems?: unknown; library?: unknown } | null;
  try {
    data = JSON.parse(json) as typeof data;
  } catch {
    return '';
  }
  if (!data || typeof data !== 'object') return '';
  let changed = false;
  const out: Record<string, unknown> = { ...data };
  if (Array.isArray(data.libraryItems)) {
    const clean = sanitizeLibraryItems(data.libraryItems);
    if (clean !== data.libraryItems) {
      changed = true;
      out.libraryItems = clean;
    }
  }
  if (Array.isArray(data.library)) {
    const lists = data.library as unknown[];
    const clean = lists
      .map((els) => (Array.isArray(els) ? sanitizePastedElements(els) : els))
      .filter((els) => !Array.isArray(els) || els.length > 0);
    if (clean.length !== lists.length || clean.some((els, i) => els !== lists[i])) {
      changed = true;
      out.library = clean;
    }
  }
  return changed ? JSON.stringify(out) : json;
}
