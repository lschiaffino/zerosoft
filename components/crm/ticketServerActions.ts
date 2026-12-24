'use server';

import { getCurrentUser } from '@/lib/session';
import { canSeeEntity, canSeeOwner, sessionScope } from '@/lib/crm-visibility';
import { getTicket, updateTicket } from '@/lib/crm-tickets';
import { CrmRefError } from '@/lib/crm-refs';
import { canWriteRecord, sessionViewer } from '@/lib/crm-record-access';

type Kind = 'contact' | 'company' | 'deal';

/**
 * Contacto, empresa y negocio del ticket desde su ficha (server actions de
 * AssociationPanel). El ticket y el registro tienen que verse, y el ticket
 * poder editarse (lib/crm-record-access.ts).
 */
async function setRef(ticketId: string, kind: Kind, id: string | null) {
  const user = await getCurrentUser();
  if (!user) throw new Error('unauthorized');
  const scope = await sessionScope(user);
  const ticket = await getTicket(user.id, ticketId);
  if (!ticket || !canSeeOwner(scope, ticket.owner_id, user.id)) throw new Error('not_found');
  if (id && !(await canSeeEntity(user.id, kind, id, scope))) throw new Error('not_found');
  if (!(await canWriteRecord(sessionViewer(user), 'edit', 'ticket', ticketId))) return { error: 'edit_not_allowed' };
  try {
    await updateTicket(user.id, ticketId, kind === 'contact' ? { contactId: id } : kind === 'company' ? { companyId: id } : { dealId: id });
  } catch (e) {
    if (e instanceof CrmRefError) return { error: e.code };
    throw e;
  }
}

export async function setTicketContact(ticketId: string, contactId: string) {
  return setRef(ticketId, 'contact', contactId);
}

export async function clearTicketContact(ticketId: string) {
  return setRef(ticketId, 'contact', null);
}

export async function setTicketCompany(ticketId: string, companyId: string) {
  return setRef(ticketId, 'company', companyId);
}

export async function clearTicketCompany(ticketId: string) {
  return setRef(ticketId, 'company', null);
}

export async function setTicketDeal(ticketId: string, dealId: string) {
  return setRef(ticketId, 'deal', dealId);
}

export async function clearTicketDeal(ticketId: string) {
  return setRef(ticketId, 'deal', null);
}
