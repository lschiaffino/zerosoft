/**
 * Crew: lo que gastan los agentes y el tope mensual del workspace. Server-only.
 *
 * - Cada ronda que llega a correr el agente deja una fila en crew_usage al cerrarse (settleTask): el costo que informa
 *   Claude Code, o una estimación por tokens con Codex. Borrar la tarea no borra su gasto.
 * - El tope es del workspace, en dólares por mes calendario (UTC), y lo ponen o lo sacan dueñas y admins; el resto ve
 *   el tope y lo gastado. Con el tope alcanzado no se crean tareas ni seguimientos, y las que estaban en cola fallan
 *   con spend_limit_reached al arrancar. Una ronda de Claude Code arranca con lo que queda (--max-budget-usd), así que
 *   no se pasa mucho; Codex no tiene ese corte y se controla entre rondas.
 */
import { getDb } from '../db';
import type { CrewActor } from './core';
import { budgetLeft, CrewError, monthStart, parseLimitCents, toMicros, type RunUsage, type SpendDto, type TaskCost } from './types';

const db = () => getDb();

async function monthSpend(ws: string, now = new Date()): Promise<{ usd: number; estimated: boolean }> {
  const row = (await db()
    .prepare('SELECT COALESCE(SUM(cost_micros), 0) AS micros, COALESCE(MAX(estimated), 0) AS est FROM crew_usage WHERE workspace_id = ? AND created_at >= ?')
    .get(ws, monthStart(now))) as { micros: number | null; est: number | null } | undefined;
  return { usd: (Number(row?.micros) || 0) / 1_000_000, estimated: Number(row?.est) === 1 };
}

async function limitRow(ws: string): Promise<{ cents: number; updatedAt: string; updatedBy: string } | null> {
  const row = (await db()
    .prepare(
      `SELECT l.monthly_cents, l.updated_at, u.name AS by_name, u.email AS by_email FROM crew_spend_limits l
       LEFT JOIN users u ON u.id = l.updated_by WHERE l.workspace_id = ?`,
    )
    .get(ws)) as { monthly_cents: number; updated_at: string; by_name: string | null; by_email: string | null } | undefined;
  return row ? { cents: Number(row.monthly_cents) || 0, updatedAt: row.updated_at, updatedBy: row.by_name || row.by_email || '' } : null;
}

/** El tope del mes y lo gastado en el workspace. */
export async function spendState(ws: string, now = new Date()): Promise<SpendDto> {
  const [spent, limit] = await Promise.all([monthSpend(ws, now), limitRow(ws)]);
  const limitUsd = limit ? limit.cents / 100 : null;
  return {
    limitUsd,
    spentUsd: spent.usd,
    estimated: spent.estimated,
    reached: limitUsd !== null && budgetLeft(limitUsd, spent.usd) === 0,
    since: monthStart(now),
    updatedAt: limit?.updatedAt ?? null,
    updatedBy: limit?.updatedBy ?? '',
  };
}

/** Lo que queda del tope en dólares (null sin tope). */
export async function workspaceBudget(ws: string): Promise<number | null> {
  const s = await spendState(ws);
  return budgetLeft(s.limitUsd, s.spentUsd);
}

/** Corta si el workspace llegó al tope del mes (antes de crear una tarea o un seguimiento, y al arrancar una ronda). */
export async function assertBudget(ws: string): Promise<number | null> {
  const left = await workspaceBudget(ws);
  if (left !== null && left <= 0) throw new CrewError('spend_limit_reached', 402);
  return left;
}

/** Pone, cambia o saca (null o '') el tope del mes. Solo dueñas y admins. */
export async function saveSpendLimit(actor: CrewActor, raw: unknown): Promise<SpendDto> {
  if (!actor.admin) throw new CrewError('forbidden', 403);
  const cents = parseLimitCents(raw);
  if (cents === undefined) throw new CrewError('invalid_limit', 400);
  if (cents === null) {
    await db().prepare('DELETE FROM crew_spend_limits WHERE workspace_id = ?').run(actor.ws);
  } else {
    await db()
      .prepare(
        `INSERT INTO crew_spend_limits (workspace_id, monthly_cents, updated_by, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (workspace_id) DO UPDATE SET monthly_cents = excluded.monthly_cents, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      )
      .run(actor.ws, cents, actor.person, new Date().toISOString());
  }
  return spendState(actor.ws);
}

/** Guarda lo que gastó una ronda. Una vez por (tarea, ronda): si el cierre corre dos veces, cuenta una. */
export async function recordUsage(task: { id: string; workspace_id: string; person_id: string; agent: string }, round: number, usage: RunUsage): Promise<void> {
  await db()
    .prepare(
      `INSERT INTO crew_usage (task_id, round, workspace_id, person_id, agent, cost_micros, input_tokens, output_tokens, estimated, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (task_id, round) DO NOTHING`,
    )
    .run(task.id, round, task.workspace_id, task.person_id, task.agent, toMicros(usage.costUsd), usage.inputTokens, usage.outputTokens, usage.estimated ? 1 : 0, new Date().toISOString());
}

/** Lo que gastó una tarea: el total y el de cada ronda (por número de ronda). */
export async function taskCost(ws: string, taskId: string): Promise<TaskCost & { rounds: Map<number, number> }> {
  const rows = (await db().prepare('SELECT round, cost_micros, estimated FROM crew_usage WHERE workspace_id = ? AND task_id = ?').all(ws, taskId)) as Array<{
    round: number;
    cost_micros: number;
    estimated: number;
  }>;
  const rounds = new Map<number, number>();
  let micros = 0;
  let estimated = false;
  for (const r of rows) {
    micros += Number(r.cost_micros) || 0;
    estimated ||= Number(r.estimated) === 1;
    rounds.set(Number(r.round) || 0, (Number(r.cost_micros) || 0) / 1_000_000);
  }
  return { usd: micros / 1_000_000, estimated, rounds };
}
