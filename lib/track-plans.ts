/**
 * Track — plans: los "projects" de Linear (un proyecto de Track equivale a un
 * team de Linear). Un plan tiene lead, miembros, equipos (proyectos de Track),
 * estado, fechas, descripción, milestones propios, issues de cualquiera de
 * sus equipos y updates periódicos con salud (ver lib/track-plan-updates.ts).
 *
 * Alcance: como los proyectos de Track, un plan es del team activo o, sin
 * team, del dueño del workspace (owner_id = SessionUser.id).
 */
import { listOwnerSpacePeople } from './workspace';
import { currentTrackViewer, currentVisibleSql, isGuest } from './track-access';
import { getDb } from './db';
import { emitPlanEvents, type TrackEventsOpt } from './track-flow-events';
import { trackWorkspaceId } from './track-labels';
import type { UserRow } from './db';
import { likeContains } from './track-views';
import { computeProgress, healthState, nextReminderAt, type HealthState, type Progress, type StatusCategory } from './track-planning-core';
import { listPlanStatuses, pickPlanStatus, planStatusWorkspace, remapPlans, teamParents } from './track-plan-statuses';
import { resolvePlanStatus, type PlanStatusDef } from './track-plan-status-core';
import { planLabelApplies, planLabelTeams } from './track-plan-label-core';
import type {
  PlanCreatePayload,
  PlanHealth,
  PlanPriority,
  PlanStatus,
  PlanUpdatePayload,
  UpdateCadence,
} from './track-planning-schema';

export interface WorkspaceScope {
  teamId: string | null;
  /** Id efectivo del workspace (SessionUser.id). */
  ownerId: string;
}

export interface TrackPlanRow {
  id: string;
  team_id: string | null;
  owner_id: string | null;
  name: string;
  icon: string | null;
  color: string;
  summary: string;
  description: string;
  /** Categoría del estado (una de las seis fijas): lo que comparan progreso, salud, roadmap y sync. */
  status: PlanStatus;
  /** Estado propio del project (track_plan_statuses), de la categoría `status`. */
  status_id?: string | null;
  /** Team líder (proyecto de Track, uno de sus teams): define qué estados aplican. */
  lead_team_id?: string | null;
  priority: PlanPriority;
  lead_id: string | null;
  start_date: string | null;
  target_date: string | null;
  update_cadence: UpdateCadence;
  update_day: number;
  next_reminder_at: string | null;
  reminder_claimed_at: string | null;
  created_by: string | null;
  completed_at: string | null;
  /** Archivado (como Linear): fuera de las listas; null si no. */
  archived_at?: string | null;
  created_at: string;
  updated_at: string;
  /** JSON con los resources del project: [{ url, title }]. */
  links?: string;
}

export interface PlanMember {
  id: string;
  name: string | null;
  email: string;
}

export interface PlanTeam {
  id: string;
  name: string;
  icon: string | null;
}

export interface PlanMilestone {
  id: string;
  plan_id: string;
  name: string;
  description: string;
  target_date: string | null;
  position: number;
  total: number;
  done: number;
  percent: number;
}

export interface PlanSummary extends TrackPlanRow {
  lead_name: string | null;
  lead_email: string | null;
  teams: PlanTeam[];
  /** Estado propio resuelto (null solo con datos sin sembrar: la interfaz usa la categoría). */
  status_def: Pick<PlanStatusDef, 'id' | 'name' | 'color' | 'category' | 'project_id'> | null;
  member_ids: string[];
  /** Labels del project (track_plan_labels), como en Linear. */
  labels: Array<{ id: string; name: string; color: string }>;
  initiatives: Array<{ id: string; name: string }>;
  progress: Progress;
  health: HealthState;
  last_update_at: string | null;
  last_update_health: PlanHealth | null;
  milestones: Array<{ id: string; name: string; target_date: string | null; percent: number }>;
}

