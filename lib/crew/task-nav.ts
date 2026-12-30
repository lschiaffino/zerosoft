/**
 * Crew: tarea anterior / siguiente desde la página de una tarea (como J/K en Track y ‹ › en el CRM). La lista guarda en
 * sessionStorage el orden de lo que muestra (con su pestaña, repo y búsqueda) y la tarea camina por esos ids. Solo ids
 * que la persona ya vio en su lista; cada tarea vuelve a pasar por el alcance del servidor al abrirse.
 */

import { isNewTask, type SeenState } from './task-seen';

const KEY = 'zs:crew:nav';
/** Tope de ids guardados (la lista trae hasta 200, sobra). */
export const MAX_NAV_IDS = 500;

export function parseTaskNav(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as { ids?: unknown };
    if (!Array.isArray(v.ids)) return [];
    return v.ids.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 80).slice(0, MAX_NAV_IDS);
  } catch {
    return [];
  }
}

/**
 * Las tuyas terminadas de esa lista: id → finishedAt. Con esto la página de una tarea sabe cuáles siguen nuevas (contra
 * `zs:crew:seen`, que cambia al abrirlas) sin pedir nada al servidor. Lo guardado antes de esto no lo trae: sin "siguiente nueva".
 */
export type TaskNavDone = Record<string, string>;

const isIso = (v: unknown): v is string => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v));

export function parseTaskNavDone(raw: string | null): TaskNavDone {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as { ids?: unknown; done?: unknown };
    if (!v.done || typeof v.done !== 'object' || Array.isArray(v.done)) return {};
    const ids = new Set(parseTaskNav(raw));
    const out: TaskNavDone = {};
    for (const [id, at] of Object.entries(v.done as Record<string, unknown>)) if (ids.has(id) && isIso(at)) out[id] = at;
    return out;
  } catch {
    return {};
  }
}

export function saveTaskNav(ids: readonly string[], done: TaskNavDone = {}): void {
  try {
    const kept = ids.slice(0, MAX_NAV_IDS);
    const keptDone: TaskNavDone = {};
    for (const id of kept) if (done[id]) keptDone[id] = done[id];
    window.sessionStorage.setItem(KEY, JSON.stringify({ ids: kept, done: keptDone }));
  } catch {
    // Sin storage (ventana privada, cuota): sin anterior / siguiente.
  }
}

export function readTaskNav(): string[] {
  try {
    return parseTaskNav(window.sessionStorage.getItem(KEY));
  } catch {
    return [];
  }
}

export function readTaskNavDone(): TaskNavDone {
  try {
    return parseTaskNavDone(window.sessionStorage.getItem(KEY));
  } catch {
    return {};
  }
}

/**
 * Las que siguen nuevas para vos, en el orden de la lista empezando después de `current` (y dando la vuelta, como
 * "Next chat needing attention" de Codex). Nunca la actual. Sin `current` en la lista, desde arriba.
 */
export function newTasksAfter(ids: readonly string[], done: TaskNavDone, current: string | null, seen: SeenState | null): string[] {
  if (!seen) return [];
  const at = current ? ids.indexOf(current) : -1;
  const order = at < 0 ? ids : [...ids.slice(at + 1), ...ids.slice(0, at)];
  return order.filter((id) => id !== current && done[id] && isNewTask({ id, mine: true, status: 'done', finishedAt: done[id] }, seen));
}

/** `n` (como el "siguiente no leído" de Codex y cmux): la siguiente nueva. Sin modificadores y nunca mientras se escribe. */
export function newTaskKey(e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'defaultPrevented' | 'isComposing'> & { target: EventTarget | null }): boolean {
  if (e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return false;
  const el = e.target as HTMLElement | null;
  if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName ?? ''))) return false;
  return e.key === 'n' || e.key === 'N';
}

export interface TaskNeighbors {
  prev: string | null;
  next: string | null;
  /** 0-based; -1 si la tarea no está en la lista. */
  index: number;
  total: number;
}

export function taskNeighbors(ids: readonly string[], id: string): TaskNeighbors {
  const index = ids.indexOf(id);
  if (index < 0) return { prev: null, next: null, index: -1, total: ids.length };
  return { prev: index > 0 ? ids[index - 1] : null, next: index < ids.length - 1 ? ids[index + 1] : null, index, total: ids.length };
}

/** `k` anterior y `j` siguiente (como Track, el CRM, Linear y Gmail), sin modificadores y nunca mientras se escribe. */
export function taskNavKey(e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'defaultPrevented' | 'isComposing'> & { target: EventTarget | null }): 'prev' | 'next' | null {
  if (e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return null;
  const el = e.target as HTMLElement | null;
  if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName ?? ''))) return null;
  if (e.key === 'k' || e.key === 'K') return 'prev';
  if (e.key === 'j' || e.key === 'J') return 'next';
  return null;
}
