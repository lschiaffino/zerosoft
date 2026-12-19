/**
 * Track: dependencias entre projects (como las "project dependencies" de
 * Linear). Un project bloquea a otro del mismo workspace; la página del
 * project las lista ("Bloqueado por" y "Bloquea") y el roadmap las dibuja
 * como líneas, marcadas cuando las fechas no las respetan
 * (lib/track-plan-dependency-core.ts). Sin ciclos. Como en Linear, cada punta
 * se puede anclar a un milestone de su project (setPlanDependencyAnchors).
 */
import { getDb } from './db';
import { getAccessiblePlan, logEvent, planningClosed, scopeWhere, type WorkspaceScope } from './track-plans';
import { anchoredConflict, wouldCycle, type PlanDependencyEdge } from './track-plan-dependency-core';
import type { PlanDependencyType, PlanStatus } from './track-planning-schema';

/** Un milestone de un project, para elegir y mostrar el ancla. */
export interface PlanDependencyMilestone {
  id: string;
  name: string;
  target_date: string | null;
}

export interface PlanDependencyRef {
  id: string;
  name: string;
  icon: string | null;
  status: PlanStatus;
  start_date: string | null;
  target_date: string | null;
  archived_at: string | null;
  /** Las fechas no respetan la dependencia (el que bloquea termina, o llega a su milestone ancla, después de la otra punta). */
  conflict: boolean;
  /** Milestone del que bloquea donde se ancla la dependencia (null = el final del project). */
  blocker_milestone: PlanDependencyMilestone | null;
  /** Milestone del bloqueado donde se ancla (null = el inicio del project). */
  blocked_milestone: PlanDependencyMilestone | null;
  /** Milestones del otro project, para elegir el ancla. */
  milestones: PlanDependencyMilestone[];
}

export interface PlanDependencies {
  /** Projects que bloquean a este. */
  blockedBy: PlanDependencyRef[];
  /** Projects que este bloquea. */
  blocking: PlanDependencyRef[];
  /** Milestones de este project, para elegir el ancla de su lado. */
  milestones: PlanDependencyMilestone[];
}

export type PlanDependencyError = 'not_found' | 'self' | 'exists' | 'cycle' | 'milestone';

/** Anclas al sumar o cambiar una dependencia: undefined = no se toca, null = el project entero. */
export interface PlanDependencyAnchors {
  blockerMilestoneId?: string | null;
  blockedMilestoneId?: string | null;
}

interface DepRow {
  id: string;
  name: string;
  icon: string | null;
  status: PlanStatus;
  start_date: string | null;
  target_date: string | null;
  archived_at: string | null;
  blocker_milestone_id: string | null;
  blocked_milestone_id: string | null;
}

const COLS = 'p.id, p.name, p.icon, p.status, p.start_date, p.target_date, p.archived_at, d.blocker_milestone_id, d.blocked_milestone_id';

/** Milestones de varios projects, por project (en el orden de la página del project). */
async function milestonesOf(planIds: string[]): Promise<Map<string, PlanDependencyMilestone[]>> {
  const out = new Map<string, PlanDependencyMilestone[]>(planIds.map((id) => [id, []]));
  if (planIds.length === 0) return out;
  const rows = (await getDb()
    .prepare(
      `SELECT id, plan_id, name, target_date FROM track_plan_milestones WHERE plan_id IN (${planIds.map(() => '?').join(', ')})
       ORDER BY position ASC, target_date IS NULL, target_date ASC, created_at ASC`,
    )
    .all(...planIds)) as Array<PlanDependencyMilestone & { plan_id: string }>;
  for (const r of rows) out.get(r.plan_id)?.push({ id: r.id, name: r.name, target_date: r.target_date });
  return out;
}

type Dated = { start_date: string | null; target_date: string | null; milestones: PlanDependencyMilestone[] };

