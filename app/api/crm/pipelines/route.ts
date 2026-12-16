import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { createPipeline, listPipelinesWithStages } from '@/lib/crm';
import { pipelineCreateSchema } from '@/lib/crm-schema';
import { forbidden, invalidBody, unauthorized } from '@/lib/crm-http';
import { hiddenFieldsFor, sessionFieldViewer } from '@/lib/crm-field-perms';
import { redactStagesFor } from '@/lib/crm-stage-move';
import { createStageIdsFor } from '@/lib/crm-pipeline-rules';
import { sessionScope } from '@/lib/crm-visibility';
import { logCrmAudit } from '@/lib/crm-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  // Lo que pide cada etapa, sin nombrar campos que la persona tiene ocultos.
  const hidden = await hiddenFieldsFor(sessionFieldViewer(user), 'deals');
  const admin = isWorkspaceAdmin(user);
  const rows = (await listPipelinesWithStages(user.id, await sessionScope(user))).map((p) => ({
    ...p,
    stages: redactStagesFor(p.stages, hidden),
    // Dónde puede crear deals quien mira (null: en cualquier etapa).
    createStageIds: createStageIdsFor(p, admin),
  }));
  return NextResponse.json({ rows });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  // Crear pipelines es configuración del workspace: solo owners y admins, como en HubSpot.
  if (!isWorkspaceAdmin(user)) return forbidden();

  const body: unknown = await req.json().catch(() => null);
  const parsed = pipelineCreateSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);

  const pipeline = await createPipeline(user.id, parsed.data.name);
  await logCrmAudit(user, 'settings.pipeline_created', { entity: 'deals', target: parsed.data.name, headers: req.headers });
  return NextResponse.json(pipeline, { status: 201 });
}
