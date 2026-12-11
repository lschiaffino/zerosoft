/**
 * Track — estados de project propios (como Linear "Project statuses"): crear,
 * renombrar, recolorear, reordenar y archivar estados del workspace o de un
 * team, y remapear los projects cuando el estado que tienen deja de valer.
 * La lógica pura (qué estados aplican a un project, a cuál pasa) está en
 * lib/track-plan-status-core.ts.
 *
 * Alcance: workspace_id = trackWorkspaceId(team_id, owner_id), el mismo de
 * los labels. Un sub-team (track_projects.parent_id) sin estados propios
 * hereda los del padre más cercano que tenga (lib/track-plan-status-core).
 * Los seis de fábrica (ids fijos) se siembran en la migración
 * 20261210_0339 y, para workspaces nuevos, al primer uso (ensurePlanStatuses).
 */
import { getDb } from './db';
import { trackWorkspaceId } from './track-labels';
import { PLAN_STATUSES, type PlanStatus } from './track-planning-schema';
import {
  availablePlanStatuses,
  builtinPlanStatusId,
  canArchivePlanStatus,
  firstInCategory,
  planStatusSource,
  remapPlanStatus,
  sortPlanStatuses,
  wouldCycle,
  type PlanStatusDef,
} from './track-plan-status-core';

export interface PlanStatusScope {
  teamId: string | null;
  ownerId: string;
}

export function planStatusWorkspace(scope: PlanStatusScope): string {
  return trackWorkspaceId(scope.teamId, scope.ownerId);
}

const seeded = new Set<string>();

/** Siembra los seis de fábrica del workspace si faltan (idempotente, ids fijos). */
export async function ensurePlanStatuses(workspaceId: string): Promise<void> {
  if (seeded.has(workspaceId)) return;
  const db = getDb();
  const now = new Date().toISOString();
  for (const cat of PLAN_STATUSES) {
    await db
      .prepare(
        `INSERT OR IGNORE INTO track_plan_statuses (id, workspace_id, project_id, category, name, color, position, created_at)
         VALUES (?, ?, NULL, ?, '', NULL, 0, ?)`,
      )
      .run(builtinPlanStatusId(workspaceId, cat), workspaceId, cat, now);
  }
  seeded.add(workspaceId);
}

/** Estados del workspace (los del workspace y los de cada team), ordenados como Linear. */
export async function listPlanStatuses(workspaceId: string, opts: { includeArchived?: boolean } = {}): Promise<PlanStatusDef[]> {
  await ensurePlanStatuses(workspaceId);
  const rows = (await getDb()
    .prepare(
      `SELECT id, workspace_id, project_id, category, name, color, position, archived_at FROM track_plan_statuses
       WHERE workspace_id = ?${opts.includeArchived ? '' : ' AND archived_at IS NULL'}`,
    )
    .all(workspaceId)) as PlanStatusDef[];
  return sortPlanStatuses(rows.map((r) => ({ ...r, position: Number(r.position) })));
}

/** Team padre de cada team del workspace que tiene uno (sub-teams, como Linear). */
export async function teamParents(workspaceId: string): Promise<Record<string, string>> {
  const rows = (await getDb()
    .prepare('SELECT id, parent_id FROM track_projects WHERE COALESCE(team_id, owner_id) = ? AND parent_id IS NOT NULL')
    .all(workspaceId)) as Array<{ id: string; parent_id: string }>;
  return Object.fromEntries(rows.map((r) => [r.id, r.parent_id]));
}

/** ¿El team (proyecto de Track) es de este workspace? */
async function teamInWorkspace(scope: PlanStatusScope, projectId: string): Promise<boolean> {
  const row = scope.teamId
    ? await getDb().prepare('SELECT id FROM track_projects WHERE id = ? AND team_id = ?').get(projectId, scope.teamId)
    : await getDb().prepare('SELECT id FROM track_projects WHERE id = ? AND team_id IS NULL AND owner_id = ?').get(projectId, scope.ownerId);
  return !!row;
}

export type PlanStatusError = 'not_found' | 'invalid_team' | 'last_in_category' | 'team_inherits' | 'invalid_parent';

export async function getPlanStatusIn(workspaceId: string, id: string): Promise<PlanStatusDef | undefined> {
  return (await listPlanStatuses(workspaceId, { includeArchived: true })).find((s) => s.id === id);
}

