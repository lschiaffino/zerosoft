import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin, realUserId } from '@/lib/session';
import { deleteWorkflow, getWorkflow, getWorkflowForViewer, updateWorkflow } from '@/lib/crm-workflows';
import { sessionFieldViewer } from '@/lib/crm-field-perms';
import { workflowUpdateSchema } from '@/lib/crm-workflows-schema';
import { CRITERIA_TRIGGER, redactActionsForMember } from '@/lib/crm-workflow-rules';
import { invalidBody, notFound, unauthorized, forbidden } from '@/lib/crm-http';
import { auditRecordName, logCrmAudit } from '@/lib/crm-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  // Un workflow que nombra un campo que la persona tiene oculto no existe para ella.
  const workflow = await getWorkflowForViewer(sessionFieldViewer(user), params.id);
  if (!workflow) return notFound();
  if (!isWorkspaceAdmin(user)) return NextResponse.json({ ...workflow, actions: redactActionsForMember(workflow.actions) });
  return NextResponse.json(workflow);
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();

  const body: unknown = await req.json().catch(() => null);
  const parsed = workflowUpdateSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);

  // "Cumple los criterios" necesita al menos un criterio, también contra lo guardado (W3).
  if (parsed.data.triggers || parsed.data.settings) {
    const current = await getWorkflow(user.id, params.id);
    if (!current) return notFound();
    const triggers = parsed.data.triggers ?? current.triggers;
    const filters = parsed.data.settings?.filters ?? current.settings.filters;
    if (triggers.some((t) => t.type === CRITERIA_TRIGGER) && !filters.length) {
      return NextResponse.json({ error: 'criteria_required' }, { status: 400 });
    }
  }
  const workflow = await updateWorkflow(user.id, params.id, parsed.data, realUserId(user));
  if (!workflow) return notFound();
  await logCrmAudit(user, 'settings.workflow_updated', { target: workflow.name, headers: req.headers });
  return NextResponse.json(workflow);
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  // Borrar configuración compartida del workspace: solo owner/admin.
  if (!isWorkspaceAdmin(user)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const name = await auditRecordName(user.id, 'workflow', params.id);
  if (!(await deleteWorkflow(user.id, params.id))) return notFound();
  await logCrmAudit(user, 'settings.workflow_deleted', { target: name, headers: req.headers });
  return new NextResponse(null, { status: 204 });
}
