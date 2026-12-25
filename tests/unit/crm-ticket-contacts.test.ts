import { describe, expect, it } from 'vitest';
import { createContact, mergeContacts } from '@/lib/crm';
import { getDb } from '@/lib/db';
import { createTicket, getTicket, listTickets } from '@/lib/crm-tickets';
import { addTicketContact, listTicketContacts, removeTicketContact, setPrimaryTicketContact, TICKET_CONTACTS_MAX } from '@/lib/crm-ticket-contacts';
import { makeScope } from '@/lib/crm-visibility';
import { makeUser } from './helpers';

/** Varios contactos por ticket: el principal (crm_tickets.contact_id) y los demás (crm_ticket_contacts). */
async function setup(label: string) {
  const u = await makeUser(label);
  const a = await createContact(u.id, { firstName: 'Ana', email: `ana-${label}@client.test` });
  const b = await createContact(u.id, { firstName: 'Beto', email: `beto-${label}@client.test` });
  const c = await createContact(u.id, { firstName: 'Caro', email: `caro-${label}@client.test` });
  const ticket = await createTicket(u.id, { name: `Ticket ${label}` });
  return { u, a, b, c, ticket };
}
const ids = async (ws: string, ticketId: string) => (await listTicketContacts(ws, ticketId)).contacts.map((x) => `${x.id}${x.primary ? '*' : ''}`);

