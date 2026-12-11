/**
 * Track — labels de project por team (como Linear): lógica pura, la usan el
 * servidor (lib/track-plans.ts) y el cliente (el selector de labels del
 * project).
 *
 * Los labels viven en track_labels: project_id null = del workspace; con
 * project_id, de ese team. En un project se ofrecen los del workspace y los
 * del team líder; sin team líder, solo los del workspace.
 */

interface LabelScope {
  project_id?: string | null;
}

/** Teams cuyos labels valen para un project: el team líder (si tiene). */
export function planLabelTeams(leadTeamId: string | null | undefined): string[] {
  return leadTeamId ? [leadTeamId] : [];
}

/** ¿El label se puede poner en un project con estos teams (planLabelTeams)? */
export function planLabelApplies(label: LabelScope, teamIds: readonly string[]): boolean {
  return !label.project_id || teamIds.includes(label.project_id);
}

/**
 * Labels para el selector de un project: los que valen y, para no perder
 * nada al tildar otro, los que el project ya tiene aunque ya no valgan.
 */
export function planLabelOptions<T extends LabelScope & { id: string }>(
  all: readonly T[],
  leadTeamId: string | null | undefined,
  currentIds: readonly string[] = [],
): T[] {
  const teams = planLabelTeams(leadTeamId);
  return all.filter((l) => planLabelApplies(l, teams) || currentIds.includes(l.id));
}
