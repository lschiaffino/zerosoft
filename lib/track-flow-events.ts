/**
 * Track — eventos de Flow para projects (track_plans), cycles e initiatives,
 * como los triggers de Linear sobre esas entidades. Solo van a Flow (no son
 * eventos de webhook todavía).
 *
 * Los emiten las funciones de datos (createPlan, updatePlan, createCycle,
 * updateCycle, completeCycle, createInitiative, updateInitiative), así llegan
 * desde la app, la API, el MCP, el asistente y los crons de cycles. Los
 * imports (archivo o Linear) no disparan nada: pasan `{ events: false }`.
 *
 * Después de responder si hay request (emitEventSoon); nunca lanza.
 */
import { emitEventSoon } from './events';
import type { FlowEventType } from './flow-schema';
import { getDb, type TrackCycleRow, type TrackProjectRow } from './db';
import { isGuest, trackEventAudience } from './track-access';
import type { TrackInitiativeRow } from './track-initiatives';
import type { TrackPlanRow } from './track-plans';

/** Opción de las funciones de datos: los imports la apagan. */
export interface TrackEventsOpt {
  events?: boolean;
}

/** Columnas del project que cuentan como cambio, con su nombre de la API. */
const PLAN_FIELDS: Array<[keyof TrackPlanRow, string]> = [
  ['name', 'name'],
  ['icon', 'icon'],
  ['color', 'color'],
  ['summary', 'summary'],
  ['description', 'description'],
  ['status', 'status'],
  ['status_id', 'statusId'],
  ['lead_team_id', 'leadTeamId'],
  ['priority', 'priority'],
  ['lead_id', 'leadId'],
  ['start_date', 'startDate'],
  ['target_date', 'targetDate'],
  ['archived_at', 'archived'],
  ['update_cadence', 'updateCadence'],
  ['update_day', 'updateDay'],
  ['links', 'links'],
];

const INITIATIVE_FIELDS: Array<[keyof TrackInitiativeRow, string]> = [
  ['name', 'name'],
  ['icon', 'icon'],
  ['description', 'description'],
  ['status', 'status'],
  ['lead_id', 'leadId'],
  ['target_date', 'targetDate'],
  ['parent_id', 'parentId'],
  ['update_cadence', 'updateCadence'],
  ['update_day', 'updateDay'],
];

const CYCLE_FIELDS: Array<[keyof TrackCycleRow, string]> = [
  ['name', 'name'],
  ['start_at', 'startAt'],
  ['end_at', 'endAt'],
];

/** Campos que cambiaron entre dos filas (por nombre de la API). */
export function rowChanges<T>(before: T, after: T, fields: Array<[keyof T, string]>): string[] {
  const out: string[] = [];
  for (const [col, key] of fields) {
    if ((before[col] ?? null) !== (after[col] ?? null)) out.push(key);
  }
  return out;
}

export const planChanges = (before: TrackPlanRow, after: TrackPlanRow) => rowChanges(before, after, PLAN_FIELDS);
export const initiativeChanges = (before: TrackInitiativeRow, after: TrackInitiativeRow) => rowChanges(before, after, INITIATIVE_FIELDS);
export const cycleChanges = (before: TrackCycleRow, after: TrackCycleRow) => rowChanges(before, after, CYCLE_FIELDS);

/** Plans e initiatives no los ve un invitado de Track: sus flows no reciben estos eventos. */
function planningAudience(workspaceId: string): (creatorId: string | null) => Promise<boolean> {
  return async (creatorId) => (creatorId ? !(await isGuest(workspaceId, creatorId)) : false);
}

function emit(workspaceId: string | null, type: FlowEventType, data: Record<string, unknown>, audience?: (c: string | null) => Promise<boolean>) {
  if (!workspaceId) return;
  void emitEventSoon(workspaceId, type, data, { audience }).catch((err) => {
    // eslint-disable-next-line no-console
    console.error('[track-flow-events] failed', err instanceof Error ? err.name : 'error');
  });
}

async function planStatusName(statusId: string | null | undefined): Promise<string | null> {
  if (!statusId) return null;
  const row = (await getDb().prepare('SELECT name FROM track_plan_statuses WHERE id = ?').get(statusId)) as { name: string } | undefined;
  return row?.name || null;
}