/** Las dependencias de un project (que ya se sabe accesible), con sus anclas y el conflicto de fechas de cada una. */
export async function listPlanDependencies(plan: { id: string; start_date: string | null; target_date: string | null }, scope: WorkspaceScope): Promise<PlanDependencies> {
  const db = getDb();
  const s = scopeWhere(scope, 'p');
  const [blockedBy, blocking] = await Promise.all([
    db
      .prepare(`SELECT ${COLS} FROM track_plan_dependencies d JOIN track_plans p ON p.id = d.blocker_id WHERE d.blocked_id = ? AND ${s.where} ORDER BY p.name COLLATE NOCASE`)
      .all(plan.id, s.arg) as Promise<DepRow[]>,
    db
      .prepare(`SELECT ${COLS} FROM track_plan_dependencies d JOIN track_plans p ON p.id = d.blocked_id WHERE d.blocker_id = ? AND ${s.where} ORDER BY p.name COLLATE NOCASE`)
      .all(plan.id, s.arg) as Promise<DepRow[]>,
  ]);
  const ms = await milestonesOf([...new Set([plan.id, ...blockedBy.map((r) => r.id), ...blocking.map((r) => r.id)])]);
  const own: Dated = { start_date: plan.start_date, target_date: plan.target_date, milestones: ms.get(plan.id) ?? [] };
  const ref = (r: DepRow, blocker: Dated, blocked: Dated): PlanDependencyRef => {
    const { blocker_milestone_id, blocked_milestone_id, ...rest } = r;
    // Un ancla que ya no es de su project (no debería pasar) cuenta como el project entero.
    const bm = blocker.milestones.find((m) => m.id === blocker_milestone_id) ?? null;
    const dm = blocked.milestones.find((m) => m.id === blocked_milestone_id) ?? null;
    return {
      ...rest,
      conflict: anchoredConflict({ blocker_milestone_id: bm?.id, blocked_milestone_id: dm?.id }, blocker, blocked),
      blocker_milestone: bm,
      blocked_milestone: dm,
      milestones: ms.get(r.id) ?? [],
    };
  };
  const other = (r: DepRow): Dated => ({ start_date: r.start_date, target_date: r.target_date, milestones: ms.get(r.id) ?? [] });
  return {
    blockedBy: blockedBy.map((r) => ref(r, other(r), own)),
    blocking: blocking.map((r) => ref(r, own, other(r))),
    milestones: own.milestones,
  };
}

/** Todas las dependencias del workspace (para el roadmap): las dos puntas en el alcance, con sus anclas. */
export async function listScopeDependencies(scope: WorkspaceScope): Promise<PlanDependencyEdge[]> {
  // Un invitado de Track no ve projects (lib/track-plans, planningClosed).
  if (await planningClosed(scope)) return [];
  const a = scopeWhere(scope, 'a');
  const b = scopeWhere(scope, 'b');
  return (await getDb()
    .prepare(
      `SELECT d.blocker_id, d.blocked_id, d.blocker_milestone_id, d.blocked_milestone_id FROM track_plan_dependencies d
       JOIN track_plans a ON a.id = d.blocker_id JOIN track_plans b ON b.id = d.blocked_id
       WHERE ${a.where} AND ${b.where} ORDER BY d.created_at`,
    )
    .all(a.arg, b.arg)) as PlanDependencyEdge[];
}

/** ¿El milestone es de ese project? (null o ausente = el project entero, siempre vale). */
async function milestoneOfPlan(milestoneId: string | null | undefined, planId: string): Promise<boolean> {
  if (!milestoneId) return true;
  return !!(await getDb().prepare('SELECT 1 FROM track_plan_milestones WHERE id = ? AND plan_id = ?').get(milestoneId, planId));
}

function edgeOf(planId: string, otherId: string, type: PlanDependencyType): PlanDependencyEdge {
  return type === 'blocked_by' ? { blocker_id: otherId, blocked_id: planId } : { blocker_id: planId, blocked_id: otherId };
}

