import { NextResponse } from 'next/server';
import { apiError, requireApiUser } from '@/lib/api-auth';
import { getRunWithSteps } from '@/lib/flow';
import { apiFlowViewer, toApiFlowRun } from '@/lib/flow-api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Estado de una corrida con sus pasos (para consultar las que quedaron en cola). */
export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  const auth = await requireApiUser(req, 'flows:run');
  if ('res' in auth) return auth.res;
  const { id } = await props.params;
  const run = await getRunWithSteps(auth.user.id, id, apiFlowViewer(auth));
  if (!run) return apiError(404, 'not_found', 'Run not found.');
  return NextResponse.json({ run: toApiFlowRun(run) });
}