export async function createPlanStatus(
  scope: PlanStatusScope,
  input: { category: PlanStatus; name: string; color?: string | null; teamId?: string | null },
): Promise<{ ok: true; status: PlanStatusDef } | { ok: false; error: PlanStatusError }> {
  const ws = planStatusWorkspace(scope);
  const all = await listPlanStatuses(ws);
  const projectId = input.teamId ?? null;
  if (projectId) {
    if (!(await teamInWorkspace(scope, projectId))) return { ok: false, error: 'invalid_team' };
    // Un team que hereda los del workspace primero pasa a tener propios (copia).
    if (!all.some((s) => s.project_id === projectId)) return { ok: false, error: 'team_inherits' };
  }
  const max = all.filter((s) => s.project_id === projectId && s.category === input.category).reduce((m, s) => Math.max(m, s.position), -1);
  const id = crypto.randomUUID();
  await getDb()
    .prepare(
      `INSERT INTO track_plan_statuses (id, workspace_id, project_id, category, name, color, position, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, ws, projectId, input.category, input.name.trim(), input.color ?? null, max + 1, new Date().toISOString());
  return { ok: true, status: (await getPlanStatusIn(ws, id)) as PlanStatusDef };
}

/** Renombrar ('' vuelve al nombre de fábrica) y color (null vuelve al de la categoría). */
export async function updatePlanStatus(
  workspaceId: string,
  id: string,
  patch: { name?: string; color?: string | null },
): Promise<PlanStatusDef | undefined> {
  const fields: string[] = [];
  const args: Array<string | null> = [];
  if (patch.name !== undefined) {
    fields.push('name = ?');
    args.push(patch.name.trim());
  }
  if (patch.color !== undefined) {
    fields.push('color = ?');
    args.push(patch.color);
  }
  if (fields.length) {
    await getDb()
      .prepare(`UPDATE track_plan_statuses SET ${fields.join(', ')} WHERE id = ? AND workspace_id = ?`)
      .run(...args, id, workspaceId);
  }
  return getPlanStatusIn(workspaceId, id);
}

/**
 * Nuevo orden dentro de un alcance (workspace o team): la posición sale del
 * índice en `ids`. Los ids de otro alcance o que no existen se ignoran; las
 * categorías mandan igual (el orden es adentro de cada una).
 */
export async function reorderPlanStatuses(workspaceId: string, teamId: string | null, ids: string[]): Promise<PlanStatusDef[]> {
  const all = await listPlanStatuses(workspaceId);
  const mine = new Set(all.filter((s) => s.project_id === teamId).map((s) => s.id));
  const db = getDb();
  let i = 0;
  for (const id of ids) {
    if (!mine.has(id)) continue;
    await db.prepare('UPDATE track_plan_statuses SET position = ? WHERE id = ? AND workspace_id = ?').run(i++, id, workspaceId);
  }
  return listPlanStatuses(workspaceId);
}

/**
 * Pasa los projects del workspace cuyo estado ya no les corresponde al que
 * resulta de remapear (mismo nombre y categoría o el primero de la categoría).
 * `onlyPlanIds` acota a unos projects. Devuelve cuántos cambió.
 */
export async function remapPlans(workspaceId: string, onlyPlanIds?: string[]): Promise<number> {
  const db = getDb();
  const all = await listPlanStatuses(workspaceId, { includeArchived: true });
  const parents = await teamParents(workspaceId);
  const active = all.filter((s) => !s.archived_at);
  const plans = (await db
    .prepare('SELECT id, status, status_id, lead_team_id FROM track_plans WHERE COALESCE(team_id, owner_id) = ?')
    .all(workspaceId)) as Array<{ id: string; status: PlanStatus; status_id: string | null; lead_team_id: string | null }>;
  const only = onlyPlanIds ? new Set(onlyPlanIds) : null;
  let changed = 0;
  for (const p of plans) {
    if (only && !only.has(p.id)) continue;
    const available = availablePlanStatuses(active, p.lead_team_id, parents);
    if (p.status_id && available.some((s) => s.id === p.status_id)) continue;
    const current = p.status_id ? all.find((s) => s.id === p.status_id) : undefined;
    const next = remapPlanStatus(current && current.category === p.status ? current : null, p.status, available);
    if (!next || next.id === p.status_id) continue;
    await db.prepare('UPDATE track_plans SET status_id = ? WHERE id = ?').run(next.id, p.id);
    changed++;
  }
  return changed;
}

/** Archiva el estado (sale de los selectores) y pasa sus projects a otro de la misma categoría. */
export async function archivePlanStatus(workspaceId: string, id: string): Promise<{ ok: true; moved: number } | { ok: false; error: PlanStatusError }> {
  const all = await listPlanStatuses(workspaceId);
  if (!all.some((s) => s.id === id)) return { ok: false, error: 'not_found' };
  if (!canArchivePlanStatus(all, id)) return { ok: false, error: 'last_in_category' };
  await getDb().prepare('UPDATE track_plan_statuses SET archived_at = ? WHERE id = ? AND workspace_id = ?').run(new Date().toISOString(), id, workspaceId);
  const affected = (await getDb().prepare('SELECT id FROM track_plans WHERE status_id = ?').all(id)) as Array<{ id: string }>;
  return { ok: true, moved: affected.length ? await remapPlans(workspaceId, affected.map((a) => a.id)) : 0 };
}

/**
 * Un team pasa a tener sus propios estados (copia los que heredaba: los del
 * padre más cercano con propios o los del workspace, como punto de partida) o
 * vuelve a heredar (se borran los suyos). En los dos casos los projects que
 * lidera, y los de sus sub-teams que heredan de él, se remapean por nombre y
 * categoría.
 */
export async function setTeamOwnStatuses(
  scope: PlanStatusScope,
  teamId: string,
  own: boolean,
): Promise<{ ok: true; statuses: PlanStatusDef[] } | { ok: false; error: PlanStatusError }> {
  if (!(await teamInWorkspace(scope, teamId))) return { ok: false, error: 'invalid_team' };
  const ws = planStatusWorkspace(scope);
  const db = getDb();
  const all = await listPlanStatuses(ws, { includeArchived: true });
  const has = all.some((s) => s.project_id === teamId);
  if (own && !has) {
    const now = new Date().toISOString();
    const source = planStatusSource(all, teamId, await teamParents(ws));
    for (const s of all.filter((x) => x.project_id === source && !x.archived_at)) {
      await db
        .prepare(
          `INSERT INTO track_plan_statuses (id, workspace_id, project_id, category, name, color, position, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(crypto.randomUUID(), ws, teamId, s.category, s.name, s.color, s.position, now);
    }
  }
  if (!own && has) {
    // Primero se remapean (con los del team ya fuera) y recién después se borran.
    await db.prepare('UPDATE track_plan_statuses SET archived_at = COALESCE(archived_at, ?) WHERE project_id = ? AND workspace_id = ?').run(new Date().toISOString(), teamId, ws);
    await remapPlans(ws);
    await db.prepare('DELETE FROM track_plan_statuses WHERE project_id = ? AND workspace_id = ?').run(teamId, ws);
  } else {
    // Los del team y los de sus sub-teams que heredan: remapPlans solo toca los que ya no valen.
    await remapPlans(ws);
  }
  return { ok: true, statuses: await listPlanStatuses(ws) };
}