/** Suma una dependencia entre `planId` y otro project del workspace (anclada o no); queda en el historial de los dos. */
export async function addPlanDependency(
  scope: WorkspaceScope,
  actorId: string,
  planId: string,
  otherId: string,
  type: PlanDependencyType,
  anchors: PlanDependencyAnchors = {},
): Promise<{ ok: true } | { ok: false; error: PlanDependencyError }> {
  if (planId === otherId) return { ok: false, error: 'self' };
  const [plan, other] = await Promise.all([getAccessiblePlan(planId, scope), getAccessiblePlan(otherId, scope)]);
  if (!plan || !other) return { ok: false, error: 'not_found' };
  const edge = edgeOf(planId, otherId, type);
  const edges = await listScopeDependencies(scope);
  if (edges.some((e) => (e.blocker_id === planId && e.blocked_id === otherId) || (e.blocker_id === otherId && e.blocked_id === planId))) {
    return { ok: false, error: 'exists' };
  }
  if (wouldCycle(edges, edge.blocker_id, edge.blocked_id)) return { ok: false, error: 'cycle' };
  if (!(await milestoneOfPlan(anchors.blockerMilestoneId, edge.blocker_id)) || !(await milestoneOfPlan(anchors.blockedMilestoneId, edge.blocked_id))) {
    return { ok: false, error: 'milestone' };
  }
  const res = await getDb()
    .prepare(
      'INSERT OR IGNORE INTO track_plan_dependencies (blocker_id, blocked_id, created_by, created_at, blocker_milestone_id, blocked_milestone_id) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(edge.blocker_id, edge.blocked_id, actorId, new Date().toISOString(), anchors.blockerMilestoneId ?? null, anchors.blockedMilestoneId ?? null);
  if (res.changes === 0) return { ok: false, error: 'exists' };
  await logEvent(plan.id, actorId, 'dependency_added', { type, name: other.name });
  await logEvent(other.id, actorId, 'dependency_added', { type: type === 'blocked_by' ? 'blocking' : 'blocked_by', name: plan.name });
  return { ok: true };
}

/**
 * Ancla una dependencia que ya existe a un milestone de cada punta (o la
 * devuelve al project entero con null), como en Linear: del que bloquea, un
 * milestone suyo en lugar de su final; del bloqueado, uno suyo en lugar de su
 * inicio. Cada milestone tiene que ser de su project.
 */
export async function setPlanDependencyAnchors(
  scope: WorkspaceScope,
  planId: string,
  otherId: string,
  type: PlanDependencyType,
  anchors: PlanDependencyAnchors,
): Promise<{ ok: true } | { ok: false; error: PlanDependencyError }> {
  const [plan, other] = await Promise.all([getAccessiblePlan(planId, scope), getAccessiblePlan(otherId, scope)]);
  if (!plan || !other) return { ok: false, error: 'not_found' };
  const edge = edgeOf(planId, otherId, type);
  const db = getDb();
  if (!(await db.prepare('SELECT 1 FROM track_plan_dependencies WHERE blocker_id = ? AND blocked_id = ?').get(edge.blocker_id, edge.blocked_id))) {
    return { ok: false, error: 'not_found' };
  }
  if (!(await milestoneOfPlan(anchors.blockerMilestoneId, edge.blocker_id)) || !(await milestoneOfPlan(anchors.blockedMilestoneId, edge.blocked_id))) {
    return { ok: false, error: 'milestone' };
  }
  const sets: string[] = [];
  const args: Array<string | null> = [];
  if (anchors.blockerMilestoneId !== undefined) {
    sets.push('blocker_milestone_id = ?');
    args.push(anchors.blockerMilestoneId);
  }
  if (anchors.blockedMilestoneId !== undefined) {
    sets.push('blocked_milestone_id = ?');
    args.push(anchors.blockedMilestoneId);
  }
  if (sets.length) {
    await db.prepare(`UPDATE track_plan_dependencies SET ${sets.join(', ')} WHERE blocker_id = ? AND blocked_id = ?`).run(...args, edge.blocker_id, edge.blocked_id);
  }
  return { ok: true };
}

/** Quita la dependencia (si estaba); queda en el historial de los dos. */
export async function removePlanDependency(scope: WorkspaceScope, actorId: string, planId: string, otherId: string, type: PlanDependencyType): Promise<boolean> {
  const [plan, other] = await Promise.all([getAccessiblePlan(planId, scope), getAccessiblePlan(otherId, scope)]);
  if (!plan || !other) return false;
  const edge = edgeOf(planId, otherId, type);
  const res = await getDb().prepare('DELETE FROM track_plan_dependencies WHERE blocker_id = ? AND blocked_id = ?').run(edge.blocker_id, edge.blocked_id);
  if (res.changes > 0) {
    await logEvent(plan.id, actorId, 'dependency_removed', { type, name: other.name });
    await logEvent(other.id, actorId, 'dependency_removed', { type: type === 'blocked_by' ? 'blocking' : 'blocked_by', name: plan.name });
  }
  return true;
}
