'use server';

import { getCurrentUser } from '@/lib/session';
import { canSeeEntity, canSeeOwner, sessionScope } from '@/lib/crm-visibility';
import { getTicket, updateTicket } from '@/lib/crm-tickets';
import { addTicketContact, removeTicketContact, setPrimaryTicketContact } from '@/lib/crm-ticket-contacts';
import { addTicketCompany, removeTicketCompany, setPrimaryTicketCompany } from '@/lib/crm-ticket-companies';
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

/**
 * Contactos del ticket (varios, como en HubSpot): agregar uno y quitar uno. El ticket tiene que verse y poder
 * editarse. Agregar pide ver el contacto; quitar uno que la persona no ve no hace nada (no confirma el vínculo).
 */
async function changeContact(ticketId: string, contactId: string, change: 'add' | 'remove' | 'primary') {
  const user = await getCurrentUser();
  if (!user) throw new Error('unauthorized');
  const scope = await sessionScope(user);
  const ticket = await getTicket(user.id, ticketId);
  if (!ticket || !canSeeOwner(scope, ticket.owner_id, user.id)) throw new Error('not_found');
  if (!(await canSeeEntity(user.id, 'contact', contactId, scope))) throw new Error('not_found');
  if (!(await canWriteRecord(sessionViewer(user), 'edit', 'ticket', ticketId))) return { error: 'edit_not_allowed' };
  try {
    if (change === 'add') await addTicketContact(user.id, ticketId, contactId);
    else if (change === 'remove') await removeTicketContact(user.id, ticketId, contactId);
    else await setPrimaryTicketContact(user.id, ticketId, contactId);
  } catch (e) {
    if (e instanceof CrmRefError) return { error: e.code };
    throw e;
  }
}

/** Empresas del ticket (varias, como en HubSpot): mismas reglas que sus contactos. */
async function changeCompany(ticketId: string, companyId: string, change: 'add' | 'remove' | 'primary') {
  const user = await getCurrentUser();
  if (!user) throw new Error('unauthorized');
  const scope = await sessionScope(user);
  const ticket = await getTicket(user.id, ticketId);
  if (!ticket || !canSeeOwner(scope, ticket.owner_id, user.id)) throw new Error('not_found');
  if (!(await canSeeEntity(user.id, 'company', companyId, scope))) throw new Error('not_found');
  if (!(await canWriteRecord(sessionViewer(user), 'edit', 'ticket', ticketId))) return { error: 'edit_not_allowed' };
  try {
    if (change === 'add') await addTicketCompany(user.id, ticketId, companyId);
    else if (change === 'remove') await removeTicketCompany(user.id, ticketId, companyId);
    else await setPrimaryTicketCompany(user.id, ticketId, companyId);
  } catch (e) {
    if (e instanceof CrmRefError) return { error: e.code };
    throw e;
  }
}

/** El contacto principal del ticket (la columna Contacto): ponerlo o dejarlo vacío. */
export async function setTicketContact(ticketId: string, contactId: string) {
  return setRef(ticketId, 'contact', contactId);
}

export async function clearTicketContact(ticketId: string) {
  return setRef(ticketId, 'contact', null);
}

export async function addTicketContactAction(ticketId: string, contactId: string) {
  return changeContact(ticketId, contactId, 'add');
}

export async function removeTicketContactAction(ticketId: string, contactId: string) {
  return changeContact(ticketId, contactId, 'remove');
}

export async function primaryTicketContactAction(ticketId: string, contactId: string) {
  return changeContact(ticketId, contactId, 'primary');
}

export async function setTicketCompany(ticketId: string, companyId: string) {
  return setRef(ticketId, 'company', companyId);
}

export async function clearTicketCompany(ticketId: string) {
  return setRef(ticketId, 'company', null);
}

export async function addTicketCompanyAction(ticketId: string, companyId: string) {
  return changeCompany(ticketId, companyId, 'add');
}

export async function removeTicketCompanyAction(ticketId: string, companyId: string) {
  return changeCompany(ticketId, companyId, 'remove');
}

export async function primaryTicketCompanyAction(ticketId: string, companyId: string) {
  return changeCompany(ticketId, companyId, 'primary');
}

export async function setTicketDeal(ticketId: string, dealId: string) {
  return setRef(ticketId, 'deal', dealId);
}

export async function clearTicketDeal(ticketId: string) {
  return setRef(ticketId, 'deal', null);
}
