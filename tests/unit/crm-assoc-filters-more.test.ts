/**
 * CRM: filtrar por registros asociados más allá de sus propiedades de fábrica,
 * como en HubSpot: sus propiedades propias (`assoc.<objeto>.custom:<name>`),
 * cuántos asociados tiene (`assoc.<objeto>.count`), "todos los asociados"
 * (`q: 'all'`) y los leads asociados. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { CRM_FILTER_FIELDS, createCompany, createContact, createCustomField, createDeal, createPipeline, createStage, listCompanies, listContacts, listDeals } from '@/lib/crm';
import { createLead } from '@/lib/crm-leads';
import { cleanFilterModel, type FilterCond, type FilterModel } from '@/lib/crm-filter-model';
import { compileRule } from '@/lib/crm-filters';
import { assocFilterContext } from '@/lib/crm-assoc-filter-context';
import { MEMBER_SUBJECT, setFieldPermissions } from '@/lib/crm-field-perms';
import { ownerScopeFor, setMemberVisibility } from '@/lib/crm-visibility';
import { addMember, createTeam } from '@/lib/teams';
import { associatedFilterSets, filterFieldShapes } from '@/components/crm/advancedFilterFields';
import { describeRule } from '@/components/crm/advancedFilterText';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const contactsRoute = await import('@/app/api/crm/contacts/route');
const companiesRoute = await import('@/app/api/crm/companies/route');

beforeEach(() => {
  session.user = null;
});

const model = (...groups: FilterCond[][]): FilterModel => ({ v: 1, groups: groups.map((rules) => ({ rules })) });

async function seed(ws: string) {
  const p = await createPipeline(ws, 'Sales');
  const open = (await createStage(ws, p.id, { name: 'Open' }))!;
  const tier = await createCustomField(ws, { entity: 'companies', name: 'tier', label: 'Tier', type: 'select', options: ['Gold', 'Silver'] });
  await createCustomField(ws, { entity: 'deals', name: 'seats', label: 'Seats', type: 'number' });
  const gold = await createCompany(ws, { name: 'Gold Co', custom: { tier: 'Gold' } });
  const silver = await createCompany(ws, { name: 'Silver Co', custom: { tier: 'Silver' } });
  const empty = await createCompany(ws, { name: 'Empty Co' });
  const ana = await createContact(ws, { firstName: 'Ana', companyId: gold.id });
  const beto = await createContact(ws, { firstName: 'Beto', companyId: silver.id });
  const caro = await createContact(ws, { firstName: 'Caro' });
  const deal = async (name: string, amount: number, companyId: string | null, contactIds: string[], seats: number) => {
    const r = await createDeal(ws, { name, pipelineId: p.id, stageId: open.id, amount, companyId, contactIds, custom: { seats } });
    if (!r.ok) throw new Error(r.reason);
    return r.deal;
  };
  // Gold: un deal grande y uno chico; Silver: dos grandes.
  const big = await deal('Big', 25000, gold.id, [ana.id], 50);
  const small = await deal('Small', 300, gold.id, [ana.id], 2);
  const s1 = await deal('S1', 5000, silver.id, [beto.id], 10);
  const s2 = await deal('S2', 8000, silver.id, [beto.id], 12);
  const lead = await createLead(ws, { name: 'Inbound Ana', contactId: ana.id, companyId: gold.id });
  return { p, tier, gold, silver, empty, ana, beto, caro, big, small, s1, s2, lead };
}

describe('filtro por asociados: propias, recuentos, todos y leads', () => {
  it('propiedades propias del asociado: solo con su tipo (lo que quien mira ve)', async () => {
    const ws = (await makeUser('afm-custom')).id;
    const w = await seed(ws);
    const types = { company: { tier: 'select' as const }, deal: { seats: 'number' as const } };
    const contacts = async (rule: FilterCond, assocCustomTypes = types) =>
      (await listContacts(ws, { filters: model([rule]), filterEnv: { assocCustomTypes }, pageSize: 100 })).rows.map((r) => r.first_name).sort();
    expect(await contacts({ f: 'assoc.company.custom:tier', o: 'is', v: ['Gold'] })).toEqual(['Ana']);
    expect(await contacts({ f: 'assoc.company.custom:tier', o: 'known' })).toEqual(['Ana', 'Beto']);
    expect(await contacts({ f: 'assoc.deal.custom:seats', o: 'gt', v: '11' })).toEqual(['Ana', 'Beto']);
    // Todos los deals del contacto con más de 9 asientos: Beto sí, Ana no (Small tiene 2), Caro no tiene deals.
    expect(await contacts({ f: 'assoc.deal.custom:seats', o: 'gt', v: '9', q: 'all' })).toEqual(['Beto']);
    // Sin el tipo (una propiedad oculta o que no existe) la regla no se aplica.
    const C = CRM_FILTER_FIELDS.contacts;
    expect(compileRule({ alias: C.alias, fields: C.fields }, { f: 'assoc.company.custom:tier', o: 'is', v: ['Gold'] })).toBeNull();
    expect(compileRule({ alias: C.alias, fields: C.fields, assocCustomTypes: types }, { f: 'assoc.company.custom:x;drop', o: 'known' })).toBeNull();
    // El vínculo solo no es una propiedad.
    expect(compileRule({ alias: C.alias, fields: C.fields }, { f: 'assoc.company.custom', o: 'known' })).toBeNull();
    const deals = (await listDeals(ws, { pipelineId: w.p.id, filters: model([{ f: 'assoc.company.custom:tier', o: 'is', v: ['Silver'] }]), filterEnv: { assocCustomTypes: types }, pageSize: 100 })).rows;
    expect(deals.map((d) => d.name).sort()).toEqual(['S1', 'S2']);
  });

  it('cantidad de asociados y "todos los asociados"', async () => {
    const ws = (await makeUser('afm-count')).id;
    const w = await seed(ws);
    const companies = async (rule: FilterCond) => (await listCompanies(ws, { filters: model([rule]), pageSize: 100 })).rows.map((r) => r.name).sort();
    expect(await companies({ f: 'assoc.deal.count', o: 'eq', v: '2' })).toEqual(['Gold Co', 'Silver Co']);
    expect(await companies({ f: 'assoc.deal.count', o: 'eq', v: '0' })).toEqual(['Empty Co']);
    expect(await companies({ f: 'assoc.contact.count', o: 'gte', v: '1' })).toEqual(['Gold Co', 'Silver Co']);
    // Algún deal de más de 1000: las dos; todos: solo Silver (y nunca una empresa sin deals).
    expect(await companies({ f: 'assoc.deal.amount', o: 'gt', v: '1000' })).toEqual(['Gold Co', 'Silver Co']);
    expect(await companies({ f: 'assoc.deal.amount', o: 'gt', v: '1000', q: 'all' })).toEqual(['Silver Co']);
    // "Todos" con un asociado sin valor: no la cumple.
    expect(await companies({ f: 'assoc.contact.jobTitle', o: 'known', q: 'all' })).toEqual([]);
    const contacts = (await listContacts(ws, { filters: model([{ f: 'assoc.deal.count', o: 'gte', v: '2' }]), pageSize: 100 })).rows;
    expect(contacts.map((c) => c.first_name).sort()).toEqual(['Ana', 'Beto']);
    const deals = (await listDeals(ws, { pipelineId: w.p.id, filters: model([{ f: 'assoc.contact.count', o: 'eq', v: '1' }]), pageSize: 100 })).rows;
    expect(deals).toHaveLength(4);
  });

  it('leads asociados: los del contacto, la empresa y el deal en que se convirtió', async () => {
    const ws = (await makeUser('afm-leads')).id;
    const w = await seed(ws);
    const contacts = (await listContacts(ws, { filters: model([{ f: 'assoc.lead.status', o: 'is', v: ['open'] }]), pageSize: 100 })).rows;
    expect(contacts.map((c) => c.first_name)).toEqual(['Ana']);
    const companies = (await listCompanies(ws, { filters: model([{ f: 'assoc.lead.name', o: 'contains', v: ['inbound'] }]), pageSize: 100 })).rows;
    expect(companies.map((c) => c.name)).toEqual(['Gold Co']);
    expect((await listCompanies(ws, { filters: model([{ f: 'assoc.lead.count', o: 'eq', v: '0' }]), pageSize: 100 })).rows.map((c) => c.name).sort()).toEqual([
      'Empty Co',
      'Silver Co',
    ]);
    await getDb().prepare('UPDATE crm_leads SET deal_id = ? WHERE id = ?').run(w.big.id, w.lead.id);
    const deals = (await listDeals(ws, { pipelineId: w.p.id, filters: model([{ f: 'assoc.lead.count', o: 'gte', v: '1' }]), pageSize: 100 })).rows;
    expect(deals.map((d) => d.name)).toEqual(['Big']);
  });

  it('un asociado que quien mira no ve no cuenta en el recuento ni en "todos"', async () => {
    const owner = await makeUser('afm-vis-owner');
    const m1 = await makeUser('afm-vis-m1');
    const m2 = await makeUser('afm-vis-m2');
    const team = await createTeam(owner.id, 'Sales');
    await addMember(team.id, m1.id, 'member');
    await addMember(team.id, m2.id, 'member');
    const co = await createCompany(owner.id, { name: 'Shared', ownerId: m1.id });
    await createContact(owner.id, { firstName: 'Seen', companyId: co.id, ownerId: m1.id, jobTitle: 'CFO' });
    await createContact(owner.id, { firstName: 'Hidden', companyId: co.id, ownerId: m2.id });
    await setMemberVisibility(owner.id, 'mine');
    const scope = await ownerScopeFor({ workspaceId: owner.id, personId: m1.id, role: 'member' });
    const asMember = async (rule: FilterCond) => (await listCompanies(owner.id, { filters: model([rule]), ownerScope: scope, pageSize: 100 })).rows.map((r) => r.name);
    expect(await asMember({ f: 'assoc.contact.count', o: 'eq', v: '1' })).toEqual(['Shared']);
    // El contacto oculto no tiene cargo, pero no cuenta: todos los que ve m1 lo tienen.
    expect(await asMember({ f: 'assoc.contact.jobTitle', o: 'known', q: 'all' })).toEqual(['Shared']);
    const all = await listCompanies(owner.id, { filters: model([{ f: 'assoc.contact.jobTitle', o: 'known', q: 'all' }]), pageSize: 100 });
    expect(all.rows).toEqual([]);
  });

  it('la API: propia del asociado con permisos por campo, y "todos"', async () => {
    const w = await workspaceWithMember('afm-api');
    const s = await seed(w.owner.id);
    const url = (base: string, m: FilterModel) => `http://x${base}?filters=${encodeURIComponent(JSON.stringify(m))}`;
    session.user = asOwner(w.owner);
    const res = await contactsRoute.GET(new NextRequest(url('/api/crm/contacts', model([{ f: 'assoc.company.custom:tier', o: 'is', v: ['Gold'] }]))) as never);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { rows: Array<{ id: string }> }).rows.map((r) => r.id)).toEqual([s.ana.id]);
    const allRes = await companiesRoute.GET(new NextRequest(url('/api/crm/companies', model([{ f: 'assoc.deal.amount', o: 'gt', v: '1000', q: 'all' }]))) as never);
    expect(((await allRes.json()) as { rows: Array<{ id: string }> }).rows.map((r) => r.id)).toEqual([s.silver.id]);
    expect((await contactsRoute.GET(new NextRequest(url('/api/crm/contacts', model([{ f: 'assoc.company.custom:nope', o: 'known' }]))) as never)).status).toBe(400);
    // Oculta para los members: para el member la regla es 400, como cualquier propiedad que no ve.
    await setFieldPermissions(w.owner.id, s.tier.id, [{ subject: MEMBER_SUBJECT, access: 'hidden' }]);
    session.user = asMember(w.owner, w.member);
    const hidden = await contactsRoute.GET(new NextRequest(url('/api/crm/contacts', model([{ f: 'assoc.company.custom:tier', o: 'is', v: ['Gold'] }]))) as never);
    expect(hidden.status).toBe(400);
    const ctx = await assocFilterContext({ workspaceId: w.owner.id, personId: w.member.id, role: 'member' } as never, w.owner.id, 'contacts');
    expect(ctx.customTypes.company).toEqual({});
    expect(ctx.customTypes.deal).toEqual({ seats: 'number' });
    expect(ctx.leadStages.length).toBeGreaterThan(0);
  });
});

describe('modelo y panel', () => {
  it('"todos" se guarda solo en propiedades de asociados (no en etiquetas ni recuentos)', () => {
    const m = cleanFilterModel({
      v: 1,
      groups: [
        {
          rules: [
            { f: 'assoc.deal.amount', o: 'gt', v: '1', q: 'all' },
            { f: 'amount', o: 'gt', v: '1', q: 'all' },
            { f: 'assoc.deal.count', o: 'gt', v: '1', q: 'all' },
            { f: 'assoc.company.label', o: 'known', q: 'all' },
            { f: 'assoc.deal.custom:seats', o: 'gt', v: '1', q: 'all' },
            { f: 'assoc.deal.name', o: 'contains', v: ['x'], q: 'any' },
          ],
        },
      ],
    });
    expect(m.groups[0].rules.map((r) => r.q ?? null)).toEqual(['all', null, null, null, 'all', null]);
  });

  it('el panel ofrece leads, propias, recuentos; todo lo que el server sabe cruzar', () => {
    const t = (k: string, v?: Record<string, string | number>) => (v ? `${k}(${Object.values(v).join(',')})` : k);
    const fields = associatedFilterSets(t, ['company', 'deal', 'lead'], {
      owners: [],
      lifecycles: [],
      leadStatuses: [],
      sources: [{ value: 'web', label: 'Web' }],
      priorities: [],
      industries: [],
      pipelines: [],
      leadStages: [{ value: 'st1', label: 'New' }],
      customDefs: {
        company: [{ id: 'f1', user_id: 'w', entity: 'companies', name: 'tier', label: 'Tier', type: 'select', options: '["Gold"]', position: 0 } as never],
      },
    });
    const server = new Set(Object.keys(CRM_FILTER_FIELDS.contacts.fields));
    for (const f of fields) {
      if (f.key.includes('.custom:')) continue;
      expect(server.has(f.key), f.key).toBe(true);
    }
    expect(fields.find((f) => f.key === 'assoc.company.custom:tier')).toMatchObject({ type: 'select', label: 'filters.assoc.company: Tier', options: [{ value: 'Gold', label: 'Gold' }] });
    expect(fields.find((f) => f.key === 'assoc.deal.count')).toMatchObject({ type: 'number', label: 'filters.assocCount.deal' });
    expect(fields.find((f) => f.key === 'assoc.lead.stage')?.options).toEqual([{ value: 'st1', label: 'New' }]);
    expect(filterFieldShapes(fields)['assoc.lead.status']).toEqual({ type: 'select', ops: ['is', 'isnot'] });
    // El chip dice "todos" adelante del operador.
    const amount = { key: 'assoc.deal.amount', label: 'Deal: Amount', type: 'number' as const, group: '' };
    expect(describeRule(t, amount, { f: amount.key, o: 'gt', v: '10', q: 'all' }, 'en').op).toBe('filters.quantifier.chip(filters.opLabel.gt)');
  });
});
