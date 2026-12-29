import { describe, expect, it } from 'vitest';
import { createCompany, createContact, createDeal, createPipeline, createStage } from '@/lib/crm';
import { associate } from '@/lib/crm-assoc';
import { assertAssocLimit, assocRoomLeft, listAssocLimits, setAssocLimit } from '@/lib/crm-assoc-limits';
import { createLead } from '@/lib/crm-leads';
import { addLeadAssoc } from '@/lib/crm-lead-assoc';
import { createTicket } from '@/lib/crm-tickets';
import { addTicketContact } from '@/lib/crm-ticket-contacts';
import { addTicketCompany } from '@/lib/crm-ticket-companies';
import { makeUser } from './helpers';

/** Límites de asociaciones por par (como en HubSpot): "cada deal con hasta 1 empresa". Datos inventados. */
async function deal(ws: string, name: string) {
  const p = await createPipeline(ws, `P ${name}`);
  const stage = (await createStage(ws, p.id, { name: 'Intro', probability: 10 }))!;
  const res = await createDeal(ws, { pipelineId: p.id, stageId: stage.id, name });
  if (!res.ok) throw new Error(res.reason);
  return res.deal;
}

describe('límites de asociaciones por par', () => {
  it('se ponen, se cambian y se sacan; un par que no existe o un tope fuera de rango no vale', async () => {
    const u = await makeUser('al-set');
    expect(await listAssocLimits(u.id)).toEqual([]);
    await setAssocLimit(u.id, 'deal', 'company', 1);
    await setAssocLimit(u.id, 'contact', 'company', 3);
    await setAssocLimit(u.id, 'deal', 'company', 2);
    expect(await listAssocLimits(u.id)).toEqual([
      { from: 'contact', to: 'company', max: 3 },
      { from: 'deal', to: 'company', max: 2 },
    ]);
    await setAssocLimit(u.id, 'contact', 'company', null);
    expect(await listAssocLimits(u.id)).toEqual([{ from: 'deal', to: 'company', max: 2 }]);
    await expect(setAssocLimit(u.id, 'deal', 'ticket', 1)).rejects.toMatchObject({ code: 'invalid_association' });
    await expect(setAssocLimit(u.id, 'deal', 'company', 0)).rejects.toMatchObject({ code: 'invalid_input' });
    // Aislado por workspace.
    const other = await makeUser('al-set2');
    expect(await listAssocLimits(other.id)).toEqual([]);
  });

  it('un deal con hasta 1 empresa: la segunda se rechaza por la API de asociaciones; cambiar la etiqueta de la que está, no', async () => {
    const u = await makeUser('al-deal');
    const d = await deal(u.id, 'Deal limitado');
    const a = await createCompany(u.id, { name: 'Acme' });
    const b = await createCompany(u.id, { name: 'Bolt' });
    await setAssocLimit(u.id, 'deal', 'company', 1);
    await associate(u.id, { fromType: 'deal', fromId: d.id, toType: 'company', toId: a.id });
    await expect(associate(u.id, { fromType: 'company', fromId: b.id, toType: 'deal', toId: d.id })).rejects.toMatchObject({ code: 'assoc_limit_company' });
    // El vínculo que ya existe se puede volver a guardar (primaria, etiquetas).
    await associate(u.id, { fromType: 'deal', fromId: d.id, toType: 'company', toId: a.id, primary: true });
    expect(await assocRoomLeft(u.id, 'deal', d.id, 'company')).toBe(0);
    expect(await assocRoomLeft(u.id, 'deal', d.id, 'contact')).toBeNull();
  });

  it('el límite de la otra punta también cuenta: una empresa con hasta 1 contacto', async () => {
    const u = await makeUser('al-inverse');
    const co = await createCompany(u.id, { name: 'Acme' });
    const ana = await createContact(u.id, { firstName: 'Ana', email: 'ana-al@client.test' });
    const beto = await createContact(u.id, { firstName: 'Beto', email: 'beto-al@client.test' });
    await setAssocLimit(u.id, 'company', 'contact', 1);
    await associate(u.id, { fromType: 'contact', fromId: ana.id, toType: 'company', toId: co.id });
    await expect(associate(u.id, { fromType: 'contact', fromId: beto.id, toType: 'company', toId: co.id })).rejects.toMatchObject({ code: 'assoc_limit_contact' });
  });

  it('leads y tickets: contactos por lead y empresas por ticket', async () => {
    const u = await makeUser('al-lead');
    const [a, b] = [await createContact(u.id, { firstName: 'A', email: 'a-al@client.test' }), await createContact(u.id, { firstName: 'B', email: 'b-al@client.test' })];
    const [x, y] = [await createCompany(u.id, { name: 'X' }), await createCompany(u.id, { name: 'Y' })];
    const lead = await createLead(u.id, { name: 'Lead limitado' });
    const ticket = await createTicket(u.id, { name: 'Ticket limitado' });
    await setAssocLimit(u.id, 'lead', 'contact', 1);
    await setAssocLimit(u.id, 'ticket', 'company', 1);
    expect(await addLeadAssoc(u.id, lead.id, 'contact', a.id)).toEqual({ added: true, primary: true });
    await expect(addLeadAssoc(u.id, lead.id, 'contact', b.id)).rejects.toMatchObject({ code: 'assoc_limit_contact' });
    // El que ya está no choca.
    expect(await addLeadAssoc(u.id, lead.id, 'contact', a.id)).toEqual({ added: false, primary: true });
    await addTicketCompany(u.id, ticket.id, x.id);
    await expect(addTicketCompany(u.id, ticket.id, y.id)).rejects.toMatchObject({ code: 'assoc_limit_company' });
    // Sin límite para contactos del ticket.
    await addTicketContact(u.id, ticket.id, a.id);
    await addTicketContact(u.id, ticket.id, b.id);
  });

  it('un contacto en hasta 1 lead: el límite del contacto frena sumarlo a un segundo lead', async () => {
    const u = await makeUser('al-contact-lead');
    const a = await createContact(u.id, { firstName: 'A', email: 'a-al2@client.test' });
    const [l1, l2] = [await createLead(u.id, { name: 'L1' }), await createLead(u.id, { name: 'L2' })];
    await setAssocLimit(u.id, 'contact', 'lead', 1);
    await addLeadAssoc(u.id, l1.id, 'contact', a.id);
    await expect(assertAssocLimit(u.id, { type: 'lead', id: l2.id }, { type: 'contact', id: a.id })).rejects.toMatchObject({ code: 'assoc_limit_lead' });
    await expect(addLeadAssoc(u.id, l2.id, 'contact', a.id)).rejects.toMatchObject({ code: 'assoc_limit_lead' });
  });
});
