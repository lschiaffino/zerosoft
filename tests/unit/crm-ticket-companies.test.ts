import { describe, expect, it } from 'vitest';
import { createCompany } from '@/lib/crm';
import { mergeCompanies } from '@/lib/crm-company-merge';
import { getDb } from '@/lib/db';
import { createTicket, getTicket, listTickets } from '@/lib/crm-tickets';
import { addTicketCompany, listTicketCompanies, removeTicketCompany, setPrimaryTicketCompany, TICKET_COMPANIES_MAX } from '@/lib/crm-ticket-companies';
import { makeScope } from '@/lib/crm-visibility';
import { makeUser } from './helpers';

/** Varias empresas por ticket: la principal (crm_tickets.company_id) y las demás (crm_ticket_companies). */
async function setup(label: string) {
  const u = await makeUser(label);
  const a = await createCompany(u.id, { name: 'Acme', domain: `acme-${label}.test` });
  const b = await createCompany(u.id, { name: 'Bolt', domain: `bolt-${label}.test` });
  const c = await createCompany(u.id, { name: 'Coda', domain: `coda-${label}.test` });
  const ticket = await createTicket(u.id, { name: `Ticket ${label}` });
  return { u, a, b, c, ticket };
}
const ids = async (ws: string, ticketId: string) => (await listTicketCompanies(ws, ticketId)).companies.map((x) => `${x.id}${x.primary ? '*' : ''}`);

