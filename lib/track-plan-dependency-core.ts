/**
 * Track: reglas puras de las dependencias entre projects (sin base), para el
 * servidor, la página del project y el roadmap.
 */

/** Un borde: `blocker` bloquea a `blocked`. */
export interface PlanDependencyEdge {
  blocker_id: string;
  blocked_id: string;
}

/**
 * La dependencia no se respeta (como la línea roja de Linear): el project que
 * bloquea termina después de que empieza el bloqueado. Sin fecha de inicio del
 * bloqueado se compara con su fecha objetivo; sin fechas no hay conflicto.
 * Fechas YYYY-MM-DD (se comparan como texto).
 */
export function dependencyConflict(blockerTarget: string | null | undefined, blockedStart: string | null | undefined, blockedTarget?: string | null): boolean {
  if (!blockerTarget) return false;
  const ref = blockedStart || blockedTarget;
  return !!ref && blockerTarget.slice(0, 10) > ref.slice(0, 10);
}

/**
 * ¿Sumar `blocker → blocked` cierra un ciclo? Hay ciclo si desde `blocked`,
 * siguiendo lo que cada project bloquea, se llega a `blocker`.
 */
export function wouldCycle(edges: PlanDependencyEdge[], blockerId: string, blockedId: string): boolean {
  if (blockerId === blockedId) return true;
  const next = new Map<string, string[]>();
  for (const e of edges) next.set(e.blocker_id, [...(next.get(e.blocker_id) ?? []), e.blocked_id]);
  const seen = new Set<string>([blockedId]);
  const stack = [blockedId];
  while (stack.length) {
    const cur = stack.pop() as string;
    for (const n of next.get(cur) ?? []) {
      if (n === blockerId) return true;
      if (!seen.has(n)) {
        seen.add(n);
        stack.push(n);
      }
    }
  }
  return false;
}
