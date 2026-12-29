import { isActive, type TaskDto } from './types';

/**
 * Archivar varias tareas a la vez desde la lista: qué se puede elegir, la selección con Shift (un rango) y los pedidos
 * de a pocos. Cada tarea va por el mismo PATCH que el botón de la fila (dueña, nada mientras corre), así que el
 * servidor revisa el permiso de cada una.
 */

/** Se puede elegir lo que se puede archivar o desarchivar: tareas propias que no están corriendo, o ya archivadas. */
export function selectable(task: Pick<TaskDto, 'mine' | 'archivedAt' | 'status'>): boolean {
  return task.mine && (Boolean(task.archivedAt) || !isActive(task.status));
}

/**
 * Un clic en la casilla de `target`. Con `anchor` (la última casilla tocada, Shift + clic) todo lo que está entre las
 * dos en `order` queda como `target`; sin ancla o si el ancla ya no se ve, solo `target`.
 */
export function pickRange(order: readonly string[], selected: ReadonlySet<string>, target: string, on: boolean, anchor: string | null = null): Set<string> {
  const next = new Set(selected);
  const to = order.indexOf(target);
  const from = anchor ? order.indexOf(anchor) : -1;
  const ids = to >= 0 && from >= 0 ? order.slice(Math.min(from, to), Math.max(from, to) + 1) : [target];
  for (const id of ids) {
    if (on) next.add(id);
    else next.delete(id);
  }
  return next;
}

/** Corre `fn` para cada id, `limit` a la vez, y separa los que salieron bien de los que no (con el primer error). */
export async function runEach<T>(
  ids: readonly string[],
  fn: (id: string) => Promise<{ ok: true; value: T } | { ok: false; error: string }>,
  limit = 4,
): Promise<{ done: Array<{ id: string; value: T }>; failed: string[]; error: string | null }> {
  const done: Array<{ id: string; value: T }> = [];
  const failed: string[] = [];
  let error: string | null = null;
  let next = 0;
  const worker = async () => {
    while (next < ids.length) {
      const id = ids[next++];
      try {
        const r = await fn(id);
        if (r.ok) done.push({ id, value: r.value });
        else {
          failed.push(id);
          error ??= r.error;
        }
      } catch {
        failed.push(id);
        error ??= 'network';
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, ids.length)) }, worker));
  return { done, failed, error };
}
