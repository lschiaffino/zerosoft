import { isActive, type TaskDto } from './types';

/**
 * Crew: "nueva desde que la miraste" en la lista de tareas (como el no leído de Codex). Una tarea tuya que terminó
 * (bien, con error o cancelada) después de la última vez que abriste su página se marca en la lista. Vive en el navegador
 * de quien mira (nada en la base, como "Visto" por archivo): id → el finishedAt que viste. La primera vez se guarda una
 * base (ahora) para que lo terminado antes no se prenda todo junto. Un seguimiento que termina cambia finishedAt y la
 * vuelve a marcar.
 */

const KEY = 'zs:crew:seen';
/** Tope de tareas guardadas: las más viejas se van primero. */
export const MAX_SEEN = 500;

export interface SeenState {
  /** ISO: lo que terminó antes de esto cuenta como visto. */
  since: string;
  /** id de tarea → finishedAt que viste. */
  seen: Record<string, string>;
  /** Las que marcaste como no leídas ("Marcar como no leída"): nuevas aunque hayan terminado antes de la base. */
  unread?: string[];
}

const validId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 80;
const isIso = (v: unknown): v is string => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v));

/** Lee lo guardado. Cualquier cosa rara se descarta (null = no hay base todavía). */
export function parseSeen(raw: string | null): SeenState | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as { since?: unknown; seen?: unknown };
    if (!o || typeof o !== 'object' || !isIso(o.since)) return null;
    const seen: Record<string, string> = {};
    if (o.seen && typeof o.seen === 'object' && !Array.isArray(o.seen)) {
      for (const [id, at] of Object.entries(o.seen as Record<string, unknown>)) {
        if (validId(id) && isIso(at)) seen[id] = at;
      }
    }
    const list = (o as { unread?: unknown }).unread;
    const unread = Array.isArray(list) ? Array.from(new Set(list.filter(validId))).slice(-MAX_SEEN) : [];
    return withUnread({ since: o.since, seen: capSeen(seen) }, unread);
  } catch {
    return null;
  }
}

/** Deja las MAX_SEEN más recientes (por el finishedAt guardado). */
function capSeen(seen: Record<string, string>): Record<string, string> {
  const entries = Object.entries(seen);
  if (entries.length <= MAX_SEEN) return seen;
  entries.sort((a, b) => Date.parse(b[1]) - Date.parse(a[1]));
  return Object.fromEntries(entries.slice(0, MAX_SEEN));
}

type SeenTask = Pick<TaskDto, 'id' | 'status' | 'mine' | 'finishedAt'>;

/** Nueva: tuya, terminada, después de la base y de lo último que viste de ella. Sin base todavía: ninguna. */
export function isNewTask(task: SeenTask, state: SeenState | null): boolean {
  if (!state || !task.mine || isActive(task.status) || !task.finishedAt) return false;
  if (state.unread?.includes(task.id)) return true;
  const done = Date.parse(task.finishedAt);
  if (Number.isNaN(done) || done <= Date.parse(state.since)) return false;
  const seen = state.seen[task.id];
  return !seen || Date.parse(seen) < done;
}

/** Marca como vistas (con su finishedAt actual) las tareas dadas. Devuelve el mismo objeto si no cambia nada. */
export function markSeen(state: SeenState, tasks: readonly SeenTask[]): SeenState {
  let seen: Record<string, string> | null = null;
  const ids = new Set<string>();
  for (const x of tasks) {
    if (!x.finishedAt || isActive(x.status)) continue;
    ids.add(x.id);
    if (state.seen[x.id] === x.finishedAt) continue;
    seen ??= { ...state.seen };
    seen[x.id] = x.finishedAt;
  }
  const unread = state.unread?.filter((id) => !ids.has(id));
  const unreadChanged = unread !== undefined && unread.length !== state.unread?.length;
  if (!seen && !unreadChanged) return state;
  return withUnread({ since: state.since, seen: seen ? capSeen(seen) : state.seen }, unread);
}

/** Con la lista de no leídas solo si tiene algo (lo guardado antes de esto no la trae). */
function withUnread(state: SeenState, unread: string[] | undefined): SeenState {
  return unread?.length ? { ...state, unread } : state;
}

/** "Marcar como no leída": tuyas y terminadas vuelven a salir como nuevas hasta que las abrís. Mismo objeto si no cambia. */
export function markUnread(state: SeenState, tasks: readonly SeenTask[]): SeenState {
  const add = tasks.filter((x) => x.mine && x.finishedAt && !isActive(x.status) && !state.unread?.includes(x.id)).map((x) => x.id);
  if (!add.length) return state;
  const seen = { ...state.seen };
  for (const id of add) delete seen[id];
  return withUnread({ since: state.since, seen }, [...(state.unread ?? []), ...add].slice(-MAX_SEEN));
}

export function readSeen(): SeenState | null {
  try {
    return parseSeen(window.localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

/** Lo guardado, o una base nueva (ahora) si no había: desde acá, lo que termine se marca. */
export function readOrStartSeen(now = new Date()): SeenState {
  const cur = readSeen();
  if (cur) return cur;
  const fresh: SeenState = { since: now.toISOString(), seen: {} };
  writeSeen(fresh);
  return fresh;
}

export function writeSeen(state: SeenState): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Sin storage (ventana privada, cuota): sin marcas.
  }
}

/** Desde la página de la tarea: la deja no leída sobre lo guardado (que otra pestaña pudo cambiar). */
export function markTaskUnread(task: SeenTask): void {
  const cur = readOrStartSeen();
  const next = markUnread(cur, [task]);
  if (next !== cur) writeSeen(next);
}

/** `Shift+U` (como Gmail): marcar como no leída. Nada mientras se escribe ni con otro modificador. */
export function unreadKey(e: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'metaKey' | 'ctrlKey' | 'altKey' | 'defaultPrevented' | 'isComposing'> & { target: EventTarget | null }): boolean {
  if (e.defaultPrevented || e.isComposing || !e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return false;
  const el = e.target as HTMLElement | null;
  if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName ?? ''))) return false;
  return e.key === 'U' || e.key === 'u';
}

/** La página de una tarea terminada la marca como vista (también si termina mientras la mirás). */
export function markTaskSeen(task: SeenTask): void {
  const cur = readOrStartSeen();
  const next = markSeen(cur, [task]);
  if (next !== cur) writeSeen(next);
}
