import type { DiffFile } from './types';

/**
 * "Visto" por archivo en la pestaña Cambios, como el de los PR de GitHub. Vive en el navegador de quien revisa (nada en
 * la base): ruta → firma del diff de ese archivo. No va atado a la ronda: después de un seguimiento, los archivos que el
 * agente no tocó siguen vistos (y plegados) y los que volvió a cambiar vuelven abiertos, con "Cambió desde que lo viste".
 */
export type ViewedMap = Record<string, string>;
export type ViewedState = 'viewed' | 'changed' | 'unviewed';

/** Tope de rutas guardadas por tarea: un diff enorme no llena el almacenamiento. */
const MAX_PATHS = 500;

export const viewedKey = (scope: 'task' | 'ws', id: string) => `crew-viewed:${scope}:${id}`;

/** Firma corta del diff de un archivo (FNV-1a de 32 bits sobre estado, tipo y texto de cada línea, sin los números). */
export function fileSig(f: Pick<DiffFile, 'status' | 'oldPath' | 'binary' | 'lines' | 'additions' | 'deletions'>): string {
  let h = 0x811c9dc5;
  const feed = (s: string) => {
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  };
  feed(`${f.status}\u0000${f.oldPath}\u0000${f.binary ? 1 : 0}\u0000${f.additions}\u0000${f.deletions}\u0000`);
  for (const l of f.lines) {
    // Las cabeceras de bloque llevan números que se corren si cambia otra parte del archivo: no cuentan.
    if (l.kind === 'hunk') continue;
    feed(`${l.kind}\u0001${l.text}\u0002`);
  }
  return h.toString(36);
}

/** Lee lo guardado. Cualquier cosa rara (JSON roto, tipos que no son) se descarta en vez de romper el diff. */
export function parseViewed(raw: string | null): ViewedMap {
  if (!raw) return {};
  try {
    const o = JSON.parse(raw) as unknown;
    if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
    const out: ViewedMap = {};
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
      if (k && typeof v === 'string' && v.length <= 16) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export function viewedState(map: ViewedMap, path: string, sig: string): ViewedState {
  const saved = map[path];
  if (saved === undefined) return 'unviewed';
  return saved === sig ? 'viewed' : 'changed';
}

/**
 * Marca o desmarca un archivo. Se quedan solo las rutas que siguen en el diff de ahora (con su firma vieja si cambiaron,
 * para seguir mostrando "Cambió desde que lo viste"); las de archivos que ya no están se limpian al marcar otra cosa.
 */
export function setViewed(map: ViewedMap, current: ReadonlyArray<{ path: string; sig: string }>, path: string, sig: string, on: boolean): ViewedMap {
  const out: ViewedMap = {};
  for (const f of current) {
    if (f.path === path) continue;
    if (map[f.path] !== undefined) out[f.path] = map[f.path];
  }
  if (on) out[path] = sig;
  const keys = Object.keys(out);
  if (keys.length > MAX_PATHS) for (const k of keys.slice(0, keys.length - MAX_PATHS)) delete out[k];
  return out;
}
