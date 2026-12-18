/**
 * Track: dependencias entre projects (como las "project dependencies" de
 * Linear). Un project bloquea a otro del mismo workspace; la página del
 * project las lista ("Bloqueado por" y "Bloquea") y el roadmap las dibuja
 * como líneas, marcadas cuando las fechas no las respetan
 * (lib/track-plan-dependency-core.ts). Sin ciclos.
 */
import { getDb } from './db';
import { getAccessiblePlan, logEvent, planningClosed, scopeWhere, type WorkspaceScope } from './track-plans';
import { dependencyConflict, wouldCycle, type PlanDependencyEdge } from './track-plan-dependency-core';
import type { PlanDependencyType, PlanStatus } from './track-planning-schema';

export interface PlanDependencyRef {
  id: string;
  name: string;
  icon: string | null;
  status: PlanStatus;
  start_date: string | null;
  target_date: string | null;
  archived_at: string | null;
  /** Las fechas no respetan la dependencia (el que bloquea termina después de que empieza el bloqueado). */
  conflict: boolean;
}

export interface PlanDependencies {
  /** Projects que bloquean a este. */
  blockedBy: PlanDependencyRef[];
  /** Projects que este bloquea. */
  blocking: PlanDependencyRef[];
}

export type PlanDependencyError = 'not_found' | 'self' | 'exists' | 'cycle';

interface DepRow {
  id: string;
  name: string;
  icon: string | null;
  status: PlanStatus;
  start_date: string | null;
  target_date: string | null;
  archived_at: string | null;
}

const COLS = 'p.id, p.name, p.icon, p.status, p.start_date, p.target_date, p.archived_at';

/** Las dependencias de un project (que ya se sabe accesible), con el conflicto de fechas de cada una. */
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
  return {
    blockedBy: blockedBy.map((r) => ({ ...r, conflict: dependencyConflict(r.target_date, plan.start_date, plan.target_date) })),
    blocking: blocking.map((r) => ({ ...r, conflict: dependencyConflict(plan.target_date, r.start_date, r.target_date) })),
  };
}

/** Todas las dependencias del workspace (para el roadmap): las dos puntas en el alcance. */
export async function listScopeDependencies(scope: WorkspaceScope): Promise<PlanDependencyEdge[]> {
  // Un invitado de Track no ve projects (lib/track-plans, planningClosed).
  if (await planningClosed(scope)) return [];
  const a = scopeWhere(scope, 'a');
  const b = scopeWhere(scope, 'b');
  return (await getDb()
    .prepare(
      `SELECT d.blocker_id, d.blocked_id FROM track_plan_dependencies d
       JOIN track_plans a ON a.id = d.blocker_id JOIN track_plans b ON b.id = d.blocked_id
       WHERE ${a.where} AND ${b.where} ORDER BY d.created_at`,
    )
    .all(a.arg, b.arg)) as PlanDependencyEdge[];
}

function edgeOf(planId: string, otherId: string, type: PlanDependencyType): PlanDependencyEdge {
  return type === 'blocked_by' ? { blocker_id: otherId, blocked_id: planId } : { blocker_id: planId, blocked_id: otherId };
}

/** Suma una dependencia entre `planId` y otro project del workspace; queda en el historial de los dos. */
export async function addPlanDependency(
  scope: WorkspaceScope,
  actorId: string,
  planId: string,
  otherId: string,
  type: PlanDependencyType,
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
  const res = await getDb()
    .prepare('INSERT OR IGNORE INTO track_plan_dependencies (blocker_id, blocked_id, created_by, created_at) VALUES (?, ?, ?, ?)')
    .run(edge.blocker_id, edge.blocked_id, actorId, new Date().toISOString());
  if (res.changes === 0) return { ok: false, error: 'exists' };
  await logEvent(plan.id, actorId, 'dependency_added', { type, name: other.name });
  await logEvent(other.id, actorId, 'dependency_added', { type: type === 'blocked_by' ? 'blocking' : 'blocked_by', name: plan.name });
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
