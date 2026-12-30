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
}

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
        if (id.length > 0 && id.length <= 80 && isIso(at)) seen[id] = at;
      }
    }
    return { since: o.since, seen: capSeen(seen) };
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
  const done = Date.parse(task.finishedAt);
  if (Number.isNaN(done) || done <= Date.parse(state.since)) return false;
  const seen = state.seen[task.id];
  return !seen || Date.parse(seen) < done;
}

/** Marca como vistas (con su finishedAt actual) las tareas dadas. Devuelve el mismo objeto si no cambia nada. */
export function markSeen(state: SeenState, tasks: readonly SeenTask[]): SeenState {
  let seen: Record<string, string> | null = null;
  for (const x of tasks) {
    if (!x.finishedAt || isActive(x.status) || state.seen[x.id] === x.finishedAt) continue;
    seen ??= { ...state.seen };
    seen[x.id] = x.finishedAt;
  }
  return seen ? { since: state.since, seen: capSeen(seen) } : state;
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

/** La página de una tarea terminada la marca como vista (también si termina mientras la mirás). */
export function markTaskSeen(task: SeenTask): void {
  const cur = readOrStartSeen();
  const next = markSeen(cur, [task]);
  if (next !== cur) writeSeen(next);
}
