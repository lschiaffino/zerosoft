import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { deletePipeline, renamePipeline, setPipelineAccess, setPipelineRules } from '@/lib/crm';
import { pipelineRenameSchema } from '@/lib/crm-schema';
import { crmError, invalidBody, notFound, unauthorized } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const body: unknown = await req.json().catch(() => null);
  const parsed = pipelineRenameSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);

  const { name, skipRule, backRule, createRule, editRule, accessRule } = parsed.data;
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
  if (!pipeline) return notFound();
  return NextResponse.json(pipeline);
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  // Borrar configuración compartida del workspace: solo owner/admin.
  if (!isWorkspaceAdmin(user)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const result = await deletePipeline(user.id, params.id);
  if (!result.ok) {
    if (result.reason === 'not_empty') return crmError(409, 'pipeline_not_empty');
    return notFound();
  }
  return new NextResponse(null, { status: 204 });
}
