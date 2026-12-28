import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { deletePipeline, renamePipeline, setPipelineAccess, setPipelineCloseDateAuto, setPipelineCloseDateClearOnReopen, setPipelineRules } from '@/lib/crm';
import { pipelineRenameSchema } from '@/lib/crm-schema';
import { crmError, invalidBody, notFound, unauthorized } from '@/lib/crm-http';
import { logCrmAudit } from '@/lib/crm-audit';
import { getDb } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const body: unknown = await req.json().catch(() => null);
  const parsed = pipelineRenameSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);

  const { name, skipRule, backRule, createRule, editRule, accessRule, closeDateAuto, closeDateClearOnReopen } = parsed.data;
  // Renombrar el pipeline y cambiar sus reglas es configuración compartida: solo owners y admins, como en HubSpot.
  if (!isWorkspaceAdmin(user)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  let pipeline = name !== undefined ? await renamePipeline(user.id, params.id, name) : null;
  if (name !== undefined && !pipeline) return notFound();
  if (skipRule || backRule || createRule || editRule) {
    pipeline = await setPipelineRules(user.id, params.id, {
      ...(skipRule ? { skip: skipRule } : {}),
      ...(backRule ? { back: backRule } : {}),
      ...(createRule ? { create: createRule } : {}),
      ...(editRule ? { edit: editRule } : {}),
    });
  }
  // Quién ve el pipeline (null = todos): personas y equipos de venta del workspace.
  if (accessRule !== undefined) pipeline = await setPipelineAccess(user.id, params.id, accessRule);
  if (closeDateAuto !== undefined) pipeline = await setPipelineCloseDateAuto(user.id, params.id, closeDateAuto);
  if (closeDateClearOnReopen !== undefined) pipeline = await setPipelineCloseDateClearOnReopen(user.id, params.id, closeDateClearOnReopen);
  if (!pipeline) return notFound();
  await logCrmAudit(user, 'settings.pipeline_updated', { entity: 'deals', target: (pipeline as { name?: string }).name ?? '', headers: req.headers });
  return NextResponse.json(pipeline);
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  // Borrar configuración compartida del workspace: solo owner/admin.
  if (!isWorkspaceAdmin(user)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const before = (await getDb().prepare('SELECT name FROM crm_pipelines WHERE id = ? AND user_id = ?').get(params.id, user.id)) as { name: string } | undefined;
  const result = await deletePipeline(user.id, params.id);
  if (!result.ok) {
    if (result.reason === 'not_empty') return crmError(409, 'pipeline_not_empty');
    return notFound();
  }
  await logCrmAudit(user, 'settings.pipeline_deleted', { entity: 'deals', target: before?.name ?? '', headers: req?.headers });
  return new NextResponse(null, { status: 204 });
}
