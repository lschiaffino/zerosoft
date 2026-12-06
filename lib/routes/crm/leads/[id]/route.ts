import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, type SessionUser } from '@/lib/session';
import { canSeeEntity, canSeeOwner, sessionScope } from '@/lib/crm-visibility';
import { deleteLead, getLead, maskLeadRefs, updateLead } from '@/lib/crm-leads';
import { leadUpdateSchema } from '@/lib/crm-schema';
import { catchRef, crmError, CrmRefError, invalidBody, notFound, unauthorized } from '@/lib/crm-http';
import { guardCustomWrite, hiddenFieldsFor, redactRow, sessionFieldViewer } from '@/lib/crm-field-perms';
import { notifyFollowers } from '@/lib/crm-follows';
import { requestLocale } from '@/lib/request-locale';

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
  return NextResponse.json(redactRow(lead, await hiddenFieldsFor(sessionFieldViewer(user), 'leads')));
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const lead = await visibleLead(user, id);
  if (!lead) return notFound();
  const parsed = leadUpdateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const scope = await sessionScope(user);
  if (parsed.data.contactId && !(await canSeeEntity(user.id, 'contact', parsed.data.contactId, scope))) return notFound();
  if (parsed.data.companyId && !(await canSeeEntity(user.id, 'company', parsed.data.companyId, scope))) return notFound();
  const viewer = sessionFieldViewer(user);
  const guard = await guardCustomWrite(viewer, 'leads', lead.custom, parsed.data.custom);
  if (!guard.ok) return crmError(403, 'field_readonly');
  const updated = await catchRef(updateLead(user.id, id, { ...parsed.data, custom: guard.custom }));
  if (updated instanceof CrmRefError) return crmError(400, updated.code);
  if (!updated) return notFound();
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

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!(await visibleLead(user, id))) return notFound();
  await deleteLead(user.id, id);
  return new NextResponse(null, { status: 204 });
}