export interface PlanIssue {
  id: string;
  identifier: string;
  title: string;
  project_id: string;
  project_name: string;
  status_id: string | null;
  status_name: string | null;
  status_color: string | null;
  status_category: StatusCategory | null;
  priority: string;
  assignee_id: string | null;
  assignee_name: string | null;
  estimate: number | null;
  plan_milestone_id: string | null;
  due_date: string | null;
  created_at: string;
  updated_at: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

function inClause(n: number): string {
  return `(${Array.from({ length: n }, () => '?').join(', ')})`;
}

export function scopeWhere(scope: WorkspaceScope, alias = ''): { where: string; arg: string } {
  const a = alias ? `${alias}.` : '';
  return scope.teamId
    ? { where: `${a}team_id = ?`, arg: scope.teamId }
    : { where: `(${a}team_id IS NULL AND ${a}owner_id = ?)`, arg: scope.ownerId };
}

export function inScope(row: { team_id: string | null; owner_id: string | null }, scope: WorkspaceScope): boolean {
  if (scope.teamId) return row.team_id === scope.teamId;
  return row.team_id === null && row.owner_id === scope.ownerId;
}

/** Personas del workspace (miembros del team, o el dueño en un workspace personal). */
export async function listWorkspaceMembers(scope: WorkspaceScope): Promise<PlanMember[]> {
  const db = getDb();
  if (scope.teamId) {
    return (await db
      .prepare(
        `SELECT u.id, u.name, u.email FROM team_members m JOIN users u ON u.id = m.user_id
         WHERE m.team_id = ? ORDER BY u.name ASC, u.email ASC`,
      )
      .all(scope.teamId)) as PlanMember[];
  }
  return (await listOwnerSpacePeople(scope.ownerId, {}, db)).map((p) => ({ id: p.id, name: p.name, email: p.email }));
}

/** Proyectos de Track (equipos) del workspace, activos. */
export async function listScopeTeams(scope: WorkspaceScope): Promise<PlanTeam[]> {
  const s = scopeWhere(scope, 'p');
  // Solo los equipos que ve quien mira (privados e invitados).
  const vis = await currentVisibleSql('p');
  return (await getDb()
    .prepare(`SELECT p.id, p.name, p.icon FROM track_projects p WHERE ${s.where} AND p.status = 'active' AND ${vis.sql} ORDER BY p.name ASC LIMIT 200`)
    .all(s.arg, ...vis.args)) as PlanTeam[];
}

async function validMemberIds(scope: WorkspaceScope, ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const members = new Set((await listWorkspaceMembers(scope)).map((m) => m.id));
  return [...new Set(ids)].filter((i) => members.has(i));
}

async function validTeamIds(scope: WorkspaceScope, ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const s = scopeWhere(scope, 'p');
  // Solo equipos que ve quien edita el plan.
  const vis = await currentVisibleSql('p');
  const rows = (await getDb()
    .prepare(`SELECT p.id FROM track_projects p WHERE ${s.where} AND ${vis.sql} AND p.id IN ${inClause(ids.length)}`)
    .all(s.arg, ...vis.args, ...ids)) as Array<{ id: string }>;
  return rows.map((r) => r.id);
}

async function validInitiativeIds(scope: WorkspaceScope, ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const s = scopeWhere(scope);
  const rows = (await getDb()
    .prepare(`SELECT id FROM track_initiatives WHERE ${s.where} AND id IN ${inClause(ids.length)}`)
    .all(s.arg, ...ids)) as Array<{ id: string }>;
  return rows.map((r) => r.id);
}

/** Zona horaria del lead (sus preferencias de avisos): los recordatorios salen a las 9 de su hora. */
export async function leadTimezone(leadId: string | null): Promise<string | null> {
  if (!leadId) return null;
  const row = (await getDb().prepare('SELECT timezone FROM track_notify_prefs WHERE user_id = ?').get(leadId)) as
    | { timezone: string | null }
    | undefined;
  return row?.timezone ?? null;
}

/** Recalcula cuándo toca el próximo recordatorio de update (solo plans en curso con lead). */
export async function scheduleReminder(planId: string, after: Date = new Date()): Promise<void> {
  const plan = await getPlan(planId);
  if (!plan) return;
  let next: string | null = null;
  if (plan.status === 'in_progress' && !plan.archived_at && plan.lead_id && plan.update_cadence !== 'off') {
    const at = nextReminderAt({
      after,
      day: plan.update_day,
      cadence: plan.update_cadence,
      timeZone: await leadTimezone(plan.lead_id),
    });
    next = at ? at.toISOString() : null;
  }
  await getDb().prepare('UPDATE track_plans SET next_reminder_at = ? WHERE id = ?').run(next, planId);
}

export async function getPlan(id: string): Promise<TrackPlanRow | undefined> {
  return (await getDb().prepare('SELECT * FROM track_plans WHERE id = ?').get(id)) as TrackPlanRow | undefined;
}

/**
 * Un invitado de Track solo ve los equipos de su lista (lib/track-access):
 * plans e iniciativas quedan fuera de su alcance. Sin persona (cron) no aplica.
 */
export async function planningClosed(scope: WorkspaceScope): Promise<boolean> {
  const viewer = await currentTrackViewer();
  return viewer ? isGuest(trackWorkspaceId(scope.teamId, scope.ownerId), viewer) : false;
}

export async function getAccessiblePlan(id: string, scope: WorkspaceScope): Promise<TrackPlanRow | undefined> {
  const plan = await getPlan(id);
  if (!plan || !inScope(plan, scope)) return undefined;
  return (await planningClosed(scope)) ? undefined : plan;
}

export async function logEvent(planId: string, userId: string | null, type: string, meta: Record<string, unknown>): Promise<void> {
  await getDb()
    .prepare('INSERT INTO track_plan_events (id, plan_id, user_id, type, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(crypto.randomUUID(), planId, userId, type, JSON.stringify(meta), nowIso());
}

async function setPlanTeams(planId: string, teamIds: string[]): Promise<void> {
  const db = getDb();
  // Los equipos que no ve quien edita quedan como estaban.
  const vis = await currentVisibleSql('p');
  await db
    .prepare(`DELETE FROM track_plan_teams WHERE plan_id = ? AND project_id IN (SELECT p.id FROM track_projects p WHERE ${vis.sql})`)
    .run(planId, ...vis.args);
  for (const t of teamIds) {
    await db.prepare('INSERT OR IGNORE INTO track_plan_teams (plan_id, project_id) VALUES (?, ?)').run(planId, t);
  }
}

async function setPlanMembers(planId: string, memberIds: string[]): Promise<void> {
  const db = getDb();
  await db.prepare('DELETE FROM track_plan_members WHERE plan_id = ?').run(planId);
  for (const u of memberIds) {
    await db.prepare('INSERT OR IGNORE INTO track_plan_members (plan_id, user_id) VALUES (?, ?)').run(planId, u);
  }
}

/**
 * Labels que valen para el project (como Linear): los del workspace y los del
 * team líder. `keep` son los que ya tiene, que se conservan aunque ya no valgan
 * (datos de antes), así tildar otro no borra nada en silencio.
 */
async function validLabelIds(scope: WorkspaceScope, ids: string[], leadTeamId: string | null, keep: string[] = []): Promise<string[]> {
  if (!ids.length) return [];
  const ws = trackWorkspaceId(scope.teamId, scope.ownerId);
  const rows = (await getDb()
    .prepare(`SELECT id, project_id FROM track_labels WHERE workspace_id = ? AND id IN ${inClause(ids.length)}`)
    .all(ws, ...ids)) as Array<{ id: string; project_id: string | null }>;
  const teams = planLabelTeams(leadTeamId, await teamParents(ws));
  return rows.filter((r) => planLabelApplies(r, teams) || keep.includes(r.id)).map((r) => r.id);
}

/** Saca del project los labels de teams que ya no valen (cambió o se fue el team líder). */
async function prunePlanLabels(planId: string, parentMap?: Record<string, string>): Promise<void> {
  const db = getDb();
  const row = (await db.prepare('SELECT lead_team_id, COALESCE(team_id, owner_id) AS ws FROM track_plans WHERE id = ?').get(planId)) as
    | { lead_team_id: string | null; ws: string | null }
    | undefined;
  const teams = planLabelTeams(row?.lead_team_id ?? null, parentMap ?? (row?.ws ? await teamParents(row.ws) : {}));
  const labels = (await db
    .prepare('SELECT l.id, l.project_id FROM track_plan_labels pl JOIN track_labels l ON l.id = pl.label_id WHERE pl.plan_id = ?')
    .all(planId)) as Array<{ id: string; project_id: string | null }>;
  for (const l of labels) {
    if (!planLabelApplies(l, teams)) await db.prepare('DELETE FROM track_plan_labels WHERE plan_id = ? AND label_id = ?').run(planId, l.id);
  }
}

/** Un team cambió de padre: los projects del workspace con team líder pierden los labels de teams que ya no valen. */
export async function pruneWorkspacePlanLabels(workspaceId: string): Promise<void> {
  const parentMap = await teamParents(workspaceId);
  const plans = (await getDb()
    .prepare(
      `SELECT DISTINCT p.id FROM track_plans p JOIN track_plan_labels pl ON pl.plan_id = p.id
       WHERE COALESCE(p.team_id, p.owner_id) = ? AND p.lead_team_id IS NOT NULL`,
    )
    .all(workspaceId)) as Array<{ id: string }>;
  for (const p of plans) await prunePlanLabels(p.id, parentMap);
}

async function setPlanLabels(planId: string, labelIds: string[]): Promise<void> {
  const db = getDb();
  await db.prepare('DELETE FROM track_plan_labels WHERE plan_id = ?').run(planId);
  for (const l of labelIds) {
    await db.prepare('INSERT OR IGNORE INTO track_plan_labels (plan_id, label_id) VALUES (?, ?)').run(planId, l);
  }
}

async function setPlanInitiatives(planId: string, initiativeIds: string[]): Promise<void> {
  const db = getDb();
  await db.prepare('DELETE FROM track_initiative_plans WHERE plan_id = ?').run(planId);
  for (const i of initiativeIds) {
    await db.prepare('INSERT OR IGNORE INTO track_initiative_plans (initiative_id, plan_id) VALUES (?, ?)').run(i, planId);
  }
}

export type PlanMutationError = 'invalid_lead' | 'invalid_range' | 'invalid_status' | 'invalid_lead_team';

function rangeOk(start: string | null | undefined, target: string | null | undefined): boolean {
  return !start || !target || start <= target;
}

export async function createPlan(
  scope: WorkspaceScope,
  actorId: string,
  payload: PlanCreatePayload,
  opts: TrackEventsOpt = {},
): Promise<{ ok: true; plan: TrackPlanRow } | { ok: false; error: PlanMutationError }> {
  if (!rangeOk(payload.startDate, payload.targetDate)) return { ok: false, error: 'invalid_range' };
  const leadId = payload.leadId ? (await validMemberIds(scope, [payload.leadId]))[0] : null;
  if (payload.leadId && !leadId) return { ok: false, error: 'invalid_lead' };
  // Team líder (como Linear): uno de los teams del project; si no estaba, se suma.
  const leadTeamId = payload.leadTeamId ? ((await validTeamIds(scope, [payload.leadTeamId]))[0] ?? null) : null;
  if (payload.leadTeamId && !leadTeamId) return { ok: false, error: 'invalid_lead_team' };
  const picked = await pickPlanStatus(planStatusWorkspace(scope), {
    statusId: payload.statusId,
    category: payload.status ?? 'planned',
    leadTeamId,
  });
  if (picked === 'invalid') return { ok: false, error: 'invalid_status' };
  const id = crypto.randomUUID();
  const now = nowIso();
  const status = picked?.category ?? payload.status ?? 'planned';
  await getDb()
    .prepare(
      `INSERT INTO track_plans (id, team_id, owner_id, name, icon, color, summary, description, status, status_id, lead_team_id, priority, lead_id,
         start_date, target_date, update_cadence, update_day, created_by, completed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      scope.teamId,
      scope.ownerId,
      payload.name.trim(),
      payload.icon?.trim() || null,
      payload.color ?? '#5e6ad2',
      payload.summary?.trim() ?? '',
      payload.description ?? '',
      status,
      picked?.id ?? null,
      leadTeamId,
      payload.priority ?? 'none',
      leadId,
      payload.startDate ?? null,
      payload.targetDate ?? null,
      payload.updateCadence ?? 'weekly',
      payload.updateDay ?? 5,
      actorId,
      status === 'completed' ? now : null,
      now,
      now,
    );
  const teamIds = await validTeamIds(scope, payload.teamIds ?? []);
  if (leadTeamId && !teamIds.includes(leadTeamId)) teamIds.push(leadTeamId);
  await setPlanTeams(id, teamIds);
  await setPlanMembers(id, await validMemberIds(scope, payload.memberIds ?? []));
  await setPlanInitiatives(id, await validInitiativeIds(scope, payload.initiativeIds ?? []));
  if (payload.labelIds?.length) await setPlanLabels(id, await validLabelIds(scope, payload.labelIds, leadTeamId));
  await logEvent(id, actorId, 'created', {});
  await scheduleReminder(id);
  const created = (await getPlan(id)) as TrackPlanRow;
  // Flow: track.project.created (los imports no disparan nada).
  if (opts.events !== false) await emitPlanEvents(null, created);
  return { ok: true, plan: created };
}

export async function updatePlan(
  plan: TrackPlanRow,
  scope: WorkspaceScope,
  actorId: string,
  payload: PlanUpdatePayload,
): Promise<{ ok: true; plan: TrackPlanRow } | { ok: false; error: PlanMutationError }> {
  const start = payload.startDate !== undefined ? payload.startDate : plan.start_date;
  const target = payload.targetDate !== undefined ? payload.targetDate : plan.target_date;
  if (!rangeOk(start, target)) return { ok: false, error: 'invalid_range' };
  const fields: string[] = [];
  const args: Array<string | number | null> = [];
  const set = (col: string, v: string | number | null) => {
    fields.push(`${col} = ?`);
    args.push(v);
  };
  const events: Array<{ type: string; meta: Record<string, unknown> }> = [];
  if (payload.name !== undefined && payload.name.trim() !== plan.name) {
    set('name', payload.name.trim());
    events.push({ type: 'renamed', meta: { from: plan.name, to: payload.name.trim() } });
  }
  if (payload.icon !== undefined) set('icon', payload.icon.trim() || null);
  if (payload.color !== undefined) set('color', payload.color);
  if (payload.summary !== undefined) set('summary', payload.summary.trim());
  if (payload.description !== undefined) set('description', payload.description);
  if (payload.priority !== undefined) set('priority', payload.priority);
  // Team líder: uno de los teams del project (se suma si no estaba); null lo saca.
  let leadTeamId = plan.lead_team_id ?? null;
  if (payload.leadTeamId !== undefined && (payload.leadTeamId ?? null) !== leadTeamId) {
    const next = payload.leadTeamId ? ((await validTeamIds(scope, [payload.leadTeamId]))[0] ?? null) : null;
    if (payload.leadTeamId && !next) return { ok: false, error: 'invalid_lead_team' };
    set('lead_team_id', next);
    events.push({ type: 'lead_team', meta: { from: leadTeamId, to: next } });
    leadTeamId = next;
  }
  // Estado: uno propio (statusId) o una categoría (status), como antes; la categoría se guarda igual en `status`.
  if (payload.statusId !== undefined || (payload.status !== undefined && payload.status !== plan.status)) {
    const picked = await pickPlanStatus(planStatusWorkspace(scope), {
      statusId: payload.statusId,
      category: payload.status ?? plan.status,
      leadTeamId,
      currentId: plan.status_id,
    });
    if (picked === 'invalid') return { ok: false, error: 'invalid_status' };
    const category = picked?.category ?? payload.status ?? plan.status;
    if (picked && picked.id !== plan.status_id) set('status_id', picked.id);
    if (category !== plan.status) {
      set('status', category);
      set('completed_at', category === 'completed' ? nowIso() : null);
      events.push({ type: 'status', meta: { from: plan.status, to: category, statusId: picked?.id ?? null, name: picked?.name ?? '' } });
    } else if (picked && picked.id !== plan.status_id) {
      events.push({ type: 'status', meta: { from: plan.status, to: category, statusId: picked.id, name: picked.name } });
    }
  }
  if (payload.leadId !== undefined && (payload.leadId ?? null) !== plan.lead_id) {
    const lead = payload.leadId ? (await validMemberIds(scope, [payload.leadId]))[0] : null;
    if (payload.leadId && !lead) return { ok: false, error: 'invalid_lead' };
    set('lead_id', lead);
    events.push({ type: 'lead', meta: { from: plan.lead_id, to: lead } });
  }
  if (payload.startDate !== undefined && (payload.startDate ?? null) !== plan.start_date) {
    set('start_date', payload.startDate ?? null);
    events.push({ type: 'start_date', meta: { from: plan.start_date, to: payload.startDate ?? null } });
  }
  if (payload.targetDate !== undefined && (payload.targetDate ?? null) !== plan.target_date) {
    set('target_date', payload.targetDate ?? null);
    events.push({ type: 'target_date', meta: { from: plan.target_date, to: payload.targetDate ?? null } });
  }
  if (payload.archived !== undefined && payload.archived !== Boolean(plan.archived_at)) {
    set('archived_at', payload.archived ? nowIso() : null);
    events.push({ type: payload.archived ? 'archived' : 'unarchived', meta: {} });
  }
  if (payload.updateCadence !== undefined) set('update_cadence', payload.updateCadence);
  if (payload.updateDay !== undefined) set('update_day', payload.updateDay);
  if (payload.links !== undefined) set('links', JSON.stringify(payload.links.map((l) => ({ url: l.url, title: l.title ?? '' }))));
  if (fields.length) {
    set('updated_at', nowIso());
    await getDb()
      .prepare(`UPDATE track_plans SET ${fields.join(', ')} WHERE id = ?`)
      .run(...args, plan.id);
  }
  if (payload.teamIds !== undefined) await setPlanTeams(plan.id, await validTeamIds(scope, payload.teamIds));
  if (leadTeamId) {
    const db = getDb();
    if (payload.leadTeamId !== undefined) {
      // Elegir team líder lo suma a los teams del project.
      await db.prepare('INSERT OR IGNORE INTO track_plan_teams (plan_id, project_id) VALUES (?, ?)').run(plan.id, leadTeamId);
    } else if (payload.teamIds !== undefined && !(await db.prepare('SELECT 1 FROM track_plan_teams WHERE plan_id = ? AND project_id = ?').get(plan.id, leadTeamId))) {
      // Sacaron al team líder de los teams del project: deja de ser líder.
      await db.prepare('UPDATE track_plans SET lead_team_id = NULL WHERE id = ?').run(plan.id);
      events.push({ type: 'lead_team', meta: { from: leadTeamId, to: null } });
    }
  }
  // Con otro team líder (o sin él), el estado pasa a uno de los que valen ahora (como Linear).
  if (payload.leadTeamId !== undefined || payload.teamIds !== undefined) await remapPlans(planStatusWorkspace(scope), [plan.id]);
  if (payload.memberIds !== undefined) {
    const before = new Set(await planMemberIds(plan.id));
    const next = await validMemberIds(scope, payload.memberIds);
    await setPlanMembers(plan.id, next);
    const added = next.filter((m) => !before.has(m));
    if (added.length) events.push({ type: 'members', meta: { added } });
  }
  if (payload.initiativeIds !== undefined) await setPlanInitiatives(plan.id, await validInitiativeIds(scope, payload.initiativeIds));
  if (payload.labelIds !== undefined) {
    const current = ((await getDb().prepare('SELECT label_id FROM track_plan_labels WHERE plan_id = ?').all(plan.id)) as Array<{ label_id: string }>).map((r) => r.label_id);
    await setPlanLabels(plan.id, await validLabelIds(scope, payload.labelIds, leadTeamId, current));
  }
  // Con otro team líder (o sin él), los labels de teams que ya no valen se van (como Linear).
  if (payload.leadTeamId !== undefined || payload.teamIds !== undefined) await prunePlanLabels(plan.id);
  for (const e of events) await logEvent(plan.id, actorId, e.type, e.meta);
  if (
    payload.status !== undefined ||
    payload.archived !== undefined ||
    payload.leadId !== undefined ||
    payload.updateCadence !== undefined ||
    payload.updateDay !== undefined
  ) {
    await scheduleReminder(plan.id);
  }
  const updated = (await getPlan(plan.id)) as TrackPlanRow;
  // Flow: track.project.updated (y status_changed) si cambió alguna columna del project.
  await emitPlanEvents(plan, updated);
  return { ok: true, plan: updated };
}

export async function deletePlan(id: string): Promise<boolean> {
  const db = getDb();
  await db.prepare('UPDATE track_issues SET plan_id = NULL, plan_milestone_id = NULL WHERE plan_id = ?').run(id);
  // Sus documentos salen de la lista (las páginas quedan en Docs).
  await db.prepare("DELETE FROM track_documents WHERE entity_type = 'plan' AND entity_id = ?").run(id);
  // Su canal de Slack deja de estar vinculado (el canal sigue en Slack).
  await db.prepare('DELETE FROM track_plan_slack_channels WHERE plan_id = ?').run(id);
  // Sus dependencias con otros projects se van con él.
  await db.prepare('DELETE FROM track_plan_dependencies WHERE blocker_id = ? OR blocked_id = ?').run(id, id);
  const res = await db.prepare('DELETE FROM track_plans WHERE id = ?').run(id);
  return res.changes > 0;
}

export async function planMemberIds(planId: string): Promise<string[]> {
  return ((await getDb().prepare('SELECT user_id FROM track_plan_members WHERE plan_id = ?').all(planId)) as Array<{ user_id: string }>).map(
    (r) => r.user_id,
  );
}

// ---------- Listado con progreso y salud ----------

interface PlanIssueStat {
  plan_id: string;
  category: StatusCategory | null;
  estimate: number | null;
  plan_milestone_id: string | null;
}

export interface ListPlansOptions {
  status?: PlanStatus[];
  leadId?: string;
  teamId?: string;
  /** Solo los projects con este team líder. */
  leadTeamId?: string;
  initiativeId?: string;
  q?: string;
  ids?: string[];
  /** Con los archivados (la lista los muestra con "Mostrar archivados"); con ids siempre van. */
  includeArchived?: boolean;
}

/** Plans del workspace con lead, equipos, iniciativas, progreso, salud y milestones. */
export async function listPlans(scope: WorkspaceScope, opts: ListPlansOptions = {}, now: Date = new Date()): Promise<PlanSummary[]> {
  const db = getDb();
  const s = scopeWhere(scope, 'p');
  const where = [s.where];
  const args: Array<string | number> = [s.arg];
  if (opts.status?.length) {
    where.push(`p.status IN ${inClause(opts.status.length)}`);
    args.push(...opts.status);
  }
  if (opts.leadId) {
    where.push('p.lead_id = ?');
    args.push(opts.leadId);
  }
  if (opts.teamId) {
    where.push('p.id IN (SELECT plan_id FROM track_plan_teams WHERE project_id = ?)');
    args.push(opts.teamId);
  }
  if (opts.leadTeamId) {
    where.push('p.lead_team_id = ?');
    args.push(opts.leadTeamId);
  }
  if (opts.initiativeId) {
    where.push('p.id IN (SELECT plan_id FROM track_initiative_plans WHERE initiative_id = ?)');
    args.push(opts.initiativeId);
  }
  if (opts.q?.trim()) {
    where.push("p.name LIKE ? ESCAPE '\\'");
    args.push(likeContains(opts.q.trim()));
  }
  if (!opts.ids && !opts.includeArchived) where.push('p.archived_at IS NULL');
  if (opts.ids) {
    if (!opts.ids.length) return [];
    where.push(`p.id IN ${inClause(opts.ids.length)}`);
    args.push(...opts.ids);
  }
  if (await planningClosed(scope)) return [];
  const rows = (await db
    .prepare(
      `SELECT p.*, u.name AS lead_name, u.email AS lead_email,
         (SELECT created_at FROM track_plan_updates x WHERE x.plan_id = p.id ORDER BY x.created_at DESC LIMIT 1) AS last_update_at,
         (SELECT health FROM track_plan_updates x WHERE x.plan_id = p.id ORDER BY x.created_at DESC LIMIT 1) AS last_update_health
       FROM track_plans p LEFT JOIN users u ON u.id = p.lead_id
       WHERE ${where.join(' AND ')}
       ORDER BY CASE p.status WHEN 'in_progress' THEN 0 WHEN 'planned' THEN 1 WHEN 'paused' THEN 2 WHEN 'backlog' THEN 3 WHEN 'completed' THEN 4 ELSE 5 END,
         p.target_date IS NULL, p.target_date ASC, p.name ASC
       LIMIT 500`,
    )
    .all(...args)) as Array<TrackPlanRow & { lead_name: string | null; lead_email: string | null; last_update_at: string | null; last_update_health: PlanHealth | null }>;
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const inIds = inClause(ids.length);
  // Equipos del plan: solo los que ve quien mira.
  const teamVis = await currentVisibleSql('p');
  const [teams, members, inits, stats, milestones, planLabels, statuses] = await Promise.all([
    db
      .prepare(
        `SELECT t.plan_id, p.id, p.name, p.icon FROM track_plan_teams t JOIN track_projects p ON p.id = t.project_id
         WHERE t.plan_id IN ${inIds} AND ${teamVis.sql} ORDER BY p.name`,
      )
      .all(...ids, ...teamVis.args) as Promise<Array<PlanTeam & { plan_id: string }>>,
    db.prepare(`SELECT plan_id, user_id FROM track_plan_members WHERE plan_id IN ${inIds}`).all(...ids) as Promise<
      Array<{ plan_id: string; user_id: string }>
    >,
    db
      .prepare(
        `SELECT ip.plan_id, i.id, i.name FROM track_initiative_plans ip JOIN track_initiatives i ON i.id = ip.initiative_id
         WHERE ip.plan_id IN ${inIds} ORDER BY i.name`,
      )
      .all(...ids) as Promise<Array<{ plan_id: string; id: string; name: string }>>,
    db
      .prepare(
        `SELECT i.plan_id, s.category, i.estimate, i.plan_milestone_id FROM track_issues_live i
         LEFT JOIN track_statuses s ON s.id = i.status_id
         WHERE i.plan_id IN ${inIds} AND i.triage = 0 AND i.archived_at IS NULL`,
      )
      .all(...ids) as Promise<PlanIssueStat[]>,
    db
      .prepare(`SELECT id, plan_id, name, target_date, position FROM track_plan_milestones WHERE plan_id IN ${inIds} ORDER BY position, target_date`)
      .all(...ids) as Promise<Array<{ id: string; plan_id: string; name: string; target_date: string | null; position: number }>>,
    db
      .prepare(
        `SELECT pl.plan_id, l.id, l.name, l.color FROM track_plan_labels pl JOIN track_labels l ON l.id = pl.label_id
         WHERE pl.plan_id IN ${inIds} ORDER BY l.name COLLATE NOCASE`,
      )
      .all(...ids)
      .catch(() => []) as Promise<Array<{ plan_id: string; id: string; name: string; color: string }>>,
    listPlanStatuses(planStatusWorkspace(scope), { includeArchived: true }),
  ]);
  const parents = await teamParents(planStatusWorkspace(scope));
  return rows.map((r) => {
    const own = stats.filter((x) => x.plan_id === r.id);
    return {
      ...r,
      teams: teams.filter((t) => t.plan_id === r.id).map(({ id, name, icon }) => ({ id, name, icon })),
      status_def: statusDef(resolvePlanStatus(statuses, r, parents)),
      member_ids: members.filter((m) => m.plan_id === r.id).map((m) => m.user_id),
      labels: planLabels.filter((l) => l.plan_id === r.id).map(({ id, name, color }) => ({ id, name, color })),
      initiatives: inits.filter((i) => i.plan_id === r.id).map(({ id, name }) => ({ id, name })),
      progress: computeProgress(own),
      health: healthState({
        status: r.status,
        cadence: r.update_cadence,
        lastUpdateHealth: r.last_update_health,
        lastUpdateAt: r.last_update_at,
        // Desde que arrancó (fecha de inicio) o se creó, lo más reciente.
        since: r.start_date && r.start_date > r.created_at.slice(0, 10) ? `${r.start_date}T00:00:00Z` : r.created_at,
        now,
      }),
      milestones: milestones
        .filter((m) => m.plan_id === r.id)
        .map((m) => ({
          id: m.id,
          name: m.name,
          target_date: m.target_date,
          percent: computeProgress(own.filter((x) => x.plan_milestone_id === m.id)).percent,
        })),
    };
  });
}

function statusDef(s: PlanStatusDef | null): PlanSummary['status_def'] {
  return s ? { id: s.id, name: s.name, color: s.color, category: s.category, project_id: s.project_id } : null;
}

export async function getPlanSummary(id: string, scope: WorkspaceScope): Promise<PlanSummary | undefined> {
  return (await listPlans(scope, { ids: [id] }))[0];
}

// ---------- Issues del plan ----------

const ISSUE_SELECT = `SELECT i.id, i.identifier, i.title, i.project_id, p.name AS project_name, i.status_id,
    s.name AS status_name, s.color AS status_color, s.category AS status_category, i.priority, i.assignee_id,
    u.name AS assignee_name, i.estimate, i.plan_milestone_id, i.due_date, i.created_at, i.updated_at
  FROM track_issues_live i
  JOIN track_projects p ON p.id = i.project_id
  LEFT JOIN track_statuses s ON s.id = i.status_id
  LEFT JOIN users u ON u.id = i.assignee_id`;

export async function listPlanIssues(planId: string): Promise<PlanIssue[]> {
  // Un plan cruza equipos: los issues de proyectos privados que no ve quien mira no salen.
  const vis = await currentVisibleSql('p');
  return (await getDb()
    .prepare(
      `${ISSUE_SELECT} WHERE i.plan_id = ? AND i.triage = 0 AND ${vis.sql}
       ORDER BY CASE s.category WHEN 'in_progress' THEN 0 WHEN 'todo' THEN 1 WHEN 'backlog' THEN 2 WHEN 'done' THEN 3 ELSE 4 END,
         CASE i.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4 END, i.created_at DESC
       LIMIT 1000`,
    )
    .all(planId, ...vis.args)) as PlanIssue[];
}

/** Issues del workspace que se pueden sumar al plan (búsqueda por título o identificador). */
export async function searchIssuesForPlan(scope: WorkspaceScope, planId: string, q: string): Promise<PlanIssue[]> {
  const s = scopeWhere(scope, 'p');
  const vis = await currentVisibleSql('p');
  const like = likeContains(q.trim());
  return (await getDb()
    .prepare(
      `${ISSUE_SELECT} WHERE ${s.where} AND ${vis.sql} AND p.status = 'active' AND i.triage = 0 AND i.archived_at IS NULL
         AND (i.plan_id IS NULL OR i.plan_id != ?)
         AND (i.title LIKE ? ESCAPE '\\' OR i.identifier LIKE ? ESCAPE '\\')
       ORDER BY i.updated_at DESC LIMIT 20`,
    )
    .all(s.arg, ...vis.args, planId, like, like)) as PlanIssue[];
}

/**
 * Suma o saca issues del plan. Solo issues de proyectos del workspace; al
 * sumar, el proyecto del issue pasa a ser uno de los equipos del plan (como
 * en Linear, donde el team del issue contribuye al project).
 */
export async function setPlanIssues(
  plan: TrackPlanRow,
  scope: WorkspaceScope,
  action: 'add' | 'remove',
  issueIds: string[],
  milestoneId?: string | null,
): Promise<number> {
  const db = getDb();
  const s = scopeWhere(scope, 'p');
  const vis = await currentVisibleSql('p');
  const rows = (await db
    .prepare(
      `SELECT i.id, i.project_id FROM track_issues_live i JOIN track_projects p ON p.id = i.project_id
       WHERE ${s.where} AND ${vis.sql} AND i.id IN ${inClause(issueIds.length)}`,
    )
    .all(s.arg, ...vis.args, ...issueIds)) as Array<{ id: string; project_id: string }>;
  if (!rows.length) return 0;
  const ids = rows.map((r) => r.id);
  const now = nowIso();
  if (action === 'remove') {
    const res = await db
      .prepare(`UPDATE track_issues SET plan_id = NULL, plan_milestone_id = NULL, updated_at = ? WHERE plan_id = ? AND id IN ${inClause(ids.length)}`)
      .run(now, plan.id, ...ids);
    return res.changes;
  }
  let ms: string | null = null;
  if (milestoneId) {
    const m = (await db.prepare('SELECT id FROM track_plan_milestones WHERE id = ? AND plan_id = ?').get(milestoneId, plan.id)) as
      | { id: string }
      | undefined;
    ms = m?.id ?? null;
  }
  const res = await db
    .prepare(`UPDATE track_issues SET plan_id = ?, plan_milestone_id = ?, updated_at = ? WHERE id IN ${inClause(ids.length)}`)
    .run(plan.id, ms, now, ...ids);
  for (const projectId of new Set(rows.map((r) => r.project_id))) {
    await db.prepare('INSERT OR IGNORE INTO track_plan_teams (plan_id, project_id) VALUES (?, ?)').run(plan.id, projectId);
  }
  return res.changes;
}

export async function setIssuePlanMilestone(planId: string, issueId: string, milestoneId: string | null): Promise<boolean> {
  const db = getDb();
  if (milestoneId) {
    const m = await db.prepare('SELECT id FROM track_plan_milestones WHERE id = ? AND plan_id = ?').get(milestoneId, planId);
    if (!m) return false;
  }
  // Solo issues de equipos que ve quien mira.
  const vis = await currentVisibleSql('p');
  const res = await db
    .prepare(
      `UPDATE track_issues SET plan_milestone_id = ?, updated_at = ? WHERE id = ? AND plan_id = ?
         AND project_id IN (SELECT p.id FROM track_projects p WHERE ${vis.sql})`,
    )
    .run(milestoneId, nowIso(), issueId, planId, ...vis.args);
  return res.changes > 0;
}

// ---------- Milestones del plan ----------

export async function listPlanMilestones(planId: string): Promise<PlanMilestone[]> {
  const db = getDb();
  const ms = (await db
    .prepare('SELECT * FROM track_plan_milestones WHERE plan_id = ? ORDER BY position ASC, target_date IS NULL, target_date ASC, created_at ASC')
    .all(planId)) as Array<Omit<PlanMilestone, 'total' | 'done' | 'percent'>>;
  if (!ms.length) return [];
  const stats = (await db
    .prepare(
      `SELECT i.plan_milestone_id, s.category, i.estimate FROM track_issues_live i LEFT JOIN track_statuses s ON s.id = i.status_id
       WHERE i.plan_id = ? AND i.plan_milestone_id IS NOT NULL AND i.triage = 0 AND i.archived_at IS NULL`,
    )
    .all(planId)) as Array<{ plan_milestone_id: string; category: StatusCategory | null; estimate: number | null }>;
  return ms.map((m) => {
    const p = computeProgress(stats.filter((x) => x.plan_milestone_id === m.id));
    return { ...m, total: p.total, done: p.done, percent: p.percent };
  });
}

export async function getPlanMilestone(id: string): Promise<{ id: string; plan_id: string; name: string } | undefined> {
  return (await getDb().prepare('SELECT id, plan_id, name FROM track_plan_milestones WHERE id = ?').get(id)) as
    | { id: string; plan_id: string; name: string }
    | undefined;
}

export async function createPlanMilestone(
  planId: string,
  actorId: string,
  payload: { name: string; description?: string; targetDate?: string | null },
): Promise<string> {
  const db = getDb();
  const max = (await db.prepare('SELECT COALESCE(MAX(position), -1) AS m FROM track_plan_milestones WHERE plan_id = ?').get(planId)) as {
    m: number;
  };
  const id = crypto.randomUUID();
  await db
    .prepare('INSERT INTO track_plan_milestones (id, plan_id, name, description, target_date, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, planId, payload.name.trim(), payload.description?.trim() ?? '', payload.targetDate ?? null, Number(max.m) + 1, nowIso());
  await logEvent(planId, actorId, 'milestone_added', { name: payload.name.trim() });
  return id;
}

export async function updatePlanMilestone(
  id: string,
  payload: { name?: string; description?: string; targetDate?: string | null; position?: number },
): Promise<void> {
  const fields: string[] = [];
  const args: Array<string | number | null> = [];
  if (payload.name !== undefined) {
    fields.push('name = ?');
    args.push(payload.name.trim());
  }
  if (payload.description !== undefined) {
    fields.push('description = ?');
    args.push(payload.description.trim());
  }
  if (payload.targetDate !== undefined) {
    fields.push('target_date = ?');
    args.push(payload.targetDate ?? null);
  }
  if (payload.position !== undefined) {
    fields.push('position = ?');
    args.push(payload.position);
  }
  if (!fields.length) return;
  await getDb().prepare(`UPDATE track_plan_milestones SET ${fields.join(', ')} WHERE id = ?`).run(...args, id);
}

export async function deletePlanMilestone(id: string): Promise<void> {
  const db = getDb();
  await db.prepare('UPDATE track_issues SET plan_milestone_id = NULL WHERE plan_milestone_id = ?').run(id);
  // Una dependencia anclada a este milestone vuelve al project entero.
  await db.prepare('UPDATE track_plan_dependencies SET blocker_milestone_id = NULL WHERE blocker_milestone_id = ?').run(id);
  await db.prepare('UPDATE track_plan_dependencies SET blocked_milestone_id = NULL WHERE blocked_milestone_id = ?').run(id);
  await db.prepare('DELETE FROM track_plan_milestones WHERE id = ?').run(id);
}

// ---------- Seguidores ----------

/** Quienes reciben los updates: lead, miembros y seguidores explícitos, menos quien dejó de seguir. */
export async function planRecipients(planId: string): Promise<string[]> {
  const db = getDb();
  const plan = await getPlan(planId);
  if (!plan) return [];
  const members = await planMemberIds(planId);
  const follows = (await db.prepare('SELECT user_id, following FROM track_plan_followers WHERE plan_id = ?').all(planId)) as Array<{
    user_id: string;
    following: number;
  }>;
  const out = new Set<string>([...(plan.lead_id ? [plan.lead_id] : []), ...members]);
  for (const f of follows) {
    if (Number(f.following)) out.add(f.user_id);
    else out.delete(f.user_id);
  }
  return [...out];
}

export async function isFollowingPlan(planId: string, userId: string): Promise<boolean> {
  return (await planRecipients(planId)).includes(userId);
}

export async function setPlanFollow(planId: string, userId: string, following: boolean): Promise<void> {
  await getDb()
    .prepare(
      `INSERT INTO track_plan_followers (plan_id, user_id, following) VALUES (?, ?, ?)
       ON CONFLICT(plan_id, user_id) DO UPDATE SET following = excluded.following`,
    )
    .run(planId, userId, following ? 1 : 0);
}

// ---------- Historial ----------

export interface PlanEvent {
  id: string;
  type: string;
  meta: string;
  user_id: string | null;
  user_name: string | null;
  user_email: string | null;
  created_at: string;
}

export async function listPlanEvents(planId: string): Promise<PlanEvent[]> {
  return (await getDb()
    .prepare(
      `SELECT e.id, e.type, e.meta, e.user_id, u.name AS user_name, u.email AS user_email, e.created_at
       FROM track_plan_events e LEFT JOIN users u ON u.id = e.user_id
       WHERE e.plan_id = ? ORDER BY e.created_at DESC LIMIT 200`,
    )
    .all(planId)) as PlanEvent[];
}
