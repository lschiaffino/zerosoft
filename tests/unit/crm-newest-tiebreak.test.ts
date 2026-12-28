import { describe, expect, it } from 'vitest';
import { createCompany, createContact, createDeal, createPipeline, createStage, listCompanies, listContacts, listDeals } from '@/lib/crm';
import { createTicket, listTickets } from '@/lib/crm-tickets';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';

// created_at guarda segundos: un import o varios altas en el mismo segundo empatan.
// "Newest" tiene que mostrarlos en orden inverso al de creación (y "Oldest" en el de creación),
// no mezclados por el id al azar.
const SAME_SECOND = '2026-12-01 10:00:00';
const N = 12;
const names = Array.from({ length: N }, (_, i) => `r${String(i).padStart(2, '0')}`);

async function sameSecond(table: string, userId: string) {
  await getDb().prepare(`UPDATE ${table} SET created_at = ? WHERE user_id = ?`).run(SAME_SECOND, userId);
}

describe('CRM: Newest/Oldest con registros del mismo segundo', () => {
  it('contactos', async () => {
    const u = await makeUser('tie-c');
    for (const n of names) await createContact(u.id, { firstName: n, email: `${n}@tie.test` });
    await sameSecond('crm_contacts', u.id);
    const newest = await listContacts(u.id, { sort: 'newest', pageSize: 100 });
    expect(newest.rows.map((r) => r.first_name)).toEqual([...names].reverse());
    const oldest = await listContacts(u.id, { sort: 'oldest', pageSize: 100 });
    expect(oldest.rows.map((r) => r.first_name)).toEqual(names);
  });

  it('empresas', async () => {
    const u = await makeUser('tie-co');
    for (const n of names) await createCompany(u.id, { name: n });
    await sameSecond('crm_companies', u.id);
    const newest = await listCompanies(u.id, { sort: 'newest', pageSize: 100 });
    expect(newest.rows.map((r) => r.name)).toEqual([...names].reverse());
    const oldest = await listCompanies(u.id, { sort: 'oldest', pageSize: 100 });
    expect(oldest.rows.map((r) => r.name)).toEqual(names);
  });

  it('deals, también de una página a la otra', async () => {
    const u = await makeUser('tie-d');
    const p = await createPipeline(u.id, 'Sales');
    const s = (await createStage(u.id, p.id, { name: 'Open' })) as { id: string };
    for (const n of names) {
      const r = await createDeal(u.id, { name: n, pipelineId: p.id, stageId: s.id });
      if (!r.ok) throw new Error(r.reason);
    }
    await sameSecond('crm_deals', u.id);
    const newest = await listDeals(u.id, { pipelineId: p.id, sort: 'newest', pageSize: 100 });
    expect(newest.rows.map((r) => r.name)).toEqual([...names].reverse());
    const p1 = await listDeals(u.id, { pipelineId: p.id, sort: 'oldest', page: 1, pageSize: 5 });
    const p2 = await listDeals(u.id, { pipelineId: p.id, sort: 'oldest', page: 2, pageSize: 5 });
    expect([...p1.rows, ...p2.rows].map((r) => r.name)).toEqual(names.slice(0, 10));
  });

  it('tickets', async () => {
    const u = await makeUser('tie-t');
    for (const n of names) await createTicket(u.id, { name: n });
    await sameSecond('crm_tickets', u.id);
    const newest = await listTickets(u.id, { sort: 'newest', pageSize: 100 });
    expect(newest.rows.map((r) => r.name)).toEqual([...names].reverse());
  });
});