describe('contactos de un ticket', () => {
  it('el primero queda como principal; los demás se suman en orden y no se repiten', async () => {
    const { u, a, b, c, ticket } = await setup('tc-add');
    expect(await addTicketContact(u.id, ticket.id, a.id)).toEqual({ added: true, primary: true });
    expect((await getTicket(u.id, ticket.id))?.contact_id).toBe(a.id);
    expect(await addTicketContact(u.id, ticket.id, b.id)).toEqual({ added: true, primary: false });
    expect(await addTicketContact(u.id, ticket.id, c.id)).toEqual({ added: true, primary: false });
    // De nuevo el mismo: no cambia nada.
    expect(await addTicketContact(u.id, ticket.id, b.id)).toEqual({ added: false, primary: false });
    expect(await addTicketContact(u.id, ticket.id, a.id)).toEqual({ added: false, primary: true });
    const list = await listTicketContacts(u.id, ticket.id);
    expect(list.hidden).toBe(0);
    expect(list.contacts.map((x) => [x.name, x.primary])).toEqual([
      ['Ana', true],
      ['Beto', false],
      ['Caro', false],
    ]);
    expect(list.contacts[0].email).toBe('ana-tc-add@client.test');
  });

  it('quitar el principal asciende al más antiguo de los demás; quitar el último deja el ticket sin contacto', async () => {
    const { u, a, b, c, ticket } = await setup('tc-remove');
    for (const x of [a, b, c]) await addTicketContact(u.id, ticket.id, x.id);
    expect(await removeTicketContact(u.id, ticket.id, a.id)).toBe(true);
    expect(await ids(u.id, ticket.id)).toEqual([`${b.id}*`, c.id]);
    expect(await removeTicketContact(u.id, ticket.id, c.id)).toBe(true);
    expect(await removeTicketContact(u.id, ticket.id, c.id)).toBe(false);
    expect(await removeTicketContact(u.id, ticket.id, b.id)).toBe(true);
    expect(await ids(u.id, ticket.id)).toEqual([]);
    expect((await getTicket(u.id, ticket.id))?.contact_id).toBeNull();
    expect(await getDb().prepare('SELECT COUNT(*) AS n FROM crm_ticket_contacts WHERE ticket_id = ?').get(ticket.id)).toEqual({ n: 0 });
  });

  it('cambiar el principal: el que estaba pasa a ser uno de los demás', async () => {
    const { u, a, b, c, ticket } = await setup('tc-primary');
    for (const x of [a, b]) await addTicketContact(u.id, ticket.id, x.id);
    expect(await setPrimaryTicketContact(u.id, ticket.id, b.id)).toBe(true);
    expect(await ids(u.id, ticket.id)).toEqual([`${b.id}*`, a.id]);
    // Uno que no está asociado no puede ser el principal.
    expect(await setPrimaryTicketContact(u.id, ticket.id, c.id)).toBe(false);
    expect(await setPrimaryTicketContact(u.id, ticket.id, b.id)).toBe(true);
    expect(await ids(u.id, ticket.id)).toEqual([`${b.id}*`, a.id]);
  });

  it('el ticket aparece en la ficha de cada uno de sus contactos', async () => {
    const { u, a, b, c, ticket } = await setup('tc-filter');
    for (const x of [a, b]) await addTicketContact(u.id, ticket.id, x.id);
    expect((await listTickets(u.id, { contactId: a.id })).rows.map((r) => r.id)).toEqual([ticket.id]);
    expect((await listTickets(u.id, { contactId: b.id })).rows.map((r) => r.id)).toEqual([ticket.id]);
    expect((await listTickets(u.id, { contactId: c.id })).rows).toEqual([]);
    expect((await listTickets(u.id, { contactId: b.id })).total).toBe(1);
  });

  it('aislado por workspace: ni contactos ni tickets de otro', async () => {
    const { u, a, ticket } = await setup('tc-iso');
    const other = await setup('tc-iso2');
    await expect(addTicketContact(u.id, ticket.id, other.a.id)).rejects.toMatchObject({ code: 'invalid_contact' });
    expect(await addTicketContact(other.u.id, ticket.id, other.a.id)).toBeNull();
    expect(await removeTicketContact(other.u.id, ticket.id, a.id)).toBeNull();
    expect(await setPrimaryTicketContact(other.u.id, ticket.id, a.id)).toBeNull();
    await addTicketContact(u.id, ticket.id, a.id);
    expect(await listTicketContacts(other.u.id, ticket.id)).toEqual({ contacts: [], hidden: 0 });
  });

  it('con visibilidad restringida, los contactos que la persona no ve no se listan: solo se cuentan', async () => {
    const u = await makeUser('tc-scope');
    const mine = await createContact(u.id, { firstName: 'Mía', email: 'mia@client.test', ownerId: u.id });
    const ticket = await createTicket(u.id, { name: 'Con privados' });
    await addTicketContact(u.id, ticket.id, mine.id);
    const hiddenOne = await createContact(u.id, { firstName: 'Oculta', email: 'oculta@client.test', ownerId: u.id });
    await addTicketContact(u.id, ticket.id, hiddenOne.id);
    // Otra persona del workspace que solo ve lo suyo: no ve ninguno de los dos.
    const none = await listTicketContacts(u.id, ticket.id, makeScope(['otra-persona']));
    expect(none).toEqual({ contacts: [], hidden: 2 });
    const all = await listTicketContacts(u.id, ticket.id, makeScope([u.id]));
    expect(all.contacts.map((x) => x.name)).toEqual(['Mía', 'Oculta']);
    expect(all.hidden).toBe(0);
  });

  it('al fusionar dos contactos, los tickets del descartado pasan al que queda sin repetirlo', async () => {
    const { u, a, b, c } = await setup('tc-merge');
    const asPrimary = await createTicket(u.id, { name: 'B principal' });
    const asExtra = await createTicket(u.id, { name: 'B extra' });
    const both = await createTicket(u.id, { name: 'A principal, B extra' });
    await addTicketContact(u.id, asPrimary.id, b.id);
    await addTicketContact(u.id, asExtra.id, c.id);
    await addTicketContact(u.id, asExtra.id, b.id);
    await addTicketContact(u.id, both.id, a.id);
    await addTicketContact(u.id, both.id, b.id);
    await mergeContacts(u.id, a.id, b.id);
    expect(await ids(u.id, asPrimary.id)).toEqual([`${a.id}*`]);
    expect(await ids(u.id, asExtra.id)).toEqual([`${c.id}*`, a.id]);
    expect(await ids(u.id, both.id)).toEqual([`${a.id}*`]);
    expect(await getDb().prepare('SELECT COUNT(*) AS n FROM crm_ticket_contacts WHERE contact_id = ?').get(b.id)).toEqual({ n: 0 });
  });

  it(`tope de ${TICKET_CONTACTS_MAX} contactos por ticket`, async () => {
    const u = await makeUser('tc-max');
    const ticket = await createTicket(u.id, { name: 'Lleno' });
    const db = getDb();
    const first = await createContact(u.id, { email: 'first@client.test' });
    await addTicketContact(u.id, ticket.id, first.id);
    for (let i = 0; i < TICKET_CONTACTS_MAX - 1; i++) {
      await db.prepare('INSERT INTO crm_ticket_contacts (ticket_id, contact_id, user_id) VALUES (?, ?, ?)').run(ticket.id, `fake-${i}`, u.id);
    }
    const extra = await createContact(u.id, { email: 'extra@client.test' });
    await expect(addTicketContact(u.id, ticket.id, extra.id)).rejects.toMatchObject({ code: 'too_many_contacts' });
  });
});
