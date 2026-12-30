/**
 * Crew: tarea anterior / siguiente desde la página de una tarea (como J/K en Track y ‹ › en el CRM). La lista guarda en
 * sessionStorage el orden de lo que muestra (con su pestaña, repo y búsqueda) y la tarea camina por esos ids. Solo ids
 * que la persona ya vio en su lista; cada tarea vuelve a pasar por el alcance del servidor al abrirse.
 */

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

export function saveTaskNav(ids: readonly string[]): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({ ids: ids.slice(0, MAX_NAV_IDS) }));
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