async function planTeams(planId: string): Promise<Array<{ id: string; name: string }>> {
  return (await getDb()
    .prepare(
      `SELECT p.id, p.name FROM track_plan_teams t JOIN track_projects p ON p.id = t.project_id
       WHERE t.plan_id = ? ORDER BY p.name COLLATE NOCASE, p.id`,
    )
    .all(planId)) as Array<{ id: string; name: string }>;
}

/** Lo que reciben los flows de un project (de Linear; track_plans acá). */
export async function planEventData(plan: TrackPlanRow): Promise<Record<string, unknown>> {
  return {
    project: {
      id: plan.id,
      name: plan.name,
      summary: plan.summary,
      status: plan.status,
      statusName: await planStatusName(plan.status_id),
      priority: plan.priority,
      leadId: plan.lead_id,
      startDate: plan.start_date,
      targetDate: plan.target_date,
      archived: Boolean(plan.archived_at),
      url: `/app/track/projects/${plan.id}`,
    },
    teams: await planTeams(plan.id),
  };
}

export function initiativeEventData(row: TrackInitiativeRow): Record<string, unknown> {
  return {
    initiative: {
      id: row.id,
      name: row.name,
      status: row.status,
      leadId: row.lead_id,
      targetDate: row.target_date,
      parentId: row.parent_id,
      url: `/app/track/initiatives/${row.id}`,
    },
  };
}

export function cycleEventData(cycle: TrackCycleRow, team: Pick<TrackProjectRow, 'id' | 'name'>): Record<string, unknown> {
  return {
    cycle: {
      id: cycle.id,
      name: cycle.name,
      startAt: cycle.start_at,
      endAt: cycle.end_at,
      completedAt: cycle.completed_at ?? null,
    },
    team: { id: team.id, name: team.name },
  };
}

/** project creado, cambiado (con `changes`) y, si cambió el estado, status_changed (from/to). */
export async function emitPlanEvents(before: TrackPlanRow | null, after: TrackPlanRow): Promise<void> {
  try {
    const ws = after.team_id ?? after.owner_id;
    const workspace = after.owner_id;
    if (!ws || !workspace) return;
    const audience = planningAudience(ws);
    const data = await planEventData(after);
    if (!before) {
      emit(workspace, 'track.project.created', { ...data, changes: [] }, audience);
      return;
    }
    const changes = planChanges(before, after);
    if (!changes.length) return;
    emit(workspace, 'track.project.updated', { ...data, changes }, audience);
    if (before.status !== after.status || (before.status_id ?? null) !== (after.status_id ?? null)) {
      emit(
        workspace,
        'track.project.status_changed',
        {
          ...data,
          changes,
          from: { status: before.status, statusName: await planStatusName(before.status_id) },
          to: { status: after.status, statusName: await planStatusName(after.status_id) },
        },
        audience,
      );
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[track-flow-events] plan', err instanceof Error ? err.name : 'error');
  }
}

export function emitInitiativeEvents(before: TrackInitiativeRow | null, after: TrackInitiativeRow): void {
  const ws = after.team_id ?? after.owner_id;
  const workspace = after.owner_id;
  if (!ws || !workspace) return;
  const audience = planningAudience(ws);
  const data = initiativeEventData(after);
  if (!before) {
    emit(workspace, 'track.initiative.created', { ...data, changes: [] }, audience);
    return;
  }
  const changes = initiativeChanges(before, after);
  if (!changes.length) return;
  emit(workspace, 'track.initiative.updated', { ...data, changes }, audience);
  if (before.status !== after.status) {
    emit(workspace, 'track.initiative.status_changed', { ...data, changes, from: before.status, to: after.status }, audience);
  }
}

/**
 * cycle creado o cambiado (con `changes`), o completado (con cuántos issues
 * sin terminar pasaron y a qué cycle).
 */
export async function emitCycleEvent(
  type: 'track.cycle.created' | 'track.cycle.updated' | 'track.cycle.completed',
  cycle: TrackCycleRow,
  extra: Record<string, unknown> = {},
): Promise<void> {
  try {
    const team = (await getDb().prepare('SELECT * FROM track_projects WHERE id = ?').get(cycle.project_id)) as TrackProjectRow | undefined;
    if (!team?.owner_id) return;
    emit(team.owner_id, type, { ...cycleEventData(cycle, team), changes: [], ...extra }, trackEventAudience(team));
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[track-flow-events] cycle', err instanceof Error ? err.name : 'error');
  }
}