/**
 * Team padre de un team (sub-teams, como Linear): otro team del mismo
 * workspace que no sea él ni uno de sus sub-teams; null lo deja sin padre.
 * Los projects que cambian de estados heredados se remapean.
 */
export async function setTeamParent(scope: PlanStatusScope, teamId: string, parentId: string | null): Promise<{ ok: true } | { ok: false; error: PlanStatusError }> {
  if (!(await teamInWorkspace(scope, teamId))) return { ok: false, error: 'invalid_team' };
  const ws = planStatusWorkspace(scope);
  if (parentId) {
    if (parentId === teamId || !(await teamInWorkspace(scope, parentId))) return { ok: false, error: 'invalid_parent' };
    if (wouldCycle(teamId, parentId, await teamParents(ws))) return { ok: false, error: 'invalid_parent' };
  }
  await getDb().prepare('UPDATE track_projects SET parent_id = ? WHERE id = ?').run(parentId, teamId);
  await remapPlans(ws);
  return { ok: true };
}

/**
 * Qué estado propio le toca a un project al elegir: `statusId` (si está entre
 * los disponibles para su team líder) o, con solo la categoría, el primero de
 * esa categoría (o el que ya tenía si es de esa categoría y sigue valiendo).
 */
export async function pickPlanStatus(
  workspaceId: string,
  input: { statusId?: string | null; category?: PlanStatus; leadTeamId: string | null; currentId?: string | null },
): Promise<PlanStatusDef | null | 'invalid'> {
  const available = availablePlanStatuses(await listPlanStatuses(workspaceId), input.leadTeamId, await teamParents(workspaceId));
  if (input.statusId) return available.find((s) => s.id === input.statusId) ?? 'invalid';
  if (!input.category) return null;
  const keep = input.currentId ? available.find((s) => s.id === input.currentId && s.category === input.category) : undefined;
  return keep ?? firstInCategory(available, input.category);
}

/**
 * Estado propio para un nombre que viene de afuera (import de Linear): el de
 * fábrica si el nombre es el de la categoría, uno del workspace con ese nombre
 * y categoría, o uno nuevo.
 */
export async function planStatusForName(scope: PlanStatusScope, category: PlanStatus, name: string, builtinNames: string[]): Promise<string | null> {
  const ws = planStatusWorkspace(scope);
  const clean = name.trim().slice(0, 60);
  const all = (await listPlanStatuses(ws)).filter((s) => s.project_id === null);
  const builtin = all.find((s) => s.id === builtinPlanStatusId(ws, category));
  if (!clean || builtinNames.some((n) => n.toLowerCase() === clean.toLowerCase())) return builtin?.id ?? firstInCategory(all, category)?.id ?? null;
  const same = all.find((s) => s.category === category && s.name.trim().toLowerCase() === clean.toLowerCase());
  if (same) return same.id;
  const res = await createPlanStatus(scope, { category, name: clean });
  return res.ok ? res.status.id : null;
}
