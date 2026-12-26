/**
 * Track: reglas puras de las dependencias entre projects (sin base), para el
 * servidor, la página del project y el roadmap.
 */

/**
 * Un borde: `blocker` bloquea a `blocked`. Como en Linear, cada punta puede
 * anclarse a un milestone de su project: del que bloquea, ese milestone en
 * lugar del final del project; del bloqueado, ese milestone en lugar del
 * inicio. Sin ancla (null o ausente) es el project entero.
 */
export interface PlanDependencyEdge {
  blocker_id: string;
  blocked_id: string;
  blocker_milestone_id?: string | null;
  blocked_milestone_id?: string | null;
}

/** Fechas de un project y de sus milestones, lo que hace falta para ubicar cada punta. */
export interface PlanAnchorDates {
  start_date: string | null;
  target_date: string | null;
  milestones?: Array<{ id: string; target_date: string | null }>;
}

/**
 * La fecha de cada punta de una dependencia: del que bloquea, la de su
 * milestone ancla o su fecha objetivo; del bloqueado, la de su milestone ancla
 * o su inicio (sin inicio, su fecha objetivo). Un ancla que ya no está entre
 * los milestones del project cuenta como el project entero.
 */
export function anchorDates(
  edge: Pick<PlanDependencyEdge, 'blocker_milestone_id' | 'blocked_milestone_id'>,
  blocker: PlanAnchorDates,
  blocked: PlanAnchorDates,
): { blockerDate: string | null; blockedDate: string | null; blockerMilestone: boolean; blockedMilestone: boolean } {
  const bm = edge.blocker_milestone_id ? blocker.milestones?.find((m) => m.id === edge.blocker_milestone_id) : undefined;
  const dm = edge.blocked_milestone_id ? blocked.milestones?.find((m) => m.id === edge.blocked_milestone_id) : undefined;
  return {
    blockerDate: bm ? bm.target_date : blocker.target_date,
    blockedDate: dm ? dm.target_date : blocked.start_date || blocked.target_date,
    blockerMilestone: !!bm,
    blockedMilestone: !!dm,
  };
}

/** Conflicto de fechas con las anclas de la dependencia (ver dependencyConflict). */
export function anchoredConflict(
  edge: Pick<PlanDependencyEdge, 'blocker_milestone_id' | 'blocked_milestone_id'>,
  blocker: PlanAnchorDates,
  blocked: PlanAnchorDates,
): boolean {
  const a = anchorDates(edge, blocker, blocked);
  return dependencyConflict(a.blockerDate, a.blockedDate);
}

/**
 * La dependencia no se respeta (como la línea roja de Linear): el project que
 * bloquea termina después de que empieza el bloqueado (o su milestone ancla
 * llega después de la otra punta, ver anchoredConflict). Sin fecha de inicio del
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
