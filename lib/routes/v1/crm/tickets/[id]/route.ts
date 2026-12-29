import { NextRequest, NextResponse } from 'next/server';
import { apiViewer, guardWrite } from '@/lib/crm-record-access';
import { apiError, requireApiUser, type ApiKeyAuth } from '@/lib/api-auth';
import { apiScope, canSeeEntity, canSeeOwner } from '@/lib/crm-visibility';
import { deleteTicket, getTicket, maskTicketRefs, updateTicket } from '@/lib/crm-tickets';
import { ticketUpdateSchema } from '@/lib/crm-schema';
import { catchRef, cleanRow, CrmRefError, refErrorMessage, zodErrorCode } from '@/lib/crm-http';
import { apiFieldViewer, guardCustomWrite, hiddenFieldsFor, redactRow } from '@/lib/crm-field-perms';
import { auditRecordName, logCrmAuditApi, logRecordEditApi } from '@/lib/crm-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** El ticket si quien creó la key lo ve (owner y equipos); si no, null (404, como si no existiera). */
async function visibleTicket(auth: ApiKeyAuth, id: string) {
  const scope = await apiScope(auth);
  const ticket = await getTicket(auth.user.id, id, scope);
  if (!ticket || !canSeeOwner(scope, ticket.owner_id, auth.user.id)) return null;
  return ticket;
}

const notFound = () => apiError(404, 'not_found', 'Ticket not found.');

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const auth = await requireApiUser(req, 'crm:read');
  if ('res' in auth) return auth.res;
  const ticket = await visibleTicket(auth, id);
  if (!ticket) return notFound();
  return NextResponse.json(cleanRow(redactRow(ticket, await hiddenFieldsFor(apiFieldViewer(auth), 'tickets'))));
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const auth = await requireApiUser(req, 'crm:write');
  if ('res' in auth) return auth.res;
  const ticket = await visibleTicket(auth, id);
  if (!ticket) return notFound();
  // Lo ve pero no lo puede editar (CRM › Ajustes › Acceso): 403.
  const denied = await guardWrite(apiViewer(auth), 'edit', 'ticket', id, 'api');
  if (denied) return denied;
  const parsed = ticketUpdateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return apiError(400, zodErrorCode(parsed.error), 'The request body is not valid.');
  const scope = await apiScope(auth);
  const d = parsed.data;
  // Un asociado que la key no ve da el mismo error que uno que no existe.
  for (const [kind, refId] of [['contact', d.contactId], ['company', d.companyId], ['deal', d.dealId]] as const) {
    if (refId && !(await canSeeEntity(auth.user.id, kind, refId, scope))) return apiError(400, `invalid_${kind}`, 'A referenced record does not exist.');
  }
  const viewer = apiFieldViewer(auth);
  const guard = await guardCustomWrite(viewer, 'tickets', ticket.custom, d.custom);
  if (!guard.ok) return apiError(403, 'field_readonly', 'A property in the body is read-only for this key.');
  const updated = await catchRef(updateTicket(auth.user.id, id, { ...d, custom: guard.custom }));
  if (updated instanceof CrmRefError) return apiError(400, updated.code, refErrorMessage(updated.code));
  if (!updated) return notFound();
  await logRecordEditApi(auth, 'ticket', ticket, updated, Object.keys(d), req.headers);
  return NextResponse.json(cleanRow(redactRow(await maskTicketRefs(auth.user.id, updated, scope), await hiddenFieldsFor(viewer, 'tickets'))));
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const auth = await requireApiUser(req, 'crm:write');
  if ('res' in auth) return auth.res;
  if (!(await visibleTicket(auth, id))) return notFound();
  // Lo ve pero no lo puede borrar (CRM › Ajustes › Acceso): 403.
  const denied = await guardWrite(apiViewer(auth), 'delete', 'ticket', id, 'api');
  if (denied) return denied;
  const name = await auditRecordName(auth.user.id, 'ticket', id);
  await deleteTicket(auth.user.id, id, auth.user.email);
  await logCrmAuditApi(auth, 'delete.record', { entity: 'tickets', count: 1, target: name, headers: req.headers });
  return new NextResponse(null, { status: 204 });
}
