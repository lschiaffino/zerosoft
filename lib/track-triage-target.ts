/**
 * A qué team lleva G T cuando no hay uno pedido (o no se puede ver): el primero
 * activo con issues esperando, si no el primero con triage prendido y si no el
 * primero activo. Los teams llegan en el orden de la lista (estado y nombre).
 */
export interface TriageTeamCandidate {
  status: string;
  triage_enabled?: number | null;
  triage_count?: number | null;
}

export function pickTriageTeam<T extends TriageTeamCandidate>(teams: T[]): T | null {
  const active = teams.filter((p) => p.status === 'active');
  return (
    active.find((p) => (p.triage_count ?? 0) > 0) ??
    active.find((p) => Boolean(p.triage_enabled)) ??
    active[0] ??
    null
  );
}