describe('empresas de un ticket', () => {
  it('la primera queda como principal; las demás se suman en orden y no se repiten', async () => {
    const { u, a, b, c, ticket } = await setup('tco-add');
    expect(await addTicketCompany(u.id, ticket.id, a.id)).toEqual({ added: true, primary: true });
    expect((await getTicket(u.id, ticket.id))?.company_id).toBe(a.id);
    expect(await addTicketCompany(u.id, ticket.id, b.id)).toEqual({ added: true, primary: false });
    expect(await addTicketCompany(u.id, ticket.id, c.id)).toEqual({ added: true, primary: false });
    // De nuevo la misma: no cambia nada.
    expect(await addTicketCompany(u.id, ticket.id, b.id)).toEqual({ added: false, primary: false });
    expect(await addTicketCompany(u.id, ticket.id, a.id)).toEqual({ added: false, primary: true });
    const list = await listTicketCompanies(u.id, ticket.id);
    expect(list.hidden).toBe(0);
    expect(list.companies.map((x) => [x.name, x.primary])).toEqual([
      ['Acme', true],
      ['Bolt', false],
      ['Coda', false],
    ]);
    expect(list.companies[0].domain).toBe('acme-tco-add.test');
  });

  it('quitar la principal asciende a la más antigua de las demás; quitar la última deja el ticket sin empresa', async () => {
    const { u, a, b, c, ticket } = await setup('tco-remove');
    for (const x of [a, b, c]) await addTicketCompany(u.id, ticket.id, x.id);
    expect(await removeTicketCompany(u.id, ticket.id, a.id)).toBe(true);
    expect(await ids(u.id, ticket.id)).toEqual([`${b.id}*`, c.id]);
    expect(await removeTicketCompany(u.id, ticket.id, c.id)).toBe(true);
    expect(await removeTicketCompany(u.id, ticket.id, c.id)).toBe(false);
    expect(await removeTicketCompany(u.id, ticket.id, b.id)).toBe(true);
    expect(await ids(u.id, ticket.id)).toEqual([]);
    expect((await getTicket(u.id, ticket.id))?.company_id).toBeNull();
    expect(await getDb().prepare('SELECT COUNT(*) AS n FROM crm_ticket_companies WHERE ticket_id = ?').get(ticket.id)).toEqual({ n: 0 });
  });

  it('cambiar la principal: la que estaba pasa a ser una de las demás', async () => {
    const { u, a, b, c, ticket } = await setup('tco-primary');
    for (const x of [a, b]) await addTicketCompany(u.id, ticket.id, x.id);
    expect(await setPrimaryTicketCompany(u.id, ticket.id, b.id)).toBe(true);
    expect(await ids(u.id, ticket.id)).toEqual([`${b.id}*`, a.id]);
    // Una que no está asociada no puede ser la principal.
    expect(await setPrimaryTicketCompany(u.id, ticket.id, c.id)).toBe(false);
    expect(await setPrimaryTicketCompany(u.id, ticket.id, b.id)).toBe(true);
    expect(await ids(u.id, ticket.id)).toEqual([`${b.id}*`, a.id]);
  });

  it('un ticket creado con empresa (como antes) la tiene como principal y se le suman otras', async () => {
    const { u, a, b } = await setup('tco-legacy');
    const ticket = await createTicket(u.id, { name: 'Con empresa', companyId: a.id });
    expect(await ids(u.id, ticket.id)).toEqual([`${a.id}*`]);
    await addTicketCompany(u.id, ticket.id, b.id);
    expect(await ids(u.id, ticket.id)).toEqual([`${a.id}*`, b.id]);
  });

  it('el ticket aparece en la ficha de cada una de sus empresas', async () => {
    const { u, a, b, c, ticket } = await setup('tco-filter');
    for (const x of [a, b]) await addTicketCompany(u.id, ticket.id, x.id);
    expect((await listTickets(u.id, { companyId: a.id })).rows.map((r) => r.id)).toEqual([ticket.id]);
    expect((await listTickets(u.id, { companyId: b.id })).rows.map((r) => r.id)).toEqual([ticket.id]);
    expect((await listTickets(u.id, { companyId: c.id })).rows).toEqual([]);
    expect((await listTickets(u.id, { companyId: b.id })).total).toBe(1);
    // Con visibilidad restringida, filtrar por una empresa que la persona no ve no trae nada.
    expect((await listTickets(u.id, { companyId: b.id, ownerScope: makeScope(['otra-persona']) })).rows).toEqual([]);
  });

  it('aislado por workspace: ni empresas ni tickets de otro', async () => {
    const { u, a, ticket } = await setup('tco-iso');
    const other = await setup('tco-iso2');
    await expect(addTicketCompany(u.id, ticket.id, other.a.id)).rejects.toMatchObject({ code: 'invalid_company' });
    expect(await addTicketCompany(other.u.id, ticket.id, other.a.id)).toBeNull();
    expect(await removeTicketCompany(other.u.id, ticket.id, a.id)).toBeNull();
    expect(await setPrimaryTicketCompany(other.u.id, ticket.id, a.id)).toBeNull();
    await addTicketCompany(u.id, ticket.id, a.id);
    expect(await listTicketCompanies(other.u.id, ticket.id)).toEqual({ companies: [], hidden: 0 });
  });

  it('con visibilidad restringida, las empresas que la persona no ve no se listan: solo se cuentan', async () => {
    const u = await makeUser('tco-scope');
    const mine = await createCompany(u.id, { name: 'Mía', ownerId: u.id });
    const ticket = await createTicket(u.id, { name: 'Con privadas' });
    await addTicketCompany(u.id, ticket.id, mine.id);
    const hiddenOne = await createCompany(u.id, { name: 'Oculta', ownerId: u.id });
    await addTicketCompany(u.id, ticket.id, hiddenOne.id);
    const none = await listTicketCompanies(u.id, ticket.id, makeScope(['otra-persona']));
    expect(none).toEqual({ companies: [], hidden: 2 });
    const all = await listTicketCompanies(u.id, ticket.id, makeScope([u.id]));
    expect(all.companies.map((x) => x.name)).toEqual(['Mía', 'Oculta']);
    expect(all.hidden).toBe(0);
  });

  it('al fusionar dos empresas, los tickets de la descartada pasan a la que queda sin repetirla', async () => {
    const { u, a, b, c } = await setup('tco-merge');
    const asPrimary = await createTicket(u.id, { name: 'B principal' });
    const asExtra = await createTicket(u.id, { name: 'B extra' });
    const both = await createTicket(u.id, { name: 'A principal, B extra' });
    await addTicketCompany(u.id, asPrimary.id, b.id);
    await addTicketCompany(u.id, asExtra.id, c.id);
    await addTicketCompany(u.id, asExtra.id, b.id);
    await addTicketCompany(u.id, both.id, a.id);
    await addTicketCompany(u.id, both.id, b.id);
    await mergeCompanies(u.id, a.id, b.id);
    expect(await ids(u.id, asPrimary.id)).toEqual([`${a.id}*`]);
    expect(await ids(u.id, asExtra.id)).toEqual([`${c.id}*`, a.id]);
    expect(await ids(u.id, both.id)).toEqual([`${a.id}*`]);
    expect(await getDb().prepare('SELECT COUNT(*) AS n FROM crm_ticket_companies WHERE company_id = ?').get(b.id)).toEqual({ n: 0 });
  });

  it(`tope de ${TICKET_COMPANIES_MAX} empresas por ticket`, async () => {
    const u = await makeUser('tco-max');
    const ticket = await createTicket(u.id, { name: 'Lleno' });
    const db = getDb();
    const first = await createCompany(u.id, { name: 'First' });
    await addTicketCompany(u.id, ticket.id, first.id);
    for (let i = 0; i < TICKET_COMPANIES_MAX - 1; i++) {
      await db.prepare('INSERT INTO crm_ticket_companies (ticket_id, company_id, user_id) VALUES (?, ?, ?)').run(ticket.id, `fake-${i}`, u.id);
    }
    const extra = await createCompany(u.id, { name: 'Extra' });
    await expect(addTicketCompany(u.id, ticket.id, extra.id)).rejects.toMatchObject({ code: 'too_many_companies' });
  });
});
