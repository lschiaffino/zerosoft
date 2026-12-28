/**
 * Carpetas de Favoritos en el sidebar de Track, como en Linear: cada persona
 * agrupa sus favoritos en carpetas con nombre, que se pliegan.
 *
 * Todo es puro (lo usan el sidebar y la ruta). El estado es:
 * - `order`: el orden del primer nivel (claves `<tipo>:<id>` de favoritos y
 *   `folder:<id>` de carpetas), lib/track-favorite-order.ts;
 * - `folders`: cada carpeta con su nombre y sus claves en orden.
 *
 * Una clave está en una sola carpeta o en el primer nivel. Las claves que la
 * persona no ve ahora (otro workspace, un favorito sacado) se conservan sin
 * mostrarse, igual que en el orden.
 */
import { applyFavoriteOrder, FAVORITE_KEY_RE, FAVORITE_ORDER_MAX, moveFavorite } from './track-favorite-order';

export const FOLDER_MAX = 30;
export const FOLDER_NAME_MAX = 60;
export const FOLDER_ID_RE = /^[a-z0-9]{6,24}$/;

export interface FavoriteFolder {
  id: string;
  name: string;
  /** Claves de favoritos dentro de la carpeta, en orden. */
  keys: string[];
}

export interface FavoriteState {
  order: string[];
  folders: FavoriteFolder[];
}

export type FavoriteNode = { type: 'item'; key: string } | { type: 'folder'; id: string; name: string; keys: string[] };

export const folderKey = (id: string) => `folder:${id}`;
export const isFolderKey = (key: string) => key.startsWith('folder:');
const folderIdOf = (key: string) => key.slice('folder:'.length);

/** Nombre de carpeta limpio (espacios colapsados, hasta FOLDER_NAME_MAX) o '' si no sirve. */
export function cleanFolderName(name: unknown): string {
  if (typeof name !== 'string') return '';
  return name.replace(/\s+/g, ' ').trim().slice(0, FOLDER_NAME_MAX).trim();
}

