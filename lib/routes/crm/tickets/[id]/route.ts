import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, type SessionUser } from '@/lib/session';
import { canSeeEntity, canSeeOwner, sessionScope } from '@/lib/crm-visibility';
import { deleteTicket, getTicket, maskTicketRefs, updateTicket } from '@/lib/crm-tickets';
import { ticketUpdateSchema } from '@/lib/crm-schema';
import { catchRef, crmError, CrmRefError, invalidBody, notFound, unauthorized } from '@/lib/crm-http';
import { guardCustomWrite, hiddenFieldsFor, redactRow, sessionFieldViewer } from '@/lib/crm-field-perms';
import { auditRecordName, logCrmAudit, logRecordEdit } from '@/lib/crm-audit';
import { guardWrite, recordWriteAccess, sessionViewer } from '@/lib/crm-record-access';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** El ticket si la persona lo ve (visibilidad por owner y equipos); si no, null (404, como si no existiera). */
async function visibleTicket(user: SessionUser, id: string) {
  const scope = await sessionScope(user);
  const ticket = await getTicket(user.id, id, scope);
  if (!ticket || !canSeeOwner(scope, ticket.owner_id, user.id)) return null;
  return ticket;
}

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const ticket = await visibleTicket(user, id);
  if (!ticket) return notFound();
  // Qué puede hacer con el ticket (la ficha y la vista previa quedan de solo lectura sin permiso de edición).
  const access = await recordWriteAccess(sessionViewer(user), 'ticket', id);
  return NextResponse.json({ ...redactRow(ticket, await hiddenFieldsFor(sessionFieldViewer(user), 'tickets')), access });
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const ticket = await visibleTicket(user, id);
  if (!ticket) return notFound();
  const denied = await guardWrite(sessionViewer(user), 'edit', 'ticket', id);
  if (denied) return denied;
  const parsed = ticketUpdateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const scope = await sessionScope(user);
  if (parsed.data.contactId && !(await canSeeEntity(user.id, 'contact', parsed.data.contactId, scope))) return notFound();
  if (parsed.data.companyId && !(await canSeeEntity(user.id, 'company', parsed.data.companyId, scope))) return notFound();
  if (parsed.data.dealId && !(await canSeeEntity(user.id, 'deal', parsed.data.dealId, scope))) return notFound();
  const viewer = sessionFieldViewer(user);
  const guard = await guardCustomWrite(viewer, 'tickets', ticket.custom, parsed.data.custom);
  if (!guard.ok) return crmError(403, 'field_readonly');
  const updated = await catchRef(updateTicket(user.id, id, { ...parsed.data, custom: guard.custom }));
  if (updated instanceof CrmRefError) return crmError(400, updated.code);
  if (!updated) return notFound();
  await logRecordEdit(user, 'ticket', ticket, updated, Object.keys(parsed.data), req.headers);
  return NextResponse.json(redactRow(await maskTicketRefs(user.id, updated, scope), await hiddenFieldsFor(viewer, 'tickets')));
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!(await visibleTicket(user, id))) return notFound();
  const denied = await guardWrite(sessionViewer(user), 'delete', 'ticket', id);
  if (denied) return denied;
  const name = await auditRecordName(user.id, 'ticket', id);
  await deleteTicket(user.id, id, user.actingUser?.email ?? user.email);
  await logCrmAudit(user, 'delete.record', { entity: 'tickets', count: 1, target: name, headers: req.headers });
  return new NextResponse(null, { status: 204 });
}
