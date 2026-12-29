import { NextRequest, NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/api-auth';
import { ensureTicketPipelines } from '@/lib/crm-tickets';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Pipelines de tickets con sus etapas (para elegir pipelineId/stageId al crear o mover tickets). */
export async function GET(req: NextRequest) {
  const auth = await requireApiUser(req, 'crm:read');
  if ('res' in auth) return auth.res;
  const pipelines = await ensureTicketPipelines(auth.user.id);
  return NextResponse.json({
    pipelines: pipelines.map((p) => ({
      id: p.id,
      name: p.name,
      position: p.position,
      stages: p.stages.map((s) => ({ id: s.id, name: s.name, position: s.position, kind: s.kind })),
    })),
  });
}
