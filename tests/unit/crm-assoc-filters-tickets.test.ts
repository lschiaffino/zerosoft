/**
 * CRM: filtrar contactos, empresas y deals por sus tickets asociados, como
 * "Filtrar por propiedades de registros asociados" de HubSpot: el contacto o
 * la empresa principal del ticket y los demás vínculos (crm_ticket_contacts,
 * crm_ticket_companies), y el deal del ticket. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { CRM_FILTER_FIELDS, createCompany, createContact, createCustomField, createDeal, createPipeline, createStage, listCompanies, listContacts, listDeals } from '@/lib/crm';
import { createTicket, ensureTicketPipelines } from '@/lib/crm-tickets';
import { addTicketContact } from '@/lib/crm-ticket-contacts';
import { addTicketCompany } from '@/lib/crm-ticket-companies';
import type { FilterCond, FilterModel } from '@/lib/crm-filter-model';
import { assocFilterContext } from '@/lib/crm-assoc-filter-context';
import { compileRule } from '@/lib/crm-filters';
import { ownerScopeFor, setMemberVisibility } from '@/lib/crm-visibility';
import { addMember, createTeam } from '@/lib/teams';
import { associatedFilterSets, filterFieldShapes } from '@/components/crm/advancedFilterFields';
import type { SessionUser } from '@/lib/session';
import { asOwner, workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const contactsRoute = await import('@/app/api/crm/contacts/route');

beforeEach(() => {
  session.user = null;
});

const model = (...groups: FilterCond[][]): FilterModel => ({ v: 1, groups: groups.map((rules) => ({ rules })) });

async function seed(ws: string) {
  const p = await createPipeline(ws, 'Sales');
  const open = (await createStage(ws, p.id, { name: 'Open' }))!;
  const [tp] = await ensureTicketPipelines(ws);
  const closed = tp.stages.find((s) => s.kind === 'closed')!;
  await createCustomField(ws, { entity: 'tickets', name: 'area', label: 'Area', type: 'select', options: ['Billing', 'Tech'] });
  const acme = await createCompany(ws, { name: 'Acme' });
  const beta = await createCompany(ws, { name: 'Beta' });
  const quiet = await createCompany(ws, { name: 'Quiet' });
  const ana = await createContact(ws, { firstName: 'Ana', companyId: acme.id });
  const beto = await createContact(ws, { firstName: 'Beto', companyId: beta.id });
  const caro = await createContact(ws, { firstName: 'Caro' });
  const r = await createDeal(ws, { name: 'Renewal', pipelineId: p.id, stageId: open.id, amount: 100, companyId: acme.id, contactIds: [ana.id] });
  if (!r.ok) throw new Error(r.reason);
  const other = await createDeal(ws, { name: 'Other', pipelineId: p.id, stageId: open.id, amount: 100, companyId: beta.id, contactIds: [beto.id] });
  if (!other.ok) throw new Error(other.reason);
  // Ana: un ticket urgente abierto (principal) de Acme y del deal Renewal.
  const urgent = await createTicket(ws, { name: 'Login broken', priority: 'urgent', source: 'email', contactId: ana.id, companyId: acme.id, dealId: r.deal.id, custom: { area: 'Tech' } });
  // Beto: un ticket bajo, ya cerrado, de Beta.
  const low = await createTicket(ws, { name: 'Invoice copy', priority: 'low', source: 'chat', contactId: beto.id, companyId: beta.id, stageId: closed.id, custom: { area: 'Billing' } });
  return { p, tp, closed, acme, beta, quiet, ana, beto, caro, renewal: r.deal, other: other.deal, urgent, low };
}

describe('filtro por tickets asociados', () => {
  it('contactos, empresas y deals por las propiedades de sus tickets', async () => {
    const ws = (await makeUser('aft-basic')).id;
    const w = await seed(ws);
    const contacts = async (rule: FilterCond) => (await listContacts(ws, { filters: model([rule]), pageSize: 100 })).rows.map((r) => r.first_name).sort();
    const companies = async (rule: FilterCond) => (await listCompanies(ws, { filters: model([rule]), pageSize: 100 })).rows.map((r) => r.name).sort();
    const deals = async (rule: FilterCond) => (await listDeals(ws, { pipelineId: w.p.id, filters: model([rule]), pageSize: 100 })).rows.map((r) => r.name).sort();

    expect(await contacts({ f: 'assoc.ticket.priority', o: 'is', v: ['urgent'] })).toEqual(['Ana']);
    expect(await contacts({ f: 'assoc.ticket.status', o: 'is', v: ['closed'] })).toEqual(['Beto']);
    expect(await contacts({ f: 'assoc.ticket.stage', o: 'is', v: [w.closed.id] })).toEqual(['Beto']);
    expect(await contacts({ f: 'assoc.ticket.pipeline', o: 'is', v: [w.tp.id] })).toEqual(['Ana', 'Beto']);
    expect(await contacts({ f: 'assoc.ticket.name', o: 'contains', v: ['login'] })).toEqual(['Ana']);
    expect(await contacts({ f: 'assoc.ticket.source', o: 'is', v: ['chat'] })).toEqual(['Beto']);
    expect(await contacts({ f: 'assoc.ticket.closedAt', o: 'known' })).toEqual(['Beto']);
    expect(await contacts({ f: 'assoc.ticket.count', o: 'eq', v: '0' })).toEqual(['Caro']);

    expect(await companies({ f: 'assoc.ticket.status', o: 'is', v: ['open'] })).toEqual(['Acme']);
    expect(await companies({ f: 'assoc.ticket.count', o: 'eq', v: '0' })).toEqual(['Quiet']);

    expect(await deals({ f: 'assoc.ticket.priority', o: 'is', v: ['urgent'] })).toEqual(['Renewal']);
    expect(await deals({ f: 'assoc.ticket.count', o: 'eq', v: '0' })).toEqual(['Other']);
  });

  it('cuenta los demás contactos y empresas del ticket, no solo el principal', async () => {
    const ws = (await makeUser('aft-extra')).id;
    const w = await seed(ws);
    await addTicketContact(ws, w.urgent.id, w.caro.id);
    await addTicketCompany(ws, w.urgent.id, w.quiet.id);
    const contacts = (await listContacts(ws, { filters: model([{ f: 'assoc.ticket.priority', o: 'is', v: ['urgent'] }]), pageSize: 100 })).rows;
    expect(contacts.map((c) => c.first_name).sort()).toEqual(['Ana', 'Caro']);
    const companies = (await listCompanies(ws, { filters: model([{ f: 'assoc.ticket.count', o: 'gte', v: '1' }]), pageSize: 100 })).rows;
    expect(companies.map((c) => c.name).sort()).toEqual(['Acme', 'Beta', 'Quiet']);
  });

  it('"todos los tickets" y las propiedades propias del ticket', async () => {
    const ws = (await makeUser('aft-all')).id;
    const w = await seed(ws);
    await createTicket(ws, { name: 'Second', priority: 'low', contactId: w.ana.id });
    const contacts = async (rule: FilterCond, assocCustomTypes?: Record<string, Record<string, 'select'>>) =>
      (await listContacts(ws, { filters: model([rule]), filterEnv: assocCustomTypes ? { assocCustomTypes } : undefined, pageSize: 100 })).rows.map((r) => r.first_name).sort();
    // Ana tiene uno urgente y uno bajo: alguno es bajo, pero no todos.
    expect(await contacts({ f: 'assoc.ticket.priority', o: 'is', v: ['low'] })).toEqual(['Ana', 'Beto']);
    expect(await contacts({ f: 'assoc.ticket.priority', o: 'is', v: ['low'], q: 'all' })).toEqual(['Beto']);
    expect(await contacts({ f: 'assoc.ticket.custom:area', o: 'is', v: ['Tech'] }, { ticket: { area: 'select' } })).toEqual(['Ana']);
    // Sin el tipo (propiedad oculta o borrada) no se aplica.
    const C = CRM_FILTER_FIELDS.contacts;
    expect(compileRule({ alias: C.alias, fields: C.fields }, { f: 'assoc.ticket.custom:area', o: 'is', v: ['Tech'] })).toBeNull();
  });

  it('un ticket que quien mira no ve no cuenta', async () => {
    const owner = await makeUser('aft-vis-owner');
    const m1 = await makeUser('aft-vis-m1');
    const m2 = await makeUser('aft-vis-m2');
    const team = await createTeam(owner.id, 'Support');
    await addMember(team.id, m1.id, 'member');
    await addMember(team.id, m2.id, 'member');
    const co = await createCompany(owner.id, { name: 'Shared', ownerId: m1.id });
    await createTicket(owner.id, { name: 'Hidden', priority: 'urgent', companyId: co.id, ownerId: m2.id });
    await setMemberVisibility(owner.id, 'mine');
    const scope = await ownerScopeFor({ workspaceId: owner.id, personId: m1.id, role: 'member' });
    const asM1 = async (rule: FilterCond) => (await listCompanies(owner.id, { filters: model([rule]), ownerScope: scope, pageSize: 100 })).rows.map((r) => r.name);
    expect(await asM1({ f: 'assoc.ticket.priority', o: 'is', v: ['urgent'] })).toEqual([]);
    expect(await asM1({ f: 'assoc.ticket.count', o: 'eq', v: '0' })).toEqual(['Shared']);
    const all = await listCompanies(owner.id, { filters: model([{ f: 'assoc.ticket.priority', o: 'is', v: ['urgent'] }]), pageSize: 100 });
    expect(all.rows.map((r) => r.name)).toEqual(['Shared']);
  });

  it('la API filtra por tickets asociados y el contexto trae sus pipelines y propiedades', async () => {
    const w = await workspaceWithMember('aft-api');
    const s = await seed(w.owner.id);
    session.user = asOwner(w.owner);
    const url = (m: FilterModel) => `http://x/api/crm/contacts?filters=${encodeURIComponent(JSON.stringify(m))}`;
    const res = await contactsRoute.GET(new NextRequest(url(model([{ f: 'assoc.ticket.status', o: 'is', v: ['closed'] }]))) as never);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { rows: Array<{ id: string }> }).rows.map((r) => r.id)).toEqual([s.beto.id]);
    const custom = await contactsRoute.GET(new NextRequest(url(model([{ f: 'assoc.ticket.custom:area', o: 'is', v: ['Billing'] }]))) as never);
    expect(((await custom.json()) as { rows: Array<{ id: string }> }).rows.map((r) => r.id)).toEqual([s.beto.id]);
    const ctx = await assocFilterContext({ workspaceId: w.owner.id, personId: w.owner.id, role: 'owner' } as never, w.owner.id, 'deals');
    expect(ctx.customTypes.ticket).toEqual({ area: 'select' });
    expect(ctx.ticketPipelines[0].stages.length).toBeGreaterThan(0);
  });
});

describe('panel', () => {
  it('ofrece los tickets asociados con lo que el server sabe cruzar', () => {
    const t = (k: string) => k;
    const fields = associatedFilterSets(t, ['ticket'], {
      owners: [],
      lifecycles: [],
      leadStatuses: [],
      sources: [],
      priorities: [],
      industries: [],
      pipelines: [],
      ticketPipelines: [{ id: 'tp1', name: 'Support', stages: [{ id: 'ts1', name: 'New' }] }],
    });
    for (const key of ['contacts', 'companies', 'deals'] as const) {
      const server = new Set(Object.keys(CRM_FILTER_FIELDS[key].fields));
      for (const f of fields) expect(server.has(f.key), `${key} ${f.key}`).toBe(true);
    }
    expect(fields.map((f) => f.key)).toEqual([
      'assoc.ticket.name',
      'assoc.ticket.pipeline',
      'assoc.ticket.stage',
      'assoc.ticket.status',
      'assoc.ticket.priority',
      'assoc.ticket.source',
      'assoc.ticket.owner',
      'assoc.ticket.created',
      'assoc.ticket.closedAt',
      'assoc.ticket.count',
    ]);
    expect(fields.find((f) => f.key === 'assoc.ticket.stage')?.options).toEqual([{ value: 'ts1', label: 'New' }]);
    expect(fields.find((f) => f.key === 'assoc.ticket.pipeline')?.options).toEqual([{ value: 'tp1', label: 'Support' }]);
    expect(filterFieldShapes(fields)['assoc.ticket.status']).toEqual({ type: 'select', ops: ['is', 'isnot'] });
    expect(fields[0].group).toBe('filters.groupAssoc.ticket');
  });
});
