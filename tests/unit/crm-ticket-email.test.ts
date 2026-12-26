import { describe, expect, it } from 'vitest';
import { createContact, listTimeline } from '@/lib/crm';
import { listEmailThreads, sendCrmEmail } from '@/lib/crm-email';
import { createTicket } from '@/lib/crm-tickets';
import { addTicketContact, ticketEmailContact } from '@/lib/crm-ticket-contacts';
import { makeScope } from '@/lib/crm-visibility';
import { sendCrmEmailSchema } from '@/lib/crm-workflows-schema';
import { makeUser } from './helpers';

/** Email desde un ticket: a qué contacto se registra y dónde queda la actividad. */
describe('email desde un ticket', () => {
  it('se registra en el contacto del ticket al que va; si no va a ninguno, en el principal', async () => {
    const u = await makeUser('tke-who');
    const ana = await createContact(u.id, { firstName: 'Ana', email: 'ana-tke@client.test' });
    const beto = await createContact(u.id, { firstName: 'Beto', email: 'Beto-TKE@client.test' });
    const ticket = await createTicket(u.id, { name: 'Printer' });
    expect(await ticketEmailContact(u.id, ticket.id, 'ana-tke@client.test')).toBeNull();
    await addTicketContact(u.id, ticket.id, ana.id);
    await addTicketContact(u.id, ticket.id, beto.id);
    expect(await ticketEmailContact(u.id, ticket.id, 'ana-tke@client.test')).toBe(ana.id);
    // Por dirección, sin distinguir mayúsculas, y aunque venga con nombre o entre varios.
    expect(await ticketEmailContact(u.id, ticket.id, 'Beto <beto-tke@client.test>')).toBe(beto.id);
    expect(await ticketEmailContact(u.id, ticket.id, 'other@elsewhere.test, beto-tke@client.test')).toBe(beto.id);
    expect(await ticketEmailContact(u.id, ticket.id, 'other@elsewhere.test')).toBe(ana.id);
    expect(await ticketEmailContact(u.id, ticket.id, 'not an address')).toBe(ana.id);
  });

  it('solo entre los contactos que ve quien envía', async () => {
    const u = await makeUser('tke-scope');
    const ana = await createContact(u.id, { firstName: 'Ana', email: 'ana-tks@client.test', ownerId: u.id });
    const ticket = await createTicket(u.id, { name: 'Scoped' });
    await addTicketContact(u.id, ticket.id, ana.id);
    expect(await ticketEmailContact(u.id, ticket.id, 'ana-tks@client.test', makeScope([u.id]))).toBe(ana.id);
    expect(await ticketEmailContact(u.id, ticket.id, 'ana-tks@client.test', makeScope(['otra-persona']))).toBeNull();
    // Otro workspace: nada.
    const other = await makeUser('tke-scope2');
    expect(await ticketEmailContact(other.id, ticket.id, 'ana-tks@client.test')).toBeNull();
  });

  it('la actividad queda en el timeline del ticket y el email en la ficha del contacto', async () => {
    const u = await makeUser('tke-send');
    const ana = await createContact(u.id, { firstName: 'Ana', email: 'ana-tkx@client.test' });
    const ticket = await createTicket(u.id, { name: 'Invoice' });
    const elsewhere = await createTicket(u.id, { name: 'Another' });
    await addTicketContact(u.id, ticket.id, ana.id);
    const res = await sendCrmEmail(u.id, {
      senderId: u.id,
      senderEmail: u.email,
      contactId: ana.id,
      ticketId: ticket.id,
      to: 'ana-tkx@client.test',
      subject: 'About your invoice',
      body: 'We **fixed** it.',
      bodyFormat: 'md',
      tracking: false,
    });
    if (!res.ok) throw new Error(res.error);
    const onTicket = await listTimeline(u.id, { ticketId: ticket.id });
    expect(onTicket.map((a) => [a.type, a.subject, a.body])).toEqual([['email', 'About your invoice', 'We fixed it.']]);
    expect(onTicket[0].contact_id).toBe(ana.id);
    expect(await listTimeline(u.id, { ticketId: elsewhere.id })).toEqual([]);
    const threads = await listEmailThreads(u.id, { contactId: ana.id });
    expect(threads.threads.map((t) => t.subject)).toEqual(['About your invoice']);
  });

  it('el schema acepta ticket como registro', () => {
    const base = { recordId: 'abc', to: 'a@client.test', subject: 's', body: 'b' };
    expect(sendCrmEmailSchema.safeParse({ ...base, recordType: 'ticket' }).success).toBe(true);
    expect(sendCrmEmailSchema.safeParse({ ...base, recordType: 'lead' }).success).toBe(false);
  });
});
