import { NextResponse } from 'next/server';
import { apiError, requireApiUser } from '@/lib/api-auth';
import { getFlowRow, listRuns } from '@/lib/flow';
import {
  apiFlowViewer,
  canRunFlowsApi,
  FLOW_API_RUNS_MAX,
  flowApiErrorStatus,
  flowApiMessage,
  flowApiRunSchema,
  startApiRun,
  toApiFlowRun,
} from '@/lib/flow-api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Con wait: la corrida entera dentro del request (como "Probar flow").
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

/** Últimas corridas del flow (hasta 100, con ?limit=). Sin los datos de las que corrieron con el acceso de otra persona. */
export async function GET(req: Request, props: Ctx) {
  const auth = await requireApiUser(req, 'flows:run');
  if ('res' in auth) return auth.res;
  const { id } = await props.params;
  if (!(await getFlowRow(auth.user.id, id))) return apiError(404, 'not_found', flowApiMessage('not_found'));
  const raw = Number(new URL(req.url).searchParams.get('limit') ?? 30);
  const limit = Number.isFinite(raw) ? Math.min(Math.max(Math.trunc(raw), 1), FLOW_API_RUNS_MAX) : 30;
  const runs = await listRuns(auth.user.id, id, limit, apiFlowViewer(auth));
  return NextResponse.json({ runs: runs.map((r) => toApiFlowRun(r)) });
}

/**
 * Corre la versión publicada del flow con `input` como {{trigger.*}}. Por
 * defecto queda en cola y responde 202 (se consulta en GET
 * /api/v1/flows/runs/:id); con "wait": true responde con el resultado.
 */
export async function POST(req: Request, props: Ctx) {
  const auth = await requireApiUser(req, 'flows:run');
  if ('res' in auth) return auth.res;
  const { id } = await props.params;
  if (!canRunFlowsApi(auth.role)) return apiError(403, 'forbidden', 'Running flows requires a workspace admin.');
  const parsed = flowApiRunSchema.safeParse((await req.json().catch(() => ({}))) ?? {});
  if (!parsed.success) return apiError(400, 'invalid_input', 'Body must be { "input"?: object, "wait"?: boolean }.');
  const res = await startApiRun(auth.user.id, id, parsed.data.input ?? {}, apiFlowViewer(auth), { wait: parsed.data.wait === true });
  if (!res.ok) return apiError(flowApiErrorStatus(res.error), res.error, flowApiMessage(res.error));
  const done = res.run.status === 'success' || res.run.status === 'failed';
  return NextResponse.json({ run: toApiFlowRun(res.run) }, { status: done ? 200 : 202 });
}
