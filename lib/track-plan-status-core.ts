/**
 * Track — estados de project propios (como Linear): lógica pura, sin base, la
 * usan el servidor (lib/track-plan-statuses.ts) y el cliente.
 *
 * Cada estado pertenece a una de las seis categorías fijas (PLAN_STATUSES:
 * backlog, planned, in_progress, paused, completed, canceled). Todo lo que
 * compara estados (progreso, salud, recordatorios, roadmap, insights, sync
 * con Linear) sigue usando la categoría, que se guarda en track_plans.status;
 * el estado propio va en track_plans.status_id.
 *
 * Alcance, como en Linear: los estados del workspace (project_id null) valen
 * para todos; un team (proyecto de Track) puede tener los suyos y entonces
 * los projects con ese team líder usan solo esos. Un sub-team (con team
 * padre, track_projects.parent_id) sin estados propios usa los del padre más
 * cercano que tenga; si ninguno, los del workspace.
 */
import { PLAN_STATUSES, type PlanStatus } from './track-planning-schema';

export interface PlanStatusDef {
  id: string;
  workspace_id: string;
  /** Team (proyecto de Track) dueño del estado; null = del workspace. */
  project_id: string | null;
  category: PlanStatus;
  /** '' = el nombre de fábrica de la categoría (traducido en la interfaz). */
  name: string;
  /** null = el color de la categoría (sigue el tema claro/oscuro). */
  color: string | null;
  position: number;
  archived_at: string | null;
}

/** Id de los seis estados de fábrica de un workspace: fijo, para sembrar sin duplicar. */
export function builtinPlanStatusId(workspaceId: string, category: PlanStatus): string {
  return `ps_${category}_${workspaceId}`;
}

export function isPlanStatusCategory(v: unknown): v is PlanStatus {
  return typeof v === 'string' && (PLAN_STATUSES as readonly string[]).includes(v);
}

const CATEGORY_ORDER = new Map<string, number>(PLAN_STATUSES.map((c, i) => [c, i]));

/** Orden de Linear: por categoría (Backlog → Canceled) y adentro por posición. */
export function sortPlanStatuses<T extends Pick<PlanStatusDef, 'category' | 'position' | 'id'>>(list: T[]): T[] {
  return list
    .slice()
    .sort(
      (a, b) =>
        (CATEGORY_ORDER.get(a.category) ?? 99) - (CATEGORY_ORDER.get(b.category) ?? 99) || a.position - b.position || a.id.localeCompare(b.id),
    );
}

/** Team padre de cada team que tiene uno (id → id del padre). */
export type TeamParents = Readonly<Record<string, string | null | undefined>>;

/** El team y sus padres, del más cercano al más lejano. Corta si un dato viejo arma un ciclo. */
export function teamChain(teamId: string | null | undefined, parents: TeamParents = {}): string[] {
  const chain: string[] = [];
  let cur = teamId ?? null;
  while (cur && !chain.includes(cur) && chain.length < 50) {
    chain.push(cur);
    cur = parents[cur] ?? null;
  }
  return chain;
}

/** ¿Poner `parentId` como padre de `teamId` armaría un ciclo (él mismo o uno de sus sub-teams)? */
export function wouldCycle(teamId: string, parentId: string, parents: TeamParents = {}): boolean {
  return teamChain(parentId, parents).includes(teamId);
}

/**
 * De dónde salen los estados de un team: él mismo si tiene propios; si no, el
 * padre más cercano que tenga; si ninguno (o sin team), null = el workspace.
 */
export function planStatusSource(all: PlanStatusDef[], teamId: string | null | undefined, parents: TeamParents = {}): string | null {
  return teamChain(teamId, parents).find((id) => teamHasOwnStatuses(all, id)) ?? null;
}

/** ¿El team (proyecto de Track) maneja sus propios estados? */
export function teamHasOwnStatuses(all: PlanStatusDef[], projectId: string | null | undefined): boolean {
  return !!projectId && all.some((s) => s.project_id === projectId && !s.archived_at);
}

/**
 * Estados que puede usar un project: los de su team líder si ese team tiene
 * propios; si no, los del padre más cercano que tenga; si no (o sin team
 * líder), los del workspace. Sin archivados.
 */
export function availablePlanStatuses(all: PlanStatusDef[], leadTeamId: string | null | undefined, parents: TeamParents = {}): PlanStatusDef[] {
  const source = planStatusSource(all, leadTeamId, parents);
  return sortPlanStatuses(all.filter((s) => !s.archived_at && s.project_id === source));
}

/** El primer estado (por posición) de una categoría entre los disponibles. */
export function firstInCategory(available: PlanStatusDef[], category: PlanStatus): PlanStatusDef | null {
  return sortPlanStatuses(available.filter((s) => s.category === category))[0] ?? null;
}

/**
 * A qué estado pasa un project cuando el que tiene ya no está disponible
 * (cambió el team líder, se archivó el estado, el team dejó de tener propios).
 * Como Linear: lo mantiene si sigue; si no, uno con el mismo nombre y
 * categoría; si no, el primero de la misma categoría.
 */
export function remapPlanStatus(
  current: Pick<PlanStatusDef, 'id' | 'name' | 'category'> | null | undefined,
  category: PlanStatus,
  available: PlanStatusDef[],
): PlanStatusDef | null {
  if (current) {
    const same = available.find((s) => s.id === current.id);
    if (same) return same;
    const name = current.name.trim().toLowerCase();
    const byName = available.find((s) => s.category === current.category && s.name.trim().toLowerCase() === name);
    if (byName) return byName;
  }
  return firstInCategory(available, current?.category ?? category);
}

/**
 * El estado que se muestra de un project: el suyo (status_id) si existe y le
 * corresponde, y si no el que resulta de remapear. Si no hay ninguno (datos
 * viejos sin sembrar), null: la interfaz cae a la categoría.
 */
export function resolvePlanStatus(
  all: PlanStatusDef[],
  plan: { status: PlanStatus; status_id?: string | null; lead_team_id?: string | null },
  parents: TeamParents = {},
): PlanStatusDef | null {
  const available = availablePlanStatuses(all, plan.lead_team_id, parents);
  const current = plan.status_id ? all.find((s) => s.id === plan.status_id) : undefined;
  if (current && current.category === plan.status && available.some((s) => s.id === current.id)) return current;
  return remapPlanStatus(current && current.category === plan.status ? current : null, plan.status, available);
}

/**
 * ¿Se puede archivar el estado? Cada categoría necesita al menos uno activo en
 * el mismo alcance (workspace o team), para que ningún project quede sin dónde ir.
 */
export function canArchivePlanStatus(all: PlanStatusDef[], id: string): boolean {
  const s = all.find((x) => x.id === id);
  if (!s || s.archived_at) return false;
  return all.some((x) => x.id !== id && !x.archived_at && x.project_id === s.project_id && x.category === s.category);
}

/** Nombre visible: el propio o, si está vacío, el de fábrica de la categoría. */
export function planStatusName(s: Pick<PlanStatusDef, 'name' | 'category'> | null | undefined, categoryLabel: (c: PlanStatus) => string, fallback: PlanStatus): string {
  if (s?.name.trim()) return s.name.trim();
  return categoryLabel(s?.category ?? fallback);
}
