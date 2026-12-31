import { parsePatch } from './types';
import { fileSig } from './diff-viewed';

/**
 * Crew › Cambios › "Última ronda", como el "Last turn" de Codex o el de la vista de cambios de Cursor: de todo lo que
 * cambió la tarea, solo los archivos que tocó la última ronda. El servidor guarda el patch de antes de esa ronda junto
 * al de ahora (crew_task_results.prev_patch, en la misma escritura de siempre al terminar la ronda) y acá se comparan
 * archivo por archivo con la misma firma que usa "Cambió desde que lo viste" (lib/crew/diff-viewed).
 */

export interface LastRound {
  /** La ronda que dejó el patch de ahora (1 = el primer seguimiento). */
  round: number;
  /** Archivos del diff de ahora que la ronda agregó o cambió, en el orden del diff. */
  changed: string[];
  /** Archivos que estaban en el diff de antes y la ronda dejó como en la rama base. */
  reverted: string[];
}

export interface StoredResult {
  patch: string;
  patch_truncated: number;
  prev_patch: string | null;
  prev_truncated: number | null;
  patch_round: number | null;
}

/**
 * Lo que cambió la última ronda, o null si no se puede saber o no aplica: tarea sin seguimientos, la ronda actual no
 * dejó resultado (el guardado es de una ronda anterior), filas de antes de guardar el patch previo, o un patch cortado
 * (los archivos que no entraron parecerían nuevos o devueltos).
 */
export function lastRound(res: StoredResult | null | undefined, taskRound: number): LastRound | null {
  if (!res || taskRound < 1 || res.patch_round !== taskRound || res.prev_patch === null) return null;
  if (res.patch_truncated === 1 || res.prev_truncated === 1) return null;
  const before = new Map(parsePatch(res.prev_patch).map((f) => [f.path, fileSig(f)]));
  const now = parsePatch(res.patch);
  const changed = now.filter((f) => before.get(f.path) !== fileSig(f)).map((f) => f.path);
  // Un archivo que la ronda renombró sigue en el diff con su ruta nueva: la vieja no cuenta como devuelta.
  const kept = new Set(now.flatMap((f) => [f.path, f.oldPath]));
  const reverted = [...before.keys()].filter((p) => !kept.has(p));
  return { round: taskRound, changed, reverted };
}
