import { NextRequest, NextResponse } from 'next/server';
import { guardWrite, recordWriteAccess, sessionViewer } from '@/lib/crm-record-access';
import { notifyOwnerAssigned, recordOwner } from '@/lib/crm-owner-notify';
import { guardRecordCustomWrite, hiddenFieldsFor, redactRecordDetail, redactRow, sessionFieldViewer } from '@/lib/crm-field-perms';
import { getCurrentUser, isWorkspaceAdmin, realUserId } from '@/lib/session';
import { lifecycleChangeBlock } from '@/lib/crm-object-rules';
import { deleteContact, getContact, updateContact } from '@/lib/crm';
import { contactUpdateSchema } from '@/lib/crm-schema';
import { catchContactWrite, catchRef, crmError, CrmRefError, emailTakenResponse, invalidBody, notFound, unauthorized, guardRecord } from '@/lib/crm-http';
import { ContactEmailTakenError } from '@/lib/crm-contact-email';
import { sessionScope, scopeContactDetail, assertVisibleRefs } from '@/lib/crm-visibility';
import { maskDetailRefs, maskPrivateRef, PRIVATE_REFS } from '@/lib/crm-record-scope';
import { auditRecordName, logCrmAudit, logRecordEdit, recordBeforeEdit } from '@/lib/crm-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const scope = await sessionScope(user);
  const hidden = await guardRecord(user.id, 'contact', params.id, scope);
  if (hidden) return hidden;
  const detail = await getContact(user.id, params.id);
  if (!detail) return notFound();
  // La empresa primaria o la madre de una empresa que la persona no ve no salen ni por id.
  const scoped = await maskDetailRefs(user.id, 'contact', scopeContactDetail(detail, scope), scope);
  // Sin campos ocultos ni en el registro ni en sus asociados.
  // Qué puede hacer con él (la vista previa deja las propiedades de solo lectura si no lo puede editar).
  const access = await recordWriteAccess(sessionViewer(user), 'contact', params.id);
  return NextResponse.json({ ...(await redactRecordDetail(sessionFieldViewer(user), 'contact', scoped)), access });
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const scope = await sessionScope(user);
  const hidden = await guardRecord(user.id, 'contact', params.id, scope);
  if (hidden) return hidden;
  // Lo ve pero no lo puede editar (CRM › Ajustes › Acceso): 403.
  const denied = await guardWrite(sessionViewer(user), 'edit', 'contact', params.id);
  if (denied) return denied;

  const body: unknown = await req.json().catch(() => null);
  const parsed = contactUpdateSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);

  // Reglas del lifecycle (no saltear etapas, no volver atrás): las cumplen las personas sin rol de admin.
  if (parsed.data.lifecycleStage !== undefined && !isWorkspaceAdmin(user)) {
    const block = await lifecycleChangeBlock(user.id, 'contact', params.id, parsed.data.lifecycleStage);
    if (block) return crmError(409, block);
  }

  const fieldViewer = sessionFieldViewer(user);
  const fp = await guardRecordCustomWrite(fieldViewer, 'contact', params.id, parsed.data.custom);
  if (!fp.ok) return crmError(403, 'field_readonly');
  // No se vincula un registro que la persona no ve (mismo error que un id que no existe).
  const refsHidden = await catchRef(assertVisibleRefs(user.id, parsed.data, await sessionScope(user)));
  if (refsHidden instanceof CrmRefError) return crmError(400, refsHidden.code);
  const ownerBefore = parsed.data.ownerId !== undefined ? await recordOwner(user.id, 'contact', params.id) : undefined;
  const before = await recordBeforeEdit(user.id, 'contact', params.id);
  const contact = await catchContactWrite(updateContact(user.id, params.id, { ...parsed.data, custom: fp.custom }, undefined, user.actingUser?.email ?? user.email, { linkScope: scope }));
  if (contact instanceof CrmRefError) return crmError(400, contact.code);
  if (contact instanceof ContactEmailTakenError) return emailTakenResponse(contact, scope);
  if (!contact) return notFound();
  if (before) await logRecordEdit(user, 'contact', before, contact, Object.keys(parsed.data), req.headers);
  if (parsed.data.ownerId !== undefined) {
    const actor = user.actingUser ?? user;
    await notifyOwnerAssigned({ workspaceId: user.id, entity: 'contact', recordId: params.id, before: ownerBefore, after: parsed.data.ownerId, actor: { id: realUserId(user), name: actor.name, email: actor.email } });
  }
  const shown = (await maskPrivateRef(user.id, contact, [PRIVATE_REFS.company([])], await sessionScope(user)))!;
  return NextResponse.json(redactRow(shown, await hiddenFieldsFor(fieldViewer, 'contacts')));
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const scope = await sessionScope(user);
  const hidden = await guardRecord(user.id, 'contact', params.id, scope);
  if (hidden) return hidden;
  // Lo ve pero no lo puede borrar (CRM › Ajustes › Acceso): 403.
  const denied = await guardWrite(sessionViewer(user), 'delete', 'contact', params.id);
  if (denied) return denied;
  const name = await auditRecordName(user.id, 'contact', params.id);
  if (!(await deleteContact(user.id, params.id, user.actingUser?.email ?? user.email))) return notFound();
  await logCrmAudit(user, 'delete.record', { entity: 'contacts', count: 1, target: name, headers: req.headers });
  return new NextResponse(null, { status: 204 });
}
