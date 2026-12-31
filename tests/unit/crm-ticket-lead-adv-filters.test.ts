/**
 * CRM: filtros avanzados en los índices de tickets y de leads, como en
 * contactos, empresas y deals: por sus propiedades, las propias y las de sus
 * registros asociados (contacto, empresa, deal y objetos propios), en la
 * tabla, el tablero y "Exportar la vista", con el alcance de quien mira.
 * Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { createCompany, createContact, createCustomField, createDeal, createPipeline, createStage } from '@/lib/crm';
import { createTicket, listTickets, listTicketsForBoard, listTicketsForExport } from '@/lib/crm-tickets';
import { addTicketCompany } from '@/lib/crm-ticket-companies';
import { addTicketContact } from '@/lib/crm-ticket-contacts';
import { createLead, listLeads, listLeadsForBoard, listLeadsView } from '@/lib/crm-leads';
import { createObject, createRecord, linkRecord } from '@/lib/crm-objects';
import { objectAssocKey, type FilterCond, type FilterModel } from '@/lib/crm-filter-model';
import { listFilterFor, listFilterModel } from '@/lib/crm-filter-http';
import { ownerScopeFor, setMemberVisibility } from '@/lib/crm-visibility';
import { pickViewState, resolveViewState } from '@/lib/crm-views-shared';
import { addMember, createTeam } from '@/lib/teams';
import { makeUser } from './helpers';

const model = (...groups: FilterCond[][]): FilterModel => ({ v: 1, groups: groups.map((rules) => ({ rules })) });
const env = (viewerId: string) => ({ viewerId, timeZone: 'UTC', strictCustom: true as const });

describe('filtros avanzados del índice de tickets', () => {
  it('por propiedades del ticket, las propias y las de su contacto, empresa, deal y objetos propios', async () => {
    const u = await makeUser('tla-tickets');
    await createCustomField(u.id, { entity: 'tickets', name: 'tier', label: 'Tier', type: 'select', options: ['Gold', 'Silver'] });
    const p = await createPipeline(u.id, 'Sales');
    const stage = (await createStage(u.id, p.id, { name: 'Open' }))!;
    const big = await createDeal(u.id, { name: 'Big deal', pipelineId: p.id, stageId: stage.id, amount: 5000 });
    if (!big.ok) throw new Error(big.reason);
    const acme = await createCompany(u.id, { name: 'Acme', industry: 'Retail' });
    const globex = await createCompany(u.id, { name: 'Globex', industry: 'Energy' });
    const ana = await createContact(u.id, { firstName: 'Ana', jobTitle: 'CTO' });
    const beto = await createContact(u.id, { firstName: 'Beto', jobTitle: 'Sales' });
    const made = await createObject(u.id, { singular: 'Vehicle', plural: 'Vehicles' });
    if (!made.ok) throw new Error('limit');

    const one = await createTicket(u.id, { name: 'Login broken', priority: 'high', contactId: ana.id, companyId: acme.id, dealId: big.deal.id, custom: { tier: 'Gold' } });
    const two = await createTicket(u.id, { name: 'Invoice question', priority: 'low', contactId: beto.id });
    const three = await createTicket(u.id, { name: 'No links', priority: 'high' });
    // Globex y Ana como asociados que no son los principales del segundo ticket.
    await addTicketCompany(u.id, two.id, globex.id);
    await addTicketContact(u.id, two.id, ana.id);
    const truck = await createRecord(u.id, made.object.id, { name: 'Truck 7' });
    await linkRecord(u.id, truck.id, 'ticket', three.id);

    const names = async (filters: FilterModel) =>
      (await listTickets(u.id, { filters, filterEnv: env(u.id), customTypes: { tier: 'select' }, pageSize: 100 })).rows.map((r) => r.name).sort();

    expect(await names(model([{ f: 'priority', o: 'is', v: ['high'] }]))).toEqual(['Login broken', 'No links']);
    expect(await names(model([{ f: 'custom:tier', o: 'is', v: ['Gold'] }]))).toEqual(['Login broken']);
    expect(await names(model([{ f: 'assoc.company.industry', o: 'is', v: ['Energy'] }]))).toEqual(['Invoice question']);
    // El contacto principal o uno de los demás.
    expect(await names(model([{ f: 'assoc.contact.jobTitle', o: 'equals', v: ['CTO'] }]))).toEqual(['Invoice question', 'Login broken']);
    // "Todos los asociados": el segundo ticket tiene a Beto (Sales) y a Ana (CTO).
    expect(await names(model([{ f: 'assoc.contact.jobTitle', o: 'equals', v: ['CTO'], q: 'all' }]))).toEqual(['Login broken']);
    expect(await names(model([{ f: 'assoc.deal.amount', o: 'gt', v: '1000' }]))).toEqual(['Login broken']);
    expect(await names(model([{ f: 'assoc.contact.count', o: 'eq', v: '0' }]))).toEqual(['No links']);
    expect(await names(model([{ f: objectAssocKey(made.object.id, 'name'), o: 'contains', v: ['truck'] }]))).toEqual(['No links']);
    // Grupos unidos con O.
    expect(await names(model([{ f: 'priority', o: 'is', v: ['low'] }], [{ f: 'assoc.deal.count', o: 'gte', v: '1' }]))).toEqual(['Invoice question', 'Login broken']);

    const board = await listTicketsForBoard(u.id, { filters: model([{ f: 'priority', o: 'is', v: ['high'] }]), filterEnv: env(u.id) });
    expect(board.reduce((n, s) => n + s.count, 0)).toBe(2);
    expect((await listTicketsForExport(u.id, { filters: model([{ f: 'assoc.company.name', o: 'equals', v: ['Acme'] }]), filterEnv: env(u.id) }, 100)).rows.map((r) => r.id)).toEqual([one.id]);
  });

  it('un asociado que quien mira no ve no cuenta', async () => {
    const owner = await makeUser('tla-vis-owner');
    const m1 = await makeUser('tla-vis-m1');
    const m2 = await makeUser('tla-vis-m2');
    const team = await createTeam(owner.id, 'Support');
    await addMember(team.id, m1.id, 'member');
    await addMember(team.id, m2.id, 'member');
    const hidden = await createCompany(owner.id, { name: 'Hidden Co', ownerId: m2.id });
    await createTicket(owner.id, { name: 'Mine', ownerId: m1.id, companyId: hidden.id });
    await setMemberVisibility(owner.id, 'mine');
    const scope = await ownerScopeFor({ workspaceId: owner.id, personId: m1.id, role: 'member' });
    const asM1 = async (rule: FilterCond) =>
      (await listTickets(owner.id, { filters: model([rule]), filterEnv: env(m1.id), ownerScope: scope, pageSize: 100 })).rows.map((r) => r.name);
    expect(await asM1({ f: 'assoc.company.name', o: 'known' })).toEqual([]);
    expect(await asM1({ f: 'assoc.company.count', o: 'eq', v: '0' })).toEqual(['Mine']);
  });

  it('la vista guarda el filtro avanzado y el export lo lee igual que la página', async () => {
    const u = await makeUser('tla-view');
    await createTicket(u.id, { name: 'A', priority: 'urgent' });
    await createTicket(u.id, { name: 'B', priority: 'low' });
    const raw = JSON.stringify(model([{ f: 'priority', o: 'is', v: ['urgent'] }]));
    expect(pickViewState('tickets', { filters: raw }).filters).toBeTruthy();
    const { state } = resolveViewState('tickets', { filters: raw }, {});
    const viewer = { workspaceId: u.id, personId: u.id, role: 'owner' as const };
    const adv = await listFilterFor(viewer, 'tickets', state.filters, { viewerId: u.id, timeZone: 'UTC' });
    expect((await listTicketsForExport(u.id, { ...adv }, 100)).rows.map((r) => r.name)).toEqual(['A']);
    // Una propiedad que no existe se descarta (como en la página), no rompe.
    expect(listFilterModel(JSON.stringify(model([{ f: 'nope', o: 'known' }])), 'tickets', { customTypes: {}, env: env(u.id) }).groups).toEqual([]);
  });
});

describe('filtros avanzados del índice de leads', () => {
  it('por propiedades del lead y las de su contacto, empresa, deal y objetos propios', async () => {
    const u = await makeUser('tla-leads');
    const acme = await createCompany(u.id, { name: 'Acme', industry: 'Retail' });
    const ana = await createContact(u.id, { firstName: 'Ana', city: 'Rosario' });
    const made = await createObject(u.id, { singular: 'Plan', plural: 'Plans' });
    if (!made.ok) throw new Error('limit');
    const one = await createLead(u.id, { name: 'Acme lead', companyId: acme.id });
    const two = await createLead(u.id, { name: 'Ana lead', contactId: ana.id });
    await createLead(u.id, { name: 'Loose lead' });
    const plan = await createRecord(u.id, made.object.id, { name: 'Pro' });
    await linkRecord(u.id, plan.id, 'lead', two.id);

    const names = async (filters: FilterModel) => (await listLeads(u.id, { filters, filterEnv: env(u.id), pageSize: 100 })).rows.map((r) => r.name).sort();
    expect(await names(model([{ f: 'assoc.company.industry', o: 'is', v: ['Retail'] }]))).toEqual(['Acme lead']);
    expect(await names(model([{ f: 'assoc.contact.city', o: 'contains', v: ['ros'] }]))).toEqual(['Ana lead']);
    expect(await names(model([{ f: 'assoc.deal.count', o: 'eq', v: '0' }]))).toEqual(['Acme lead', 'Ana lead', 'Loose lead']);
    expect(await names(model([{ f: objectAssocKey(made.object.id, 'count'), o: 'gte', v: '1' }]))).toEqual(['Ana lead']);
    expect(await names(model([{ f: 'name', o: 'starts', v: ['loose'] }]))).toEqual(['Loose lead']);
    expect(await names(model([{ f: 'owner', o: 'is', v: ['unassigned'] }], [{ f: 'name', o: 'contains', v: ['acme'] }]))).toContain('Acme lead');

    const board = await listLeadsForBoard(u.id, { filters: model([{ f: 'assoc.company.name', o: 'known' }]), filterEnv: env(u.id) });
    expect(board.reduce((n, s) => n + s.count, 0)).toBe(1);
    const view = await listLeadsView(u.id, { filters: model([{ f: 'assoc.company.name', o: 'equals', v: ['Acme'] }]), filterEnv: env(u.id) }, 100);
    expect(view.rows.map((r) => r.id)).toEqual([one.id]);
  });

  it('leads tiene vistas guardadas con el filtro avanzado', () => {
    const raw = JSON.stringify(model([{ f: 'assoc.company.name', o: 'known' }]));
    const { state } = resolveViewState('leads', { filters: raw, owner: 'me', status: 'open' }, {});
    expect(state).toMatchObject({ owner: 'me', status: 'open' });
    expect(state.filters).toBeTruthy();
  });
});