/** Id nuevo para una carpeta (minúsculas y dígitos). */
export function newFolderId(): string {
  return `f${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

/**
 * Lo que llega de la base o del pedido, ya válido: ids y nombres correctos,
 * sin carpetas repetidas, una clave en una sola carpeta (gana la primera) y
 * nunca una carpeta dentro de otra.
 */
export function sanitizeFolders(raw: unknown): FavoriteFolder[] {
  if (!Array.isArray(raw)) return [];
  const ids = new Set<string>();
  const used = new Set<string>();
  const out: FavoriteFolder[] = [];
  for (const f of raw) {
    if (out.length >= FOLDER_MAX) break;
    if (!f || typeof f !== 'object') continue;
    const { id, name, keys } = f as Record<string, unknown>;
    if (typeof id !== 'string' || !FOLDER_ID_RE.test(id) || ids.has(id)) continue;
    const clean = cleanFolderName(name);
    if (!clean) continue;
    const inside: string[] = [];
    for (const k of Array.isArray(keys) ? keys : []) {
      if (typeof k !== 'string' || !FAVORITE_KEY_RE.test(k) || isFolderKey(k) || used.has(k)) continue;
      if (inside.length >= FAVORITE_ORDER_MAX) break;
      used.add(k);
      inside.push(k);
    }
    ids.add(id);
    out.push({ id, name: clean, keys: inside });
  }
  return out;
}

/**
 * El árbol de Favoritos que se ve: el primer nivel en el orden guardado (lo
 * nuevo al final) con cada carpeta y sus favoritos visibles adentro. Una
 * carpeta vacía también se ve, como en Linear.
 */
export function layoutFavorites(visible: string[], state: FavoriteState): FavoriteNode[] {
  const seen = new Set(visible);
  const inFolder = new Set(state.folders.flatMap((f) => f.keys));
  const top = applyFavoriteOrder(
    [...visible.filter((k) => !inFolder.has(k)), ...state.folders.map((f) => folderKey(f.id))],
    state.order,
  );
  const byId = new Map(state.folders.map((f) => [f.id, f]));
  return top.map((k): FavoriteNode => {
    if (!isFolderKey(k)) return { type: 'item', key: k };
    const f = byId.get(folderIdOf(k))!;
    return { type: 'folder', id: f.id, name: f.name, keys: f.keys.filter((x) => seen.has(x)) };
  });
}

/** Dónde está una clave: 'top', el id de su carpeta, o null si no se ve. */
function containerOf(nodes: FavoriteNode[], key: string): string | null {
  for (const n of nodes) {
    if (n.type === 'item' && n.key === key) return 'top';
    if (n.type === 'folder') {
      if (folderKey(n.id) === key) return 'top';
      if (n.keys.includes(key)) return n.id;
    }
  }
  return null;
}

const topKeys = (nodes: FavoriteNode[]) => nodes.map((n) => (n.type === 'item' ? n.key : folderKey(n.id)));

/** El orden nuevo del primer nivel, sin perder las claves guardadas que no se ven (van al final). */
function withTop(state: FavoriteState, top: string[], folders: FavoriteFolder[]): FavoriteState {
  const inFolder = new Set(folders.flatMap((f) => f.keys));
  const ids = new Set(folders.map((f) => folderKey(f.id)));
  const rest = state.order.filter((k) => !top.includes(k) && !inFolder.has(k) && (!isFolderKey(k) || ids.has(k)));
  return { order: [...top, ...rest].slice(0, FAVORITE_ORDER_MAX), folders };
}

/** Las claves visibles de la carpeta cambian a `next`; las que no se ven quedan detrás, en su orden. */
function setFolderKeys(folders: FavoriteFolder[], id: string, next: string[], visible: Set<string>): FavoriteFolder[] {
  return folders.map((f) => (f.id === id ? { ...f, keys: [...next, ...f.keys.filter((k) => !visible.has(k) && !next.includes(k))] } : f));
}

const without = (folders: FavoriteFolder[], key: string) => folders.map((f) => (f.keys.includes(key) ? { ...f, keys: f.keys.filter((k) => k !== key) } : f));

/**
 * Soltar `key` sobre `target` (arrastrar):
 * - sobre una carpeta, un favorito entra al final de ella; una carpeta se
 *   reordena en el primer nivel;
 * - sobre un favorito de una carpeta, un favorito entra a esa carpeta en ese
 *   lugar (una carpeta se ubica donde está esa carpeta);
 * - sobre un favorito del primer nivel, toma su lugar (sale de su carpeta si
 *   estaba en una).
 * Sin cambios devuelve el mismo `state`.
 */
export function placeFavorite(visible: string[], state: FavoriteState, key: string, target: string): FavoriteState {
  if (key === target) return state;
  const nodes = layoutFavorites(visible, state);
  const from = containerOf(nodes, key);
  const to = containerOf(nodes, target);
  if (!from || !to) return state;
  const seen = new Set(visible);
  const top = topKeys(nodes);

  if (isFolderKey(key)) {
    // Una carpeta solo vive en el primer nivel: sobre algo de otra carpeta, toma el lugar de esa carpeta.
    const spot = to === 'top' ? target : folderKey(to);
    const next = moveFavorite(top, key, spot);
    return next === top ? state : withTop(state, next, state.folders);
  }

  if (isFolderKey(target)) {
    const id = folderIdOf(target);
    const node = nodes.find((n) => n.type === 'folder' && n.id === id) as Extract<FavoriteNode, { type: 'folder' }>;
    if (from === id && node.keys[node.keys.length - 1] === key) return state;
    const folders = without(state.folders, key);
    const inside = node.keys.filter((k) => k !== key);
    return withTop(state, top.filter((k) => k !== key), setFolderKeys(folders, id, [...inside, key], seen));
  }

  if (to === 'top') {
    if (from === 'top') {
      const next = moveFavorite(top, key, target);
      return next === top ? state : withTop(state, next, state.folders);
    }
    // Sale de la carpeta y queda antes del favorito sobre el que se soltó.
    const next = [...top];
    next.splice(next.indexOf(target), 0, key);
    return withTop(state, next, without(state.folders, key));
  }

  const node = nodes.find((n) => n.type === 'folder' && n.id === to) as Extract<FavoriteNode, { type: 'folder' }>;
  if (from === to) {
    const next = moveFavorite(node.keys, key, target);
    return next === node.keys ? state : { order: state.order, folders: setFolderKeys(state.folders, to, next, seen) };
  }
  const inside = [...node.keys];
  inside.splice(inside.indexOf(target), 0, key);
  return withTop(state, top.filter((k) => k !== key), setFolderKeys(without(state.folders, key), to, inside, seen));
}

/** Alt+↑/↓: cambia de lugar con el de al lado dentro del mismo nivel (el primer nivel o su carpeta). */
export function stepFavorite(visible: string[], state: FavoriteState, key: string, delta: -1 | 1): FavoriteState {
  const nodes = layoutFavorites(visible, state);
  const where = containerOf(nodes, key);
  if (!where) return state;
  const siblings = where === 'top' ? topKeys(nodes) : (nodes.find((n) => n.type === 'folder' && n.id === where) as Extract<FavoriteNode, { type: 'folder' }>).keys;
  const target = siblings[siblings.indexOf(key) + delta];
  if (!target) return state;
  const next = moveFavorite(siblings, key, target);
  if (where === 'top') return withTop(state, next, state.folders);
  return { order: state.order, folders: setFolderKeys(state.folders, where, next, new Set(visible)) };
}

/**
 * Carpeta nueva en el primer nivel: donde está `key` (que entra a ella) o, sin
 * clave, al final. Null si ya hay FOLDER_MAX carpetas o el nombre no sirve.
 */
export function createFolder(visible: string[], state: FavoriteState, id: string, name: string, key?: string): FavoriteState | null {
  const clean = cleanFolderName(name);
  if (!clean || !FOLDER_ID_RE.test(id) || state.folders.length >= FOLDER_MAX || state.folders.some((f) => f.id === id)) return null;
  const nodes = layoutFavorites(visible, state);
  const top = topKeys(nodes);
  const fk = folderKey(id);
  const where = key ? containerOf(nodes, key) : null;
  let next: string[];
  if (key && where && !isFolderKey(key)) {
    // La carpeta queda donde estaba el favorito (o su carpeta, si venía de otra).
    const anchor = where === 'top' ? key : folderKey(where);
    next = top.flatMap((k) => (k === anchor ? (where === 'top' ? [fk] : [k, fk]) : [k]));
  } else next = [...top, fk];
  const folders = [...without(state.folders, key ?? ''), { id, name: clean, keys: key && where && !isFolderKey(key) ? [key] : [] }];
  return withTop(state, next, folders);
}

export function renameFolder(state: FavoriteState, id: string, name: string): FavoriteState {
  const clean = cleanFolderName(name);
  if (!clean) return state;
  return { order: state.order, folders: state.folders.map((f) => (f.id === id ? { ...f, name: clean } : f)) };
}

/** Borrar una carpeta no saca nada de Favoritos: lo que tenía queda en su lugar, en el primer nivel. */
export function deleteFolder(visible: string[], state: FavoriteState, id: string): FavoriteState {
  const nodes = layoutFavorites(visible, state);
  const node = nodes.find((n) => n.type === 'folder' && n.id === id) as Extract<FavoriteNode, { type: 'folder' }> | undefined;
  if (!node) return state;
  const all = state.folders.find((f) => f.id === id)!.keys;
  const top = topKeys(nodes).flatMap((k) => (k === folderKey(id) ? all : [k]));
  return withTop(state, top, state.folders.filter((f) => f.id !== id));
}

/** "Mover a carpeta": al final de `folderId`, o con null fuera de su carpeta (justo debajo de ella). */
export function moveToFolder(visible: string[], state: FavoriteState, key: string, folderId: string | null): FavoriteState {
  if (isFolderKey(key)) return state;
  const nodes = layoutFavorites(visible, state);
  const where = containerOf(nodes, key);
  if (!where) return state;
  if (folderId) {
    if (!state.folders.some((f) => f.id === folderId)) return state;
    return placeFavorite(visible, state, key, folderKey(folderId));
  }
  if (where === 'top') return state;
  const top = topKeys(nodes);
  const next = [...top];
  next.splice(next.indexOf(folderKey(where)) + 1, 0, key);
  return withTop(state, next, without(state.folders, key));
}
