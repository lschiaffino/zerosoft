import { NextRequest, NextResponse } from 'next/server';
import { guardWrite, recordWriteAccess, sessionViewer } from '@/lib/crm-record-access';
import { notifyOwnerAssigned, recordOwner } from '@/lib/crm-owner-notify';
import { guardRecordCustomWrite, hiddenFieldsFor, redactRecordDetail, redactRow, sessionFieldViewer } from '@/lib/crm-field-perms';
import { getCurrentUser, isWorkspaceAdmin, realUserId } from '@/lib/session';
import { dealIdStageLocked, deleteDeal, getDeal, updateDeal } from '@/lib/crm';
import { dealUpdateSchema } from '@/lib/crm-schema';
import { catchRef, crmError, CrmRefError, invalidBody, notFound, unauthorized, guardRecord } from '@/lib/crm-http';
import { sessionScope, scopeDealDetail, assertVisibleRefs } from '@/lib/crm-visibility';
import { maskDetailRefs } from '@/lib/crm-record-scope';
import { auditRecordName, logCrmAudit, logRecordEdit, recordBeforeEdit } from '@/lib/crm-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const scope = await sessionScope(user);
  const hidden = await guardRecord(user.id, 'deal', params.id, scope);
  if (hidden) return hidden;
  const detail = await getDeal(user.id, params.id);
  if (!detail) return notFound();
  const scoped = await maskDetailRefs(user.id, 'deal', scopeDealDetail(detail, scope), scope);
  // Sin campos ocultos ni en el registro ni en sus asociados.
  // Qué puede hacer con él (la vista previa deja las propiedades de solo lectura si no lo puede editar).
  const access = await recordWriteAccess(sessionViewer(user), 'deal', params.id);
  return NextResponse.json({ ...(await redactRecordDetail(sessionFieldViewer(user), 'deal', scoped)), access });
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const scope = await sessionScope(user);
  const hidden = await guardRecord(user.id, 'deal', params.id, scope);
  if (hidden) return hidden;
  // Lo ve pero no lo puede editar (CRM › Ajustes › Acceso): 403.
  const denied = await guardWrite(sessionViewer(user), 'edit', 'deal', params.id);
  if (denied) return denied;

  // "Limitar quién edita deals en estas etapas": los demás ven el deal, no lo cambian.
  if (!isWorkspaceAdmin(user) && (await dealIdStageLocked(user.id, params.id, realUserId(user)))) return crmError(403, 'stage_locked');

  const body: unknown = await req.json().catch(() => null);
  const parsed = dealUpdateSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);

  const fieldViewer = sessionFieldViewer(user);
  const fp = await guardRecordCustomWrite(fieldViewer, 'deal', params.id, parsed.data.custom);
  if (!fp.ok) return crmError(403, 'field_readonly');
  // No se vincula un registro que la persona no ve (mismo error que un id que no existe).
  const refsHidden = await catchRef(assertVisibleRefs(user.id, parsed.data, await sessionScope(user)));
  if (refsHidden instanceof CrmRefError) return crmError(400, refsHidden.code);
  const ownerBefore = parsed.data.ownerId !== undefined ? await recordOwner(user.id, 'deal', params.id) : undefined;
  const before = await recordBeforeEdit(user.id, 'deal', params.id);
  const deal = await catchRef(updateDeal(user.id, params.id, { ...parsed.data, custom: fp.custom }, user.actingUser?.email ?? user.email));
  if (deal instanceof CrmRefError) return crmError(400, deal.code);
  if (!deal) return notFound();
  if (before) await logRecordEdit(user, 'deal', before, deal, Object.keys(parsed.data), req.headers);
  if (parsed.data.ownerId !== undefined) {
    const actor = user.actingUser ?? user;
    await notifyOwnerAssigned({ workspaceId: user.id, entity: 'deal', recordId: params.id, before: ownerBefore, after: parsed.data.ownerId, actor: { id: realUserId(user), name: actor.name, email: actor.email } });
  }
  return NextResponse.json(redactRow(deal, await hiddenFieldsFor(fieldViewer, 'deals')));
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const scope = await sessionScope(user);
  const hidden = await guardRecord(user.id, 'deal', params.id, scope);
  if (hidden) return hidden;
  // Lo ve pero no lo puede borrar (CRM › Ajustes › Acceso): 403.
  const denied = await guardWrite(sessionViewer(user), 'delete', 'deal', params.id);
  if (denied) return denied;
  if (!isWorkspaceAdmin(user) && (await dealIdStageLocked(user.id, params.id, realUserId(user)))) return crmError(403, 'stage_locked');
  const name = await auditRecordName(user.id, 'deal', params.id);
  if (!(await deleteDeal(user.id, params.id, user.actingUser?.email ?? user.email))) return notFound();
  await logCrmAudit(user, 'delete.record', { entity: 'deals', count: 1, target: name, headers: req.headers });
  return new NextResponse(null, { status: 204 });
}
