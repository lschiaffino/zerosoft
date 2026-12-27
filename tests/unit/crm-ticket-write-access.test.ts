/**
 * CRM: los niveles de editar y borrar de Ajustes › Acceso también valen para
 * tickets (como los permisos de HubSpot por objeto Tickets). Un ticket que el
 * member ve pero no puede editar da 403 en PATCH, en las asociaciones y en el
 * borrado; el GET dice qué puede para que la ficha y la vista previa queden de
 * solo lectura.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createCompany, createContact } from '@/lib/crm';
import { createTicket, getTicket } from '@/lib/crm-tickets';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { recordWriteAccess, sessionViewer, setMemberWriteLevels } from '@/lib/crm-record-access';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));

const ticketRoute = await import('@/lib/routes/crm/tickets/[id]/route');
const actions = await import('@/components/crm/ticketServerActions');

beforeEach(() => {
  session.user = null;
});

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const json = (method: string, body?: unknown) =>
  new NextRequest('http://x/api/crm/tickets/t', {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }) as never;

/** member y friend; un ticket de cada uno. */
async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const mine = await createTicket(w.owner.id, { name: `Mine ${label}`, ownerId: w.member.id });
  const theirs = await createTicket(w.owner.id, { name: `Theirs ${label}`, ownerId: w.friend.id });
  return { w, mine, theirs };
}

describe('tickets: editar y borrar por nivel', () => {
  it('por defecto quien ve un ticket lo edita y lo borra', async () => {
    const { w, theirs } = await setup('tw-default');
    expect(await recordWriteAccess(sessionViewer(asMember(w.owner, w.member)), 'ticket', theirs.id)).toEqual({ edit: true, delete: true });
    session.user = asMember(w.owner, w.member);
    const got = await ticketRoute.GET(json('GET'), ctx(theirs.id));
    expect(((await got.json()) as { access: unknown }).access).toEqual({ edit: true, delete: true });
  });

  it('editar solo lo suyo y no borrar: 403 en lo ajeno, el GET lo dice, lo suyo se edita', async () => {
    const { w, mine, theirs } = await setup('tw-levels');
    await setMemberWriteLevels(w.owner.id, { edit: 'mine', delete: 'none' });
    session.user = asMember(w.owner, w.member);

    const got = await ticketRoute.GET(json('GET'), ctx(theirs.id));
    expect(got.status).toBe(200);
    expect(((await got.json()) as { access: unknown }).access).toEqual({ edit: false, delete: false });

    const denied = await ticketRoute.PATCH(json('PATCH', { name: 'Renamed' }), ctx(theirs.id));
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({ error: 'edit_not_allowed' });
    expect((await getTicket(w.owner.id, theirs.id))?.name).toBe('Theirs tw-levels');

    const own = await ticketRoute.PATCH(json('PATCH', { name: 'Mine renamed' }), ctx(mine.id));
    expect(own.status).toBe(200);

    const del = await ticketRoute.DELETE(json('DELETE'), ctx(mine.id));
    expect(del.status).toBe(403);
    expect(await del.json()).toEqual({ error: 'delete_not_allowed' });
    expect(await getTicket(w.owner.id, mine.id)).not.toBeNull();

    // El owner del workspace sí borra.
    session.user = asOwner(w.owner);
    expect((await ticketRoute.DELETE(json('DELETE'), ctx(theirs.id))).status).toBe(204);
  });

  it('las asociaciones desde la ficha piden poder editar el ticket', async () => {
    const { w, theirs } = await setup('tw-assoc');
    const contact = await createContact(w.owner.id, { firstName: 'Assoc', email: 'assoc-tw@tw.test', ownerId: w.member.id });
    await setMemberWriteLevels(w.owner.id, { edit: 'mine' });
    session.user = asMember(w.owner, w.member);
    expect(await actions.setTicketContact(theirs.id, contact.id)).toEqual({ error: 'edit_not_allowed' });
    expect((await getTicket(w.owner.id, theirs.id))?.contact_id ?? null).toBeNull();
    // Lo mismo al sumar, quitar o cambiar el principal entre varios contactos.
    expect(await actions.addTicketContactAction(theirs.id, contact.id)).toEqual({ error: 'edit_not_allowed' });
    expect(await actions.primaryTicketContactAction(theirs.id, contact.id)).toEqual({ error: 'edit_not_allowed' });
    expect(await actions.removeTicketContactAction(theirs.id, contact.id)).toEqual({ error: 'edit_not_allowed' });
    expect((await getTicket(w.owner.id, theirs.id))?.contact_id ?? null).toBeNull();
    // Y con las empresas del ticket.
    const company = await createCompany(w.owner.id, { name: 'Assoc Co', ownerId: w.member.id });
    expect(await actions.addTicketCompanyAction(theirs.id, company.id)).toEqual({ error: 'edit_not_allowed' });
    expect(await actions.primaryTicketCompanyAction(theirs.id, company.id)).toEqual({ error: 'edit_not_allowed' });
    expect(await actions.removeTicketCompanyAction(theirs.id, company.id)).toEqual({ error: 'edit_not_allowed' });
    expect((await getTicket(w.owner.id, theirs.id))?.company_id ?? null).toBeNull();
    // Admins hacen todo.
    session.user = asMember(w.owner, w.member, 'admin');
    expect(await actions.setTicketContact(theirs.id, contact.id)).toBeUndefined();
    expect((await getTicket(w.owner.id, theirs.id))?.contact_id).toBe(contact.id);
  });

  it('un ticket que no ve sigue dando 404 (no confirma que existe)', async () => {
    const { w, theirs } = await setup('tw-404');
    await setMemberVisibility(w.owner.id, 'mine');
    await setMemberWriteLevels(w.owner.id, { edit: 'none', delete: 'none' });
    session.user = asMember(w.owner, w.member);
    expect((await ticketRoute.PATCH(json('PATCH', { name: 'X' }), ctx(theirs.id))).status).toBe(404);
    expect((await ticketRoute.DELETE(json('DELETE'), ctx(theirs.id))).status).toBe(404);
  });
});
