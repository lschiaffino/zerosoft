import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, type SessionUser } from '@/lib/session';
import { canSeeEntity, canSeeOwner, sessionScope } from '@/lib/crm-visibility';
import { getTicket } from '@/lib/crm-tickets';
import { addTicketContact, listTicketContacts, removeTicketContact, setPrimaryTicketContact } from '@/lib/crm-ticket-contacts';
import { catchRef, crmError, CrmRefError, invalidBody, notFound, unauthorized } from '@/lib/crm-http';
import { guardWrite, sessionViewer } from '@/lib/crm-record-access';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const contactId = z.string().trim().min(1).max(100);
const addSchema = z.object({
  contactId,
  /** true: queda como el contacto principal del ticket (el que ya lo era pasa a ser uno de los demás). */
  primary: z.boolean().optional(),
});

/** El ticket si la persona lo ve (visibilidad por owner y equipos); si no, null (404, como si no existiera). */
async function visibleTicket(user: SessionUser, id: string) {
  const scope = await sessionScope(user);
  const ticket = await getTicket(user.id, id, scope);
  if (!ticket || !canSeeOwner(scope, ticket.owner_id, user.id)) return null;
  return { ticket, scope };
}

/**
 * Contactos de un ticket (varios, como en HubSpot): el principal y los demás.
 * GET → { contacts: [{ id, name, email, primary }], hidden } con los que la persona ve; `hidden` cuenta los que no.
 */
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const found = await visibleTicket(user, id);
  if (!found) return notFound();
  return NextResponse.json(await listTicketContacts(user.id, id, found.scope ?? undefined));
}

/** POST { contactId, primary? } asocia un contacto que la persona ve. El primero queda como principal. */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const found = await visibleTicket(user, id);
  if (!found) return notFound();
  const denied = await guardWrite(sessionViewer(user), 'edit', 'ticket', id);
  if (denied) return denied;
  const parsed = addSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  if (!(await canSeeEntity(user.id, 'contact', parsed.data.contactId, found.scope))) return notFound();
  const added = await catchRef(addTicketContact(user.id, id, parsed.data.contactId));
  if (added instanceof CrmRefError) return crmError(400, added.code);
  if (!added) return notFound();
  if (parsed.data.primary) await setPrimaryTicketContact(user.id, id, parsed.data.contactId);
  return NextResponse.json(await listTicketContacts(user.id, id, found.scope ?? undefined), { status: added.added ? 201 : 200 });
}

/** DELETE ?contactId= quita un contacto del ticket. Si era el principal, asciende el más antiguo de los demás. */
export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const found = await visibleTicket(user, id);
  if (!found) return notFound();
  const denied = await guardWrite(sessionViewer(user), 'edit', 'ticket', id);
  if (denied) return denied;
  const parsed = contactId.safeParse(req.nextUrl.searchParams.get('contactId') ?? '');
  if (!parsed.success) return invalidBody(parsed.error);
  // Quitar uno que la persona no ve responde como si no estuviera (no confirma el vínculo).
  if (!(await canSeeEntity(user.id, 'contact', parsed.data, found.scope))) return notFound();
  const removed = await removeTicketContact(user.id, id, parsed.data);
  if (!removed) return notFound();
  return NextResponse.json(await listTicketContacts(user.id, id, found.scope ?? undefined));
}
