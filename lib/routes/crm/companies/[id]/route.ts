import { NextRequest, NextResponse } from 'next/server';
import { guardWrite, recordWriteAccess, sessionViewer } from '@/lib/crm-record-access';
import { notifyOwnerAssigned, recordOwner } from '@/lib/crm-owner-notify';
import { guardRecordCustomWrite, hiddenFieldsFor, redactRecordDetail, redactRow, sessionFieldViewer } from '@/lib/crm-field-perms';
import { getCurrentUser, isWorkspaceAdmin, realUserId } from '@/lib/session';
import { lifecycleChangeBlock } from '@/lib/crm-object-rules';
import { deleteCompany, getCompany, updateCompany } from '@/lib/crm';
import { companyUpdateSchema } from '@/lib/crm-schema';
import { catchRef, crmError, CrmRefError, invalidBody, notFound, unauthorized, guardRecord } from '@/lib/crm-http';
import { sessionScope, scopeCompanyDetail, assertVisibleRefs } from '@/lib/crm-visibility';
import { maskDetailRefs, maskPrivateRef, PRIVATE_REFS, scopedCompanyDetail } from '@/lib/crm-record-scope';
import { auditRecordName, logCrmAudit, logRecordEdit, recordBeforeEdit } from '@/lib/crm-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const scope = await sessionScope(user);
  const hidden = await guardRecord(user.id, 'company', params.id, scope);
  if (hidden) return hidden;
  const detail = await getCompany(user.id, params.id);
  if (!detail) return notFound();
  const scoped = await maskDetailRefs(user.id, 'company', scopeCompanyDetail(detail, scope), scope);
  // Valor de deals, madres e hijas: solo lo que la persona ve; y sin campos ocultos en ningún registro.
  // Qué puede hacer con él (la vista previa deja las propiedades de solo lectura si no lo puede editar).
  const access = await recordWriteAccess(sessionViewer(user), 'company', params.id);
  return NextResponse.json({ ...(await redactRecordDetail(sessionFieldViewer(user), 'company', await scopedCompanyDetail(user.id, scoped, scope))), access });
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const scope = await sessionScope(user);
  const hidden = await guardRecord(user.id, 'company', params.id, scope);
  if (hidden) return hidden;
  // Lo ve pero no lo puede editar (CRM › Ajustes › Acceso): 403.
  const denied = await guardWrite(sessionViewer(user), 'edit', 'company', params.id);
  if (denied) return denied;

  const body: unknown = await req.json().catch(() => null);
  const parsed = companyUpdateSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);

  // Reglas del lifecycle (no saltear etapas, no volver atrás): las cumplen las personas sin rol de admin.
  if (parsed.data.lifecycleStage !== undefined && !isWorkspaceAdmin(user)) {
    const block = await lifecycleChangeBlock(user.id, 'company', params.id, parsed.data.lifecycleStage);
    if (block) return crmError(409, block);
  }

  const fieldViewer = sessionFieldViewer(user);
  const fp = await guardRecordCustomWrite(fieldViewer, 'company', params.id, parsed.data.custom);
  if (!fp.ok) return crmError(403, 'field_readonly');
  // No se vincula un registro que la persona no ve (mismo error que un id que no existe).
  const refsHidden = await catchRef(assertVisibleRefs(user.id, parsed.data, await sessionScope(user)));
  if (refsHidden instanceof CrmRefError) return crmError(400, refsHidden.code);
  const ownerBefore = parsed.data.ownerId !== undefined ? await recordOwner(user.id, 'company', params.id) : undefined;
  const before = await recordBeforeEdit(user.id, 'company', params.id);
  const company = await catchRef(updateCompany(user.id, params.id, { ...parsed.data, custom: fp.custom }, undefined, user.actingUser?.email ?? user.email));
  if (company instanceof CrmRefError) return crmError(400, company.code);
  if (!company) return notFound();
  if (before) await logRecordEdit(user, 'company', before, company, Object.keys(parsed.data), req.headers);
  if (parsed.data.ownerId !== undefined) {
    const actor = user.actingUser ?? user;
    await notifyOwnerAssigned({ workspaceId: user.id, entity: 'company', recordId: params.id, before: ownerBefore, after: parsed.data.ownerId, actor: { id: realUserId(user), name: actor.name, email: actor.email } });
  }
  // La madre que la persona no ve no sale ni por id.
  const shown = (await maskPrivateRef(user.id, company, [PRIVATE_REFS.parent()], scope))!;
  return NextResponse.json(redactRow(shown, await hiddenFieldsFor(fieldViewer, 'companies')));
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const scope = await sessionScope(user);
  const hidden = await guardRecord(user.id, 'company', params.id, scope);
  if (hidden) return hidden;
  // Lo ve pero no lo puede borrar (CRM › Ajustes › Acceso): 403.
  const denied = await guardWrite(sessionViewer(user), 'delete', 'company', params.id);
  if (denied) return denied;
  const name = await auditRecordName(user.id, 'company', params.id);
  if (!(await deleteCompany(user.id, params.id, user.actingUser?.email ?? user.email))) return notFound();
  await logCrmAudit(user, 'delete.record', { entity: 'companies', count: 1, target: name, headers: req.headers });
  return new NextResponse(null, { status: 204 });
}
