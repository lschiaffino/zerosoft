/**
 * Flow — forma pública (API v1) de flows y corridas, y la corrida por API.
 * La key actúa con la identidad y el rol de quien la creó: correr pide admin
 * (como en la app) y los datos de una corrida solo los ve la persona con cuyo
 * acceso corrió (canSeeRunData). Errores con el formato de la v1
 * ({ error: { code, message } }).
 */
import { z } from 'zod';
import { enqueueRun, getFlowRow, getRunWithSteps, kickFlowWorker, parseJson, type FlowListItem, type FlowRunDto, type FlowRunViewer, type FlowStepDto } from './flow';
import { executeRun } from './flow-engine';
import { triggerNode, type FlowGraph } from './flow-schema';
import { roleAtLeast, type TeamRole } from './teams';

/** Cuerpo de POST /api/v1/flows/:id/runs. */
export const flowApiRunSchema = z.object({
  input: z.record(z.string(), z.unknown()).optional(),
  wait: z.boolean().optional(),
});

/** Corridas por página en GET /api/v1/flows/:id/runs. */
export const FLOW_API_RUNS_MAX = 100;

export function apiFlowViewer(auth: { personId: string; role: TeamRole }): FlowRunViewer {
  return { personId: auth.personId, admin: roleAtLeast(auth.role, 'admin') };
}

/** Correr un flow por API: admins y owners, igual que "Probar flow" en la app. */
export function canRunFlowsApi(role: TeamRole): boolean {
  return roleAtLeast(role, 'admin');
}

export function toApiFlow(f: FlowListItem) {
  return {
    id: f.id,
    name: f.name,
    description: f.description,
    enabled: f.enabled,
    triggerType: f.triggerType,
    folderId: f.folderId,
    lastRun: f.lastRun,
    createdAt: f.createdAt,
    updatedAt: f.updatedAt,
  };
}

function toApiStep(s: FlowStepDto) {
  return {
    nodeId: s.nodeId,
    nodeType: s.nodeType,
    status: s.status,
    output: s.output,
    error: s.error,
    startedAt: s.startedAt,
    finishedAt: s.finishedAt,
  };
}

export function toApiFlowRun(r: FlowRunDto & { steps?: FlowStepDto[] }) {
  return {
    id: r.id,
    flowId: r.flowId,
    status: r.status,
    trigger: r.triggerType,
    input: r.input,
    error: r.error,
    stepCount: r.stepCount,
    held: r.held,
    dataHidden: r.dataHidden === true,
    createdAt: r.createdAt,
    startedAt: r.startedAt,
    finishedAt: r.finishedAt,
    ...(r.steps ? { steps: r.steps.map(toApiStep) } : {}),
  };
}

/**
 * Lo que recibe el flow como {{trigger.*}}. Con un trigger webhook, el cuerpo
 * va en {{trigger.body}} como si hubiera llegado por su URL (los pasos del
 * flow ya leen de ahí); con cualquier otro, tal cual.
 */
export function apiRunInput(graph: FlowGraph, input: Record<string, unknown>): Record<string, unknown> {
  if (triggerNode(graph)?.type === 'trigger.webhook') return { method: 'POST', body: input, query: {}, headers: {}, source: 'api' };
  return input;
}

export type ApiRunResult =
  | { ok: true; run: FlowRunDto & { steps: FlowStepDto[] } }
  | { ok: false; error: 'not_found' | 'disabled' | 'rate_limited' };

/**
 * Corre la versión publicada de un flow prendido. Por defecto queda en cola
 * (el worker la toma enseguida); con `wait` se ejecuta en el request. Como
 * "Probar flow": si quien la lanza no es quien creó el flow, corre con SU
 * acceso (nunca con el del dueño sobre datos que eligió otra persona).
 */
export async function startApiRun(
  workspaceId: string,
  flowId: string,
  input: Record<string, unknown>,
  viewer: FlowRunViewer,
  opts: { wait?: boolean } = {},
): Promise<ApiRunResult> {
  const row = await getFlowRow(workspaceId, flowId);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.enabled !== 1) return { ok: false, error: 'disabled' };
  const graph = parseJson<FlowGraph>(row.graph, { nodes: [], edges: [] });
  const runInput = apiRunInput(graph, input);
  const actAs = viewer.personId !== row.created_by ? viewer.personId : null;
  const runId = await enqueueRun(row, 'api', runInput, {
    ...(opts.wait ? { status: 'running' as const, lockMs: 5 * 60_000 } : {}),
    ...(actAs ? { capturedBy: actAs } : {}),
  });
  if (!runId) return { ok: false, error: 'rate_limited' };
  if (actAs) {
    const { getDb } = await import('./db');
    await getDb()
      .prepare('UPDATE flow_runs SET context = ? WHERE id = ?')
      .run(JSON.stringify({ graph, trigger: runInput, nodes: {}, actor: actAs }), runId);
  }
  if (opts.wait) await executeRun(runId);
  else kickFlowWorker();
  const run = await getRunWithSteps(workspaceId, runId, viewer);
  if (!run) return { ok: false, error: 'not_found' };
  return { ok: true, run };
}

const MESSAGES: Record<string, string> = {
  not_found: 'Flow not found.',
  disabled: 'This flow is off. Publish it and turn it on in the editor first.',
  rate_limited: 'The workspace reached its runs per hour. Try again later.',
};

const STATUS: Record<string, number> = { not_found: 404, disabled: 400, rate_limited: 429 };

export function flowApiErrorStatus(code: string): number {
  return STATUS[code] ?? 400;
}

export function flowApiMessage(code: string): string {
  return MESSAGES[code] ?? 'Could not run the flow.';
}
