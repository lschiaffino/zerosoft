import { NextRequest, NextResponse } from 'next/server';
import { guardWrite, recordWriteAccess, sessionViewer } from '@/lib/crm-record-access';
import { getCurrentUser, isWorkspaceAdmin, realUserId, type SessionUser } from '@/lib/session';
import { leadChangeBlock } from '@/lib/crm-object-rules';
import { canSeeEntity, canSeeOwner, sessionScope } from '@/lib/crm-visibility';
import { deleteLead, getLead, maskLeadRefs, updateLead } from '@/lib/crm-leads';
import { listLeadAssoc } from '@/lib/crm-lead-assoc';
import { leadUpdateSchema } from '@/lib/crm-schema';
import { catchRef, crmError, CrmRefError, invalidBody, notFound, unauthorized } from '@/lib/crm-http';
import { guardCustomWrite, hiddenFieldsFor, redactRow, sessionFieldViewer } from '@/lib/crm-field-perms';
import { notifyFollowers } from '@/lib/crm-follows';
import { requestLocale } from '@/lib/request-locale';
import { auditRecordName, logCrmAudit, logRecordEdit } from '@/lib/crm-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function visibleLead(user: SessionUser, id: string) {
  const scope = await sessionScope(user);
  const lead = await getLead(user.id, id, scope);
  if (!lead || !canSeeOwner(scope, lead.owner_id, user.id)) return null;
  return lead;
}

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const lead = await visibleLead(user, id);
  if (!lead) return notFound();
  // Qué puede hacer con él (la vista previa deja las propiedades de solo lectura si no lo puede editar).
  const access = await recordWriteAccess(sessionViewer(user), 'lead', id);
  // Todos sus contactos y empresas (el principal y los demás, lib/crm-lead-assoc.ts), solo los que la persona ve.
  const scope = await sessionScope(user);
  const [contacts, companies] = await Promise.all([listLeadAssoc(user.id, id, 'contact', scope ?? undefined), listLeadAssoc(user.id, id, 'company', scope ?? undefined)]);
  return NextResponse.json({ ...redactRow(lead, await hiddenFieldsFor(sessionFieldViewer(user), 'leads')), access, associations: { contacts, companies } });
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const lead = await visibleLead(user, id);
  if (!lead) return notFound();
  // Lo ve pero no lo puede editar (CRM › Ajustes › Acceso): 403.
  const denied = await guardWrite(sessionViewer(user), 'edit', 'lead', id);
  if (denied) return denied;
  const parsed = leadUpdateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  // Reglas del pipeline de leads (lib/crm-object-rules.ts): las cumplen las personas sin rol de admin.
  if (!isWorkspaceAdmin(user)) {
    const block = await leadChangeBlock(user.id, lead.stage_id, parsed.data.stageId, realUserId(user));
    if (block) return crmError(block === 'lead_stage_locked' ? 403 : 409, block);
  }
  const scope = await sessionScope(user);
  if (parsed.data.contactId && !(await canSeeEntity(user.id, 'contact', parsed.data.contactId, scope))) return notFound();
  if (parsed.data.companyId && !(await canSeeEntity(user.id, 'company', parsed.data.companyId, scope))) return notFound();
  const viewer = sessionFieldViewer(user);
  const guard = await guardCustomWrite(viewer, 'leads', lead.custom, parsed.data.custom);
  if (!guard.ok) return crmError(403, 'field_readonly');
  const updated = await catchRef(updateLead(user.id, id, { ...parsed.data, custom: guard.custom }));
  if (updated instanceof CrmRefError) return crmError(400, updated.code);
  if (!updated) return notFound();
  await logRecordEdit(user, 'lead', lead, updated, Object.keys(parsed.data), req.headers);
  // Quienes siguen el lead: aviso del cambio de etapa (no a quien lo movió).
  if (updated.stage_id !== lead.stage_id) {
    const stage = (await getLead(user.id, id))?.stage_name ?? '';
    await notifyFollowers({
      workspaceId: user.id,
      actor: user.actingUser ?? user,
      event: { kind: 'stage', record: { entity: 'lead', id }, stageName: stage },
      locale: requestLocale(req.cookies.get('NEXT_LOCALE')?.value, req.headers.get('accept-language')),
    }).catch(() => null);
  }
  return NextResponse.json(redactRow(await maskLeadRefs(user.id, updated, scope), await hiddenFieldsFor(viewer, 'leads')));
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const lead = await visibleLead(user, id);
  if (!lead) return notFound();
  // Lo ve pero no lo puede borrar (CRM › Ajustes › Acceso): 403.
  const denied = await guardWrite(sessionViewer(user), 'delete', 'lead', id);
  if (denied) return denied;
  // "Limitar quién edita leads en estas etapas": tampoco los borra.
  if (!isWorkspaceAdmin(user) && (await leadChangeBlock(user.id, lead.stage_id, null, realUserId(user)))) return crmError(403, 'lead_stage_locked');
  const name = await auditRecordName(user.id, 'lead', id);
  await deleteLead(user.id, id, user.actingUser?.email ?? user.email);
  await logCrmAudit(user, 'delete.record', { entity: 'leads', count: 1, target: name, headers: req.headers });
  return new NextResponse(null, { status: 204 });
}
