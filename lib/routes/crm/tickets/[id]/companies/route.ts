import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, type SessionUser } from '@/lib/session';
import { canSeeEntity, canSeeOwner, sessionScope } from '@/lib/crm-visibility';
import { getTicket } from '@/lib/crm-tickets';
import { addTicketCompany, listTicketCompanies, removeTicketCompany, setPrimaryTicketCompany } from '@/lib/crm-ticket-companies';
import { catchRef, crmError, CrmRefError, invalidBody, notFound, unauthorized } from '@/lib/crm-http';
import { guardWrite, sessionViewer } from '@/lib/crm-record-access';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const companyId = z.string().trim().min(1).max(100);
const addSchema = z.object({
  companyId,
  /** true: queda como la empresa principal del ticket (la que ya lo era pasa a ser una de las demás). */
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
 * Empresas de un ticket (varias, como en HubSpot): la principal y las demás.
 * GET → { companies: [{ id, name, domain, primary }], hidden } con las que la persona ve; `hidden` cuenta las que no.
 */
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const found = await visibleTicket(user, id);
  if (!found) return notFound();
  return NextResponse.json(await listTicketCompanies(user.id, id, found.scope ?? undefined));
}

/** POST { companyId, primary? } asocia una empresa que la persona ve. La primera queda como principal. */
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
  if (!(await canSeeEntity(user.id, 'company', parsed.data.companyId, found.scope))) return notFound();
  const added = await catchRef(addTicketCompany(user.id, id, parsed.data.companyId));
  if (added instanceof CrmRefError) return crmError(400, added.code);
  if (!added) return notFound();
  if (parsed.data.primary) await setPrimaryTicketCompany(user.id, id, parsed.data.companyId);
  return NextResponse.json(await listTicketCompanies(user.id, id, found.scope ?? undefined), { status: added.added ? 201 : 200 });
}

/** DELETE ?companyId= quita una empresa del ticket. Si era la principal, asciende la más antigua de las demás. */
export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const found = await visibleTicket(user, id);
  if (!found) return notFound();
  const denied = await guardWrite(sessionViewer(user), 'edit', 'ticket', id);
  if (denied) return denied;
  const parsed = companyId.safeParse(req.nextUrl.searchParams.get('companyId') ?? '');
  if (!parsed.success) return invalidBody(parsed.error);
  // Quitar una que la persona no ve responde como si no estuviera (no confirma el vínculo).
  if (!(await canSeeEntity(user.id, 'company', parsed.data, found.scope))) return notFound();
  const removed = await removeTicketCompany(user.id, id, parsed.data);
  if (!removed) return notFound();
  return NextResponse.json(await listTicketCompanies(user.id, id, found.scope ?? undefined));
}
